import { chmodSync, existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { PocketError } from "./errors";
import { writeAtomic } from "./files";
import { git } from "./project";

const SCRIPT = "#!/bin/sh\nexec pocket scan --staged\n";

export function installHook(root: string): string {
  const folder = git(root, ["rev-parse", "--git-path", "hooks"])?.trim();
  if (!folder) throw new PocketError("This folder is not a git repository.");
  const path = resolve(root, folder, "pre-commit");
  if (existsSync(path) && readFileSync(path, "utf8") !== SCRIPT) {
    throw new PocketError(
      "This repository already has a pre-commit hook.",
      `Add this line to ${path}: pocket scan --staged || exit 1`
    );
  }
  writeAtomic(path, SCRIPT);
  chmodSync(path, 0o755);
  return path;
}
