import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  lstatSync,
  readFileSync,
  readdirSync,
  realpathSync
} from "node:fs";
import { basename, dirname, join, relative, resolve, sep } from "node:path";
import { PocketError } from "./errors";
import { readJson, writeAtomic, writeJson } from "./files";
import type { Project, LocalFiles } from "../types";

const MARKER = ".pocket.json";
const ENV_NAME = /^\.env(\.[\w.-]+)?$/;
const PUBLIC_NAME = /\.(example|sample|template|dist|defaults?)$/;
const SKIPPED_FOLDERS = new Set([
  "node_modules",
  "dist",
  "build",
  "out",
  "target",
  "vendor",
  "venv",
  "coverage"
]);
const MAX_FILE_BYTES = 1024 * 1024;

export function git(cwd: string, args: string[]): string | undefined {
  try {
    return execFileSync("git", args, {
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      maxBuffer: 64 * 1024 * 1024
    });
  } catch {
    return undefined;
  }
}

export function normalizeRemote(remote: string): string | undefined {
  const trimmed = remote.trim();
  const url =
    /^(?:https?|ssh|git):\/\/(?:[^@/]+@)?([^/:]+)(?::\d+)?\/(.+)$/i.exec(
      trimmed
    );
  const short = /^(?:[^@/\s]+@)?([^/:\s]{2,}):(?!\/\/)(.+)$/.exec(trimmed);
  const match = url ?? short;
  if (!match) return undefined;
  const path = match[2]!.replace(/^\/+|\/+$/g, "").replace(/\.git$/i, "");
  return `${match[1]}/${path}`.toLowerCase();
}

function findMarkedRoot(start: string): string | undefined {
  let folder = start;
  while (!existsSync(join(folder, MARKER))) {
    const parent = dirname(folder);
    if (parent === folder) return undefined;
    folder = parent;
  }
  return folder;
}

export function locateRoot(cwd: string): string {
  const gitRoot = git(cwd, ["rev-parse", "--show-toplevel"])?.trim();
  return realpathSync.native(gitRoot || findMarkedRoot(cwd) || cwd);
}

export function findProject(cwd: string): Project {
  const root = locateRoot(cwd);
  const named = readJson<{ project?: unknown }>(join(root, MARKER))?.project;
  const remote = git(root, ["remote", "get-url", "origin"]);
  const id =
    typeof named === "string" && named
      ? named
      : remote && normalizeRemote(remote);
  if (!id)
    throw new PocketError(
      "pocket cannot tell which project this is, because it has no git remote.",
      'Run "pocket init <name>" and use the same name on your other devices.'
    );
  return {
    id,
    root,
    checkout: createHash("sha256").update(root).digest("hex").slice(0, 16)
  };
}

export function findNamedFolder(cwd: string): { id: string; root: string } {
  const root = locateRoot(cwd);
  try {
    return { id: findProject(cwd).id, root };
  } catch {
    return { id: basename(root), root };
  }
}

export function nameProject(
  cwd: string,
  name: string | undefined
): { root: string; name: string } {
  const root = locateRoot(cwd);
  const chosen = (name ?? basename(root)).trim();
  if (!chosen) throw new PocketError("The project name cannot be empty.");
  writeJson(join(root, MARKER), { project: chosen });
  return { root, name: chosen };
}

export function isEnvPath(path: string): boolean {
  const parts = path.split("/");
  const name = parts.at(-1)!;
  const safe = parts.every(
    (part) =>
      part !== "" &&
      part !== "." &&
      part !== ".." &&
      part !== ".git" &&
      !["\\", ":", "\0"].some((character) => part.includes(character))
  );
  return safe && ENV_NAME.test(name) && !PUBLIC_NAME.test(name);
}

function walk(root: string, folder: string, found: string[]): void {
  for (const entry of readdirSync(folder, { withFileTypes: true })) {
    const path = join(folder, entry.name);
    if (entry.isDirectory()) {
      const skipped =
        SKIPPED_FOLDERS.has(entry.name) ||
        entry.name.startsWith(".") ||
        existsSync(join(path, ".git"));
      if (!skipped) walk(root, path, found);
    } else if (entry.isFile()) {
      const relativePath = relative(root, path).split(sep).join("/");
      if (isEnvPath(relativePath)) found.push(relativePath);
    }
  }
}

export function readLocalFiles(root: string): {
  files: LocalFiles;
  committed: string[];
} {
  const found: string[] = [];
  walk(root, root, found);
  const tracked = new Set(
    found.length > 0
      ? git(root, ["ls-files", "-z", "--", ...found])?.split("\0")
      : []
  );
  const files: LocalFiles = new Map();
  for (const path of found
    .filter((candidate) => !tracked.has(candidate))
    .sort()) {
    const content = readFileSync(join(root, path));
    if (content.length > MAX_FILE_BYTES)
      throw new PocketError(
        `${path} is larger than 1 MB, so it does not look like an env file.`
      );
    files.set(path, content);
  }
  return { files, committed: found.filter((path) => tracked.has(path)) };
}

function safeTarget(root: string, path: string): string {
  if (!isEnvPath(path))
    throw new PocketError(
      `Refusing to write "${path}", because it is not an env file inside this project.`
    );
  const target = resolve(root, path);
  let existing = dirname(target);
  while (!existsSync(existing)) existing = dirname(existing);
  const real = realpathSync.native(existing);
  if (real !== root && !real.startsWith(root + sep))
    throw new PocketError(
      `Refusing to write "${path}", because it leads outside this project.`
    );
  if (lstatSync(target, { throwIfNoEntry: false })?.isSymbolicLink())
    throw new PocketError(
      `${path} is a symbolic link, so pocket will not replace it.`
    );
  return target;
}

export function readTarget(root: string, path: string): Buffer | undefined {
  const target = safeTarget(root, path);
  return existsSync(target) ? readFileSync(target) : undefined;
}

export function writeTargets(root: string, files: LocalFiles): void {
  const targets = [...files].map(([path, content]) => ({
    target: safeTarget(root, path),
    content
  }));
  for (const { target, content } of targets) writeAtomic(target, content);
}

export function findUnignored(root: string, paths: string[]): string[] {
  if (git(root, ["rev-parse", "--git-dir"]) === undefined) return [];
  return paths.filter(
    (path) => git(root, ["check-ignore", "-q", "--", path]) === undefined
  );
}

export function folderInProject(root: string, cwd: string): string {
  return relative(root, realpathSync.native(cwd)).split(sep).join("/");
}
