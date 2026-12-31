import { mkdirSync, rmSync, statSync } from "node:fs";
import { dirname } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { StorageError } from "./errors";

const RETRY_MS = 50;
const ABANDONED_MS = 2 * 60_000;
const LONGEST_WAIT_MS = 3 * 60_000;

function isAbandoned(path: string): boolean {
  try {
    return Date.now() - statSync(path).mtimeMs > ABANDONED_MS;
  } catch {
    return false;
  }
}

export async function withLock<T>(
  path: string,
  work: () => Promise<T>
): Promise<T> {
  const deadline = Date.now() + LONGEST_WAIT_MS;
  mkdirSync(dirname(path), { recursive: true });
  for (;;) {
    try {
      mkdirSync(path);
      break;
    } catch (error) {
      const { code } = error as NodeJS.ErrnoException;
      if (code !== "EEXIST" && code !== "EPERM") throw error;
      if (isAbandoned(path)) rmSync(path, { recursive: true, force: true });
      if (Date.now() > deadline) {
        throw new StorageError("Another pocket command is still running.");
      }
      await wait(RETRY_MS);
    }
  }
  try {
    return await work();
  } finally {
    rmSync(path, { recursive: true, force: true });
  }
}
