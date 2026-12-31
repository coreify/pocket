import { findUnignored } from "../core/project";
import type { FileChange, PullResult, Session } from "../types";

export function formatDate(date: string): string {
  return new Date(date).toLocaleString();
}

export function printJson(value: unknown): void {
  console.log(JSON.stringify(value, null, 2));
}

export function printChanges(changes: FileChange[]): void {
  for (const change of changes) {
    const quiet =
      change.kind === "changed" ? "only comments or formatting" : "";
    const details = change.names.join(" ") || quiet;
    console.log(
      `  ${change.kind.padEnd(8)} ${change.path}${details ? `  ${details}` : ""}`
    );
  }
}

export function warnUnignored(root: string, paths: string[]): void {
  const exposed = findUnignored(root, paths);
  if (exposed.length > 0) {
    console.warn(
      `Warning: git does not ignore ${exposed.join(", ")}. Add them to .gitignore so they are never committed.`
    );
  }
}

export function reportWritten(
  session: Session,
  result: PullResult | undefined,
  verb: string
): void {
  if (!result) {
    console.log("Nothing was changed.");
    return;
  }
  console.log(
    result.written.length > 0
      ? `${verb} version ${result.version}: ${result.written.join(", ")}`
      : `Already matches version ${result.version}.`
  );
  if (result.rivals > 0) {
    console.warn(
      `Warning: another device saved version ${result.version} at the same time. Run "pocket history" to compare them.`
    );
  }
  warnUnignored(session.project.root, result.paths);
}
