import {
  clearSlotState,
  moveSlotState,
  removeVaultConfig,
  saveVaultConfig
} from "./config";
import { projectSlot } from "./crypto";
import { PocketError } from "./errors";
import { removeMaster, saveMaster } from "./key-store";
import { generateMaster } from "./recovery-key";
import { mapLimited } from "./run-limited";
import { openStore } from "./store";
import {
  findVault,
  listSlots,
  listSnapshots,
  newVault,
  openProject,
  openSlot,
  PARALLEL_READS,
  readSnapshot,
  removeSnapshots,
  sealSnapshot,
  slotFolder,
  snapshotPath,
  storeVault,
  VAULT_PATH
} from "./vault";
import type {
  OpenVault,
  Session,
  Snapshot,
  SnapshotRef,
  StoredFiles,
  VaultConfig
} from "../types";

interface SlotContents {
  slot: string;
  refs: SnapshotRef[];
  snapshots: Snapshot[];
}

async function readSlot(
  vault: OpenVault,
  slot: string
): Promise<SlotContents | undefined> {
  const refs = await listSnapshots(vault.store, slot);
  const project = openSlot(vault.master, slot);
  const snapshots = await mapLimited(refs, PARALLEL_READS, (ref) =>
    readSnapshot(vault.store, project, ref).catch(() => undefined)
  );
  const readable = snapshots.filter((snapshot) => snapshot !== undefined);
  if (readable.length === 0) return undefined;
  if (readable.length < refs.length) {
    throw new PocketError(
      `Some saved versions of ${readable[0]!.project} are damaged, so nothing was changed.`,
      'Let your cloud drive finish syncing and try again. If that does not help, run "pocket push --force" in that project, then "pocket forget --keep 1".'
    );
  }
  return { slot, refs, snapshots: readable };
}

async function resealContents(
  contents: SlotContents,
  target: { master: Uint8Array; projectId: string }
): Promise<{ slot: string; files: StoredFiles }> {
  const project = openProject(target.master, target.projectId);
  const files: StoredFiles = new Map();
  for (const [index, ref] of contents.refs.entries()) {
    const snapshot = {
      ...contents.snapshots[index]!,
      project: target.projectId
    };
    files.set(...(await sealSnapshot(project, snapshot, ref.id)));
  }
  return { slot: project.slot, files };
}

export async function rotateKey(
  home: string,
  vault: OpenVault
): Promise<{ master: Uint8Array; projects: number; skipped: number }> {
  const slots = await listSlots(vault.store);
  const contents: SlotContents[] = [];
  for (const slot of slots) {
    const found = await readSlot(vault, slot);
    if (found) contents.push(found);
  }
  const master = generateMaster();
  const next = newVault(master);
  await saveMaster(home, next.id, master);
  const moved: { from: SlotContents; to: string }[] = [];
  const files: StoredFiles = new Map();
  for (const from of contents) {
    const projectId = from.snapshots[0]!.project;
    const sealed = await resealContents(from, { master, projectId });
    moved.push({ from, to: sealed.slot });
    for (const [path, content] of sealed.files) files.set(path, content);
  }
  await vault.store.create(files);
  await storeVault(vault.store, next);
  saveVaultConfig(home, vault.name, { ...vault.config, vaultId: next.id });
  for (const { from, to } of moved) {
    moveSlotState(
      home,
      { vaultId: vault.config.vaultId, slot: from.slot },
      { vaultId: next.id, slot: to }
    );
  }
  await vault.store.remove(
    moved.flatMap(({ from }) =>
      from.refs.map((ref) => snapshotPath(from.slot, ref.id))
    )
  );
  for (const { from } of moved) {
    await vault.store.removeFolder(slotFolder(from.slot));
  }
  await removeMaster(home, vault.config.vaultId);
  return {
    master,
    projects: contents.length,
    skipped: slots.length - contents.length
  };
}

export async function renameProject(
  session: Session,
  oldId: string
): Promise<number> {
  const { home, vault, project, vaultProject } = session;
  const oldSlot = projectSlot(vault.master, oldId);
  if (oldSlot === vaultProject.slot) {
    throw new PocketError(`This project is already called ${oldId}.`);
  }
  const contents = await readSlot(vault, oldSlot);
  if (!contents) {
    throw new PocketError(
      `Nothing is saved under the name ${oldId}.`,
      'Run "pocket list" to see every saved project.'
    );
  }
  if ((await listSnapshots(vault.store, vaultProject.slot)).length > 0) {
    throw new PocketError(
      `${project.id} already has saved versions, so the two cannot be joined.`
    );
  }
  const sealed = await resealContents(contents, {
    master: vault.master,
    projectId: project.id
  });
  await vault.store.create(sealed.files);
  const { vaultId } = vault.config;
  moveSlotState(
    home,
    { vaultId, slot: oldSlot },
    { vaultId, slot: vaultProject.slot }
  );
  await removeSnapshots(vault.store, oldSlot, contents.refs);
  return contents.refs.length;
}

export async function moveVault(
  home: string,
  vault: OpenVault,
  location: string
): Promise<number> {
  if (location === vault.config.storage) {
    throw new PocketError("Your vault is already stored there.");
  }
  const target = openStore(location, home);
  if (await findVault(target)) {
    throw new PocketError(`There is already a vault in ${location}.`);
  }
  const paths: string[] = [];
  for (const slot of await listSlots(vault.store)) {
    const refs = await listSnapshots(vault.store, slot);
    paths.push(...refs.map((ref) => snapshotPath(slot, ref.id)));
  }
  const files: StoredFiles = new Map();
  for (const path of paths) {
    const content = await vault.store.read(path);
    if (!content) throw new PocketError(`${path} disappeared while copying.`);
    files.set(path, content);
  }
  await target.create(files);
  if (!(await target.holds(files))) {
    throw new PocketError(
      "Some versions were not copied correctly.",
      "Your original vault was not changed."
    );
  }
  await target.write(VAULT_PATH, (await vault.store.read(VAULT_PATH))!);
  saveVaultConfig(home, vault.name, { ...vault.config, storage: location });
  return paths.length;
}

async function findOldestKept(
  vault: OpenVault,
  slot: string,
  refs: SnapshotRef[],
  keep: number
): Promise<number> {
  const project = openSlot(vault.master, slot);
  let readable = 0;
  for (let index = refs.length - 1; index >= 0; index--) {
    const snapshot = await readSnapshot(
      vault.store,
      project,
      refs[index]!
    ).catch(() => undefined);
    if (snapshot && ++readable === keep) return index;
  }
  if (readable === 0) {
    throw new PocketError(
      "None of the saved versions can be read, so nothing was deleted.",
      "Let your cloud drive finish syncing and try again. To delete them all, leave out --keep."
    );
  }
  return 0;
}

export async function forgetProject(
  home: string,
  vault: OpenVault,
  projectId: string,
  keep: number
): Promise<number> {
  const slot = projectSlot(vault.master, projectId);
  const refs = await listSnapshots(vault.store, slot);
  if (refs.length === 0) {
    throw new PocketError(
      `Nothing is saved under the name ${projectId}.`,
      'Run "pocket list" to see every saved project.'
    );
  }
  const removed =
    keep === 0
      ? refs
      : refs.slice(0, await findOldestKept(vault, slot, refs, keep));
  await removeSnapshots(vault.store, slot, removed);
  if (keep === 0) clearSlotState(home, vault.config.vaultId, slot);
  return removed.length;
}

export async function disconnectVault(
  home: string,
  name: string,
  config: VaultConfig
): Promise<void> {
  removeVaultConfig(home, name);
  openStore(config.storage, home).clearCache();
  await removeMaster(home, config.vaultId);
}

export async function deleteVault(vault: OpenVault): Promise<number> {
  const paths: string[] = [];
  const slots = await listSlots(vault.store);
  for (const slot of slots) {
    const refs = await listSnapshots(vault.store, slot);
    paths.push(...refs.map((ref) => snapshotPath(slot, ref.id)));
  }
  await vault.store.remove([...paths, VAULT_PATH]);
  for (const slot of slots) await vault.store.removeFolder(slotFolder(slot));
  await vault.store.removeFolder("projects");
  await vault.store.removeFolder("");
  return slots.length;
}
