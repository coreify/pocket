import { randomBytes, randomUUID } from "node:crypto";
import {
  open,
  projectKeys,
  projectSlot,
  sameHash,
  seal,
  vaultCheck
} from "./crypto";
import { PocketError } from "./errors";
import { mapLimited } from "./run-limited";
import type {
  OpenProject,
  OpenVault,
  Snapshot,
  SnapshotRef,
  Store,
  VaultFile
} from "../types";

export const VAULT_PATH = "vault.json";
const SNAPSHOT_NAME = /^(\d{6})-[0-9a-f]{12}\.pocket$/;
const PLACEHOLDER_NAME = /^\.\d{6}-[0-9a-f]{12}\.pocket\.icloud$/;
const SLOT_NAME = /^[0-9a-f]{32}$/;
export const PARALLEL_READS = 8;

function parseVault(content: Buffer): VaultFile {
  try {
    return JSON.parse(content.toString()) as VaultFile;
  } catch {
    throw new PocketError(
      "The vault file in your storage is not readable.",
      "Let your cloud drive finish syncing and try again."
    );
  }
}

export async function findVault(store: Store): Promise<VaultFile | undefined> {
  const content = await store.read(VAULT_PATH);
  if (!content) {
    const names = await store.list("");
    if (names.includes("projects") || names.includes(".vault.json.icloud")) {
      throw new PocketError(
        "This folder holds pocket data, but its vault file has not synced yet.",
        "Let your cloud drive finish syncing and try again."
      );
    }
    return undefined;
  }
  const vault = parseVault(content);
  if (
    vault.format !== 1 ||
    !/^[0-9a-f-]{36}$/.test(vault.id) ||
    typeof vault.check !== "string"
  ) {
    throw new PocketError(
      "This vault was made by a newer version of pocket, or is damaged.",
      'Update with "npm install -g @coreify/pocket".'
    );
  }
  return vault;
}

export async function assertCurrentVault(
  store: Store,
  vaultId: string
): Promise<void> {
  await store.check();
  const vault = await findVault(store);
  if (!vault) {
    throw new PocketError(
      `There is no vault in ${store.location} any more.`,
      "Let your cloud drive finish syncing and try again."
    );
  }
  if (vault.id !== vaultId) {
    throw new PocketError(
      "The recovery key of this vault was changed on another device.",
      'Run "pocket setup" and enter the new recovery key.'
    );
  }
}

export function newVault(master: Uint8Array): VaultFile {
  const id = randomUUID();
  return { format: 1, id, check: vaultCheck(master, id) };
}

function encodeVault(vault: VaultFile): Buffer {
  return Buffer.from(`${JSON.stringify(vault, null, 2)}\n`);
}

export function storeVault(store: Store, vault: VaultFile): Promise<void> {
  return store.write(VAULT_PATH, encodeVault(vault));
}

export function unlocks(vault: VaultFile, master: Uint8Array): boolean {
  return sameHash(vault.check, vaultCheck(master, vault.id));
}

export function openSlot(master: Uint8Array, slot: string): OpenProject {
  return { slot, keys: projectKeys(master, slot) };
}

export function openProject(
  master: Uint8Array,
  projectId: string
): OpenProject {
  return openSlot(master, projectSlot(master, projectId));
}

export async function listSlots(store: Store): Promise<string[]> {
  return (await store.list("projects")).filter((name) => SLOT_NAME.test(name));
}

export function slotFolder(slot: string): string {
  return `projects/${slot}`;
}

export function snapshotPath(slot: string, id: string): string {
  return `projects/${slot}/${id}.pocket`;
}

export async function listSnapshots(
  store: Store,
  slot: string
): Promise<SnapshotRef[]> {
  const names = await store.list(`projects/${slot}`);
  if (names.some((name) => PLACEHOLDER_NAME.test(name))) {
    throw new PocketError(
      "Some saved versions are still in iCloud and not on this device.",
      `In Finder, right-click ${store.location} and choose "Keep Downloaded", then try again.`
    );
  }
  return names
    .flatMap((name) => {
      const match = SNAPSHOT_NAME.exec(name);
      return match
        ? [{ id: name.slice(0, -".pocket".length), version: Number(match[1]) }]
        : [];
    })
    .sort(
      (left, right) =>
        left.version - right.version || left.id.localeCompare(right.id)
    );
}

export async function readSnapshot(
  store: Store,
  project: OpenProject,
  ref: SnapshotRef
): Promise<Snapshot> {
  const sealed = await store.read(snapshotPath(project.slot, ref.id));
  if (!sealed) {
    throw new PocketError(
      `Saved version ${ref.version} is no longer in your storage.`
    );
  }
  const plaintext = await open(
    project.keys,
    `${project.slot}/${ref.id}`,
    sealed
  );
  return JSON.parse(Buffer.from(plaintext).toString("utf8")) as Snapshot;
}

export async function sealSnapshot(
  project: OpenProject,
  snapshot: Snapshot,
  id: string
): Promise<[string, Uint8Array]> {
  const sealed = await seal(
    project.keys,
    `${project.slot}/${id}`,
    Buffer.from(JSON.stringify(snapshot))
  );
  return [snapshotPath(project.slot, id), sealed];
}

export async function writeSnapshot(
  store: Store,
  project: OpenProject,
  snapshot: Snapshot
): Promise<SnapshotRef> {
  const id = `${String(snapshot.version).padStart(6, "0")}-${randomBytes(6).toString("hex")}`;
  await store.create(new Map([await sealSnapshot(project, snapshot, id)]));
  return { id, version: snapshot.version };
}

export function prefetchSnapshots(
  store: Store,
  slot: string,
  refs: SnapshotRef[]
): Promise<void> {
  return store.prefetch(refs.map((ref) => snapshotPath(slot, ref.id)));
}

export async function removeSnapshots(
  store: Store,
  slot: string,
  refs: SnapshotRef[]
): Promise<void> {
  await store.remove(refs.map((ref) => snapshotPath(slot, ref.id)));
  if ((await listSnapshots(store, slot)).length === 0) {
    await store.removeFolder(slotFolder(slot));
  }
}

export async function listProjects(
  vault: OpenVault
): Promise<{ projects: Snapshot[]; unreadable: number }> {
  const { store, master } = vault;
  const found: { slot: string; ref: SnapshotRef }[] = [];
  for (const slot of await listSlots(store)) {
    const ref = (await listSnapshots(store, slot)).at(-1);
    if (ref) found.push({ slot, ref });
  }
  await store.prefetch(
    found.map(({ slot, ref }) => snapshotPath(slot, ref.id))
  );
  const newest = await mapLimited(found, PARALLEL_READS, ({ slot, ref }) =>
    readSnapshot(store, openSlot(master, slot), ref).catch(() => null)
  );
  return {
    projects: newest
      .filter((snapshot) => snapshot !== null)
      .sort((left, right) => left.project.localeCompare(right.project)),
    unreadable: newest.filter((snapshot) => snapshot === null).length
  };
}
