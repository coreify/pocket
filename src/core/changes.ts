import { parseDotenv } from "./dotenv";
import type { LocalFiles, FileChange } from "../types";

export function changedNames(
  before: Buffer | undefined,
  after: Buffer | undefined
): string[] {
  const left = parseDotenv(before ?? "");
  const right = parseDotenv(after ?? "");
  return [...new Set([...left.keys(), ...right.keys()])].flatMap((name) => {
    if (!left.has(name)) return [`+${name}`];
    if (!right.has(name)) return [`-${name}`];
    return left.get(name) === right.get(name) ? [] : [`~${name}`];
  });
}

export function compareFiles(
  saved: LocalFiles,
  local: LocalFiles
): FileChange[] {
  const paths = [...new Set([...saved.keys(), ...local.keys()])].sort();
  return paths.flatMap((path): FileChange[] => {
    const before = saved.get(path);
    const after = local.get(path);
    if (before && after && before.equals(after)) return [];
    const kind = !before ? "added" : !after ? "missing" : "changed";
    return [
      {
        path,
        kind,
        names: kind === "missing" ? [] : changedNames(before, after)
      }
    ];
  });
}
