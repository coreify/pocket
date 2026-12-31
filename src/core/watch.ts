import { setTimeout as wait } from "node:timers/promises";
import { compareFiles } from "./changes";
import { PocketError, StorageError } from "./errors";
import { readLocalFiles } from "./project";
import { pull, push, readLatest, refreshProject, savedCheckout } from "./sync";
import type { Latest, LocalFiles, Session } from "../types";

const REMOTE_INTERVAL = 30_000;
const LONGEST_PAUSE = 5 * 60_000;

export interface WatchEvents {
  pushed(version: number, paths: string[]): void;
  pulled(version: number, paths: string[]): void;
  problem(message: string): void;
}

function hasEdits(latest: Latest | undefined, files: LocalFiles): boolean {
  return compareFiles(latest?.files ?? new Map(), files).some(
    (change) => change.kind !== "missing"
  );
}

export async function watchProject(
  session: Session,
  intervalMs: number,
  events: WatchEvents,
  signal: AbortSignal
): Promise<void> {
  const { root } = session.project;
  const usual = session.vault.store.remote
    ? Math.max(intervalMs, REMOTE_INTERVAL)
    : intervalMs;
  let pause = usual;
  let nextCheck = 0;
  let previous = readLocalFiles(root).files;
  let latest: Latest | undefined;
  let blocked: LocalFiles | undefined;
  let lastProblem = "";

  const syncNow = async (files: LocalFiles) => {
    await refreshProject(session);
    latest = await readLatest(session);
    if (latest && latest.ref.id !== savedCheckout(session)?.base) {
      const result = await pull(session, false, async (paths) => {
        throw new PocketError(
          `${paths.join(", ")} changed here and on another device.`,
          'Run "pocket pull --force" to take theirs, or "pocket push --force" to keep yours.'
        );
      });
      if (result && result.written.length > 0) {
        events.pulled(result.version, result.written);
      }
      previous = readLocalFiles(root).files;
      return;
    }
    if (!hasEdits(latest, files)) return;
    const result = await push(session, {
      force: false,
      prune: false,
      note: ""
    });
    latest = await readLatest(session);
    events.pushed(
      result.version,
      result.changes.map((change) => change.path)
    );
  };

  while (!signal.aborted) {
    const { files } = readLocalFiles(root);
    const settled = compareFiles(previous, files).length === 0;
    previous = files;
    const waiting = blocked && compareFiles(blocked, files).length === 0;
    const due = Date.now() >= nextCheck;
    if (settled && (due || (!waiting && hasEdits(latest, files)))) {
      try {
        await syncNow(files);
        blocked = undefined;
        pause = usual;
        lastProblem = "";
      } catch (error) {
        const { message } = error as Error;
        blocked = files;
        if (error instanceof StorageError) {
          pause = Math.min(pause * 2, LONGEST_PAUSE);
        }
        if (message !== lastProblem) events.problem(message);
        lastProblem = message;
      }
      nextCheck = Date.now() + pause;
    }
    await wait(intervalMs, undefined, { signal }).catch(() => undefined);
  }
}
