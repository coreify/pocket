import { changedNames, compareFiles } from "./changes";
import { parseDotenv } from "./dotenv";
import { decodeFiles } from "./sync";
import type {
  FileChange,
  HistoryEntry,
  LocalFiles,
  Snapshot,
  VariableChange
} from "../types";

const DAY = 24 * 60 * 60 * 1000;
const KINDS = { "+": "added", "~": "changed", "-": "removed" } as const;

export function trackVariables(entries: HistoryEntry[]): VariableChange[] {
  let previous: LocalFiles = new Map();
  return [...entries].reverse().flatMap(({ snapshot }) => {
    if (!snapshot) return [];
    const current = decodeFiles(snapshot);
    const paths = new Set([...previous.keys(), ...current.keys()]);
    const changes = [...paths].flatMap((path) =>
      changedNames(previous.get(path), current.get(path)).map((entry) => ({
        path,
        name: entry.slice(1),
        kind: KINDS[entry[0] as keyof typeof KINDS],
        version: snapshot.version,
        createdAt: snapshot.createdAt,
        device: snapshot.device
      }))
    );
    previous = current;
    return changes;
  });
}

export function findStale(
  entries: HistoryEntry[],
  days: number,
  now = Date.now()
): VariableChange[] {
  const last = new Map<string, VariableChange>();
  for (const change of trackVariables(entries)) {
    last.set(`${change.path}\0${change.name}`, change);
  }
  return [...last.values()]
    .filter(
      (change) =>
        change.kind !== "removed" &&
        now - Date.parse(change.createdAt) >= days * DAY
    )
    .sort((left, right) => left.createdAt.localeCompare(right.createdAt));
}

export function compareSnapshots(from: Snapshot, to: Snapshot): FileChange[] {
  return compareFiles(decodeFiles(from), decodeFiles(to));
}

export function countVariables(files: LocalFiles): number {
  return [...files.values()].reduce(
    (total, content) => total + parseDotenv(content).size,
    0
  );
}
