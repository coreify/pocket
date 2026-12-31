import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { readConfig } from "../../core/config";
import { parseDotenv } from "../../core/dotenv";
import { PocketError } from "../../core/errors";
import { writeAtomic } from "../../core/files";
import { extendExample, generateTypes } from "../../core/generate";
import { installHook } from "../../core/hook";
import { countVariables } from "../../core/insights";
import {
  findProject,
  findUnignored,
  folderInProject,
  locateRoot,
  readLocalFiles
} from "../../core/project";
import {
  describeRemotes,
  describeSharedClient,
  remoteName
} from "../../core/rclone";
import { scanProject } from "../../core/scan";
import { getStatus, readLatest, startSession } from "../../core/sync";
import { loadVariables, openSession, openVault } from "../context";
import type { Command, Context } from "../context";
import type { LocalFiles } from "../../types";

const EXAMPLES = [".env.example", ".env.sample", ".env.template"];

function findExample(cwd: string): string | undefined {
  return EXAMPLES.map((name) => join(cwd, name)).find((path) =>
    existsSync(path)
  );
}

function useLocal(context: Context): Context {
  return { ...context, options: { ...context.options, local: true } };
}

function namesInFolder(context: Context): Set<string> {
  const root = locateRoot(context.cwd);
  const folder = folderInProject(root, context.cwd);
  const prefix = folder ? `${folder}/` : "";
  const names = new Set<string>();
  for (const [path, content] of readLocalFiles(root).files) {
    const inside =
      path.startsWith(prefix) && !path.slice(prefix.length).includes("/");
    if (inside) for (const name of parseDotenv(content).keys()) names.add(name);
  }
  if (names.size === 0) {
    throw new PocketError(
      "There are no env files in this folder.",
      'Run "pocket pull" to bring them here.'
    );
  }
  return names;
}

export const check: Command = async (context) => {
  const path = findExample(context.cwd);
  if (!path) {
    throw new PocketError(
      "There is no .env.example in this folder.",
      'Run "pocket example" to make one.'
    );
  }
  const wanted = [...parseDotenv(readFileSync(path)).keys()];
  const { variables } = await loadVariables(useLocal(context), true).catch(
    () => ({ variables: new Map<string, string>() })
  );
  const missing = wanted.filter(
    (name) => !variables.get(name) && !process.env[name]
  );
  if (missing.length === 0) {
    console.log(`All ${wanted.length} variables are set.`);
    return 0;
  }
  console.error(`Missing or empty: ${missing.join(", ")}`);
  return 1;
};

export const example: Command = async (context) => {
  const names = namesInFolder(context);
  const path = findExample(context.cwd) ?? join(context.cwd, EXAMPLES[0]!);
  const current = existsSync(path) ? readFileSync(path, "utf8") : "";
  const { content, added } = extendExample(current, names);
  if (added.length === 0) {
    console.log(`${path} already lists every variable.`);
    return;
  }
  writeAtomic(path, content);
  console.log(`Added to ${path}, without values: ${added.join(", ")}`);
};

export const types: Command = async (context) => {
  console.log(generateTypes(namesInFolder(context)));
};

async function savedFiles(context: Context): Promise<LocalFiles> {
  if (!readConfig(context.home)) return new Map();
  try {
    const session = await openSession(context);
    return (await readLatest(session))?.files ?? new Map();
  } catch (error) {
    console.warn(`Checking with local files only. ${(error as Error).message}`);
    return new Map();
  }
}

export const scan: Command = async (context) => {
  const root = locateRoot(context.cwd);
  const sources = [readLocalFiles(root).files, await savedFiles(context)];
  const { leaks, scanned } = scanProject(root, sources, context.options.staged);
  if (leaks.length === 0) {
    console.log(`No secrets found in ${scanned} files.`);
    return 0;
  }
  console.error("Secrets found in files git tracks:");
  for (const leak of leaks) {
    console.error(`  ${leak.path}:${leak.line}  ${leak.name}`);
  }
  console.error("Remove them, and change any secret that was already pushed.");
  return 1;
};

export const hook: Command = async (context) => {
  const path = installHook(locateRoot(context.cwd));
  console.log(`pocket now scans for secrets before every commit: ${path}`);
};

export const doctor: Command = async (context) => {
  let problems = 0;
  const report = (good: boolean, message: string) => {
    if (!good) problems++;
    console.log(`${good ? "ok     " : "problem"}  ${message}`);
  };
  const attempt = async <T>(work: () => T | Promise<T>) => {
    try {
      return await work();
    } catch (error) {
      report(false, (error as Error).message);
      return undefined;
    }
  };

  const project = await attempt(() => findProject(context.cwd));
  if (project) report(true, `Project is ${project.id}`);
  const vault = await attempt(() => openVault(context, project?.id));
  if (vault) {
    report(true, `Vault "${vault.name}" opens at ${vault.store.location}`);
    if (vault.store.remote) {
      const name = remoteName(vault.store.location);
      const shared = (await describeRemotes()).get(name)?.sharedClient ?? false;
      report(
        !shared,
        shared ? describeSharedClient(name) : `${name} uses its own sign-in`
      );
    }
  }
  if (project) {
    const { files, committed } = readLocalFiles(project.root);
    report(
      committed.length === 0,
      committed.length === 0
        ? "No env file is committed to git"
        : `Git tracks ${committed.join(", ")}`
    );
    const exposed = findUnignored(project.root, [...files.keys()]);
    report(
      exposed.length === 0,
      exposed.length === 0
        ? `${files.size} env files with ${countVariables(files)} variables, all ignored by git`
        : `Git does not ignore ${exposed.join(", ")}`
    );
  }
  if (project && vault) {
    const session = startSession(context.home, vault, project);
    const status = await attempt(() => getStatus(session));
    if (status) {
      report(
        status.latest !== undefined && status.changes.length === 0,
        !status.latest
          ? 'Nothing is saved yet. Run "pocket push"'
          : status.changes.length === 0
            ? `This folder matches version ${status.latest.ref.version}`
            : `This folder differs from version ${status.latest.ref.version}. Run "pocket status"`
      );
      if (status.latest && status.latest.rivals > 0) {
        report(false, "Two devices saved the newest version at the same time");
      }
    }
  }
  console.log(
    problems === 0 ? "\nNo problems found." : `\n${problems} to look at.`
  );
  return problems === 0 ? 0 : 1;
};
