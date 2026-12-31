import {
  clearCheckout,
  deviceHashKey,
  readCheckout,
  readNewestSeen,
  saveCheckout,
  saveNewestSeen
} from "./config";
import { compareFiles } from "./changes";
import { keyedHash } from "./crypto";
import { PocketError } from "./errors";
import { readLocalFiles, readTarget, writeTargets } from "./project";
import { mapLimited } from "./run-limited";
import {
  assertCurrentVault,
  listSnapshots,
  openProject,
  PARALLEL_READS,
  readSnapshot,
  slotFolder,
  writeSnapshot
} from "./vault";
import type {
  OpenVault,
  Project,
  LocalFiles,
  Snapshot,
  SnapshotRef,
  Session,
  Latest,
  Status,
  PushOptions,
  PushResult,
  PullResult,
  HistoryEntry,
  ConfirmOverwrite
} from "../types";

export function startSession(
  home: string,
  vault: OpenVault,
  project: Project
): Session {
  return {
    home,
    vault,
    project,
    vaultProject: openProject(vault.master, project.id)
  };
}

export function decodeFiles(snapshot: Snapshot): LocalFiles {
  return new Map(
    snapshot.files.map((file) => [
      file.path,
      Buffer.from(file.content, "base64")
    ])
  );
}

function hashFile(session: Session, content: Buffer): string {
  return keyedHash(deviceHashKey(session.home), content);
}

async function readVerified(
  session: Session,
  ref: SnapshotRef
): Promise<Snapshot> {
  const snapshot = await readSnapshot(
    session.vault.store,
    session.vaultProject,
    ref
  );
  if (
    snapshot.version !== ref.version ||
    snapshot.project !== session.project.id
  ) {
    throw new PocketError(
      `Saved version ${ref.version} does not belong to this project.`
    );
  }
  return snapshot;
}

async function findReadable(
  session: Session,
  refs: SnapshotRef[]
): Promise<Latest | undefined> {
  for (const ref of [...refs].reverse()) {
    const snapshot = await readVerified(session, ref).catch(() => undefined);
    if (snapshot) return describeLatest(ref, snapshot, refs);
  }
  return undefined;
}

function describeLatest(
  ref: SnapshotRef,
  snapshot: Snapshot,
  refs: SnapshotRef[]
): Latest {
  return {
    ref,
    snapshot,
    files: decodeFiles(snapshot),
    rivals: refs.filter((other) => other.version === ref.version).length - 1
  };
}

async function readNewest(
  session: Session,
  ref: SnapshotRef,
  refs: SnapshotRef[]
): Promise<Snapshot> {
  try {
    return await readVerified(session, ref);
  } catch (error) {
    const older = await findReadable(session, refs);
    const advice = older
      ? `run "pocket restore ${older.ref.version}", then "pocket push --force"`
      : 'run "pocket push --force" on a device that has the env files';
    throw new PocketError(
      (error as Error).message,
      `Let your cloud drive finish syncing and try again. If that does not help, ${advice}.`
    );
  }
}

async function readUsable(
  session: Session
): Promise<{ latest: Latest | undefined; damaged: boolean }> {
  const { vault, home, vaultProject } = session;
  const refs = await listSnapshots(vault.store, vaultProject.slot);
  const newest = refs.at(-1);
  if (!newest) return { latest: undefined, damaged: false };
  const latest = await findReadable(session, refs);
  saveNewestSeen(home, vault.config.vaultId, vaultProject.slot, newest.version);
  return { latest, damaged: latest?.ref.id !== newest.id };
}

export async function readLatest(
  session: Session,
  allowOlder = false
): Promise<Latest | undefined> {
  const { vault, home, vaultProject } = session;
  const refs = await listSnapshots(vault.store, vaultProject.slot);
  const ref = refs.at(-1);
  const seen = readNewestSeen(home, vault.config.vaultId, vaultProject.slot);
  if (!allowOlder && (ref?.version ?? 0) < seen) {
    throw new PocketError(
      `This device has seen version ${seen}, but your storage only has ${ref ? `version ${ref.version}` : "nothing"}.`,
      "Let your cloud drive finish syncing. If newer versions were really removed, use --force."
    );
  }
  if (!ref) return undefined;
  const snapshot = await readNewest(session, ref, refs);
  saveNewestSeen(home, vault.config.vaultId, vaultProject.slot, ref.version);
  return describeLatest(ref, snapshot, refs);
}

function rememberSync(session: Session, base: string, files: LocalFiles): void {
  const hashes = Object.fromEntries(
    [...files].map(([path, content]) => [path, hashFile(session, content)])
  );
  saveCheckout(
    session.home,
    session.vault.config.vaultId,
    session.vaultProject.slot,
    session.project.checkout,
    { base, files: hashes }
  );
}

export function savedCheckout(session: Session) {
  return readCheckout(
    session.home,
    session.vault.config.vaultId,
    session.vaultProject.slot,
    session.project.checkout
  );
}

export async function getStatus(session: Session): Promise<Status> {
  const latest = await readLatest(session);
  const { files, committed } = readLocalFiles(session.project.root);
  const changes = compareFiles(latest?.files ?? new Map(), files);
  return {
    latest,
    changes,
    behind:
      latest !== undefined &&
      changes.length > 0 &&
      savedCheckout(session)?.base !== latest.ref.id,
    committed
  };
}

async function saveVersion(
  session: Session,
  latest: Latest | undefined,
  next: LocalFiles,
  note: string
): Promise<number> {
  if (session.vault.store.remote) {
    await assertCurrentVault(session.vault.store, session.vault.config.vaultId);
  }
  const seen = readNewestSeen(
    session.home,
    session.vault.config.vaultId,
    session.vaultProject.slot
  );
  const version = Math.max(latest?.ref.version ?? 0, seen) + 1;
  const ref = await writeSnapshot(session.vault.store, session.vaultProject, {
    project: session.project.id,
    version,
    parent: latest?.ref.id ?? null,
    createdAt: new Date().toISOString(),
    device: session.vault.config.device,
    note,
    files: [...next].map(([path, content]) => ({
      path,
      content: content.toString("base64")
    }))
  });
  saveNewestSeen(
    session.home,
    session.vault.config.vaultId,
    session.vaultProject.slot,
    version
  );
  rememberSync(session, ref.id, next);
  return version;
}

export async function editSaved(
  session: Session,
  note: string,
  edit: (files: LocalFiles) => LocalFiles
): Promise<number> {
  const latest = await readLatest(session);
  const next = edit(new Map(latest?.files));
  const known = savedCheckout(session);
  const version = await saveVersion(session, latest, next, note);
  if (known) {
    saveCheckout(
      session.home,
      session.vault.config.vaultId,
      session.vaultProject.slot,
      session.project.checkout,
      known
    );
  } else {
    clearCheckout(
      session.home,
      session.vault.config.vaultId,
      session.vaultProject.slot,
      session.project.checkout
    );
  }
  return version;
}

export function refreshProject(session: Session): Promise<void> {
  return session.vault.store.refresh(slotFolder(session.vaultProject.slot));
}

export async function push(
  session: Session,
  options: PushOptions
): Promise<PushResult> {
  const { latest, damaged } = options.force
    ? await readUsable(session)
    : { latest: await readLatest(session), damaged: false };
  const { files: local, committed } = readLocalFiles(session.project.root);
  if (local.size === 0) {
    throw new PocketError(
      "There are no env files to push here.",
      latest
        ? 'Run "pocket pull" to bring back the saved ones.'
        : "pocket looks for .env and .env.* files that are not committed to git."
    );
  }
  const saved: LocalFiles = latest?.files ?? new Map();
  const kept = options.prune
    ? []
    : [...saved.keys()].filter((path) => !local.has(path));
  const next: LocalFiles = new Map([
    ...local,
    ...kept.map((path): [string, Buffer] => [path, saved.get(path)!])
  ]);
  const changes = compareFiles(saved, next);
  if (latest && !damaged && changes.length === 0) {
    rememberSync(session, latest.ref.id, next);
    return {
      version: latest.ref.version,
      saved: false,
      changes,
      kept,
      paths: [...local.keys()],
      committed
    };
  }
  if (
    latest &&
    !options.force &&
    savedCheckout(session)?.base !== latest.ref.id
  ) {
    throw new PocketError(
      `Version ${latest.ref.version} was saved from ${latest.snapshot.device} and is not in this folder yet.`,
      'Run "pocket pull" first, or "pocket push --force" to save yours on top. Older versions stay in history.'
    );
  }
  const version = await saveVersion(session, latest, next, options.note);
  return {
    version,
    saved: true,
    changes,
    kept,
    paths: [...local.keys()],
    committed
  };
}

async function applyFiles(
  session: Session,
  files: LocalFiles,
  base: string,
  confirm: ConfirmOverwrite
): Promise<string[] | undefined> {
  const { root } = session.project;
  const synced = savedCheckout(session)?.files ?? {};
  const pending: LocalFiles = new Map();
  const unsaved: string[] = [];
  for (const [path, content] of files) {
    const current = readTarget(root, path);
    if (current?.equals(content)) continue;
    pending.set(path, content);
    if (current && hashFile(session, current) !== synced[path])
      unsaved.push(path);
  }
  if (unsaved.length > 0 && !(await confirm(unsaved))) return undefined;
  writeTargets(root, pending);
  rememberSync(session, base, files);
  return [...pending.keys()];
}

function nothingSaved(session: Session): PocketError {
  return new PocketError(
    `Nothing is saved yet for ${session.project.id}.`,
    'Run "pocket push" on the device that has the env files.'
  );
}

export async function pull(
  session: Session,
  force: boolean,
  confirm: ConfirmOverwrite
): Promise<PullResult | undefined> {
  const latest = await readLatest(session, force);
  if (!latest) throw nothingSaved(session);
  const written = await applyFiles(
    session,
    latest.files,
    latest.ref.id,
    confirm
  );
  return (
    written && {
      version: latest.ref.version,
      written,
      paths: [...latest.files.keys()],
      rivals: latest.rivals
    }
  );
}

export async function getHistory(session: Session): Promise<HistoryEntry[]> {
  const refs = await listSnapshots(
    session.vault.store,
    session.vaultProject.slot
  );
  if (refs.length === 0) throw nothingSaved(session);
  return mapLimited(refs.reverse(), PARALLEL_READS, async (ref) => ({
    ...ref,
    snapshot: await readVerified(session, ref).catch(() => undefined)
  }));
}

export async function findVersion(
  session: Session,
  wanted: string
): Promise<{ ref: SnapshotRef; snapshot: Snapshot; newest: SnapshotRef }> {
  const refs = await listSnapshots(
    session.vault.store,
    session.vaultProject.slot
  );
  const matches = refs.filter(
    (ref) => String(ref.version) === wanted || ref.id === wanted
  );
  const [ref] = matches;
  if (!ref) {
    throw new PocketError(
      `There is no saved version ${wanted}.`,
      'Run "pocket history" to see them all.'
    );
  }
  if (matches.length > 1) {
    throw new PocketError(
      `Two devices saved a version ${wanted}.`,
      `Choose one by its full id: ${matches.map((match) => match.id).join(" or ")}`
    );
  }
  return {
    ref,
    snapshot: await readVerified(session, ref),
    newest: refs.at(-1)!
  };
}

export async function restore(
  session: Session,
  wanted: string,
  confirm: ConfirmOverwrite
): Promise<PullResult | undefined> {
  const { ref, snapshot, newest } = await findVersion(session, wanted);
  const files = decodeFiles(snapshot);
  const written = await applyFiles(session, files, newest.id, confirm);
  return (
    written && {
      version: ref.version,
      written,
      paths: [...files.keys()],
      rivals: 0
    }
  );
}
