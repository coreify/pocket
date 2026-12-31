import * as prompts from "@clack/prompts";
import {
  deployVariables,
  DEPLOY_TARGETS,
  findTarget,
  splitDeployable
} from "../../core/deploy";
import {
  assertName,
  parseDotenv,
  setVariable,
  unsetVariable
} from "../../core/dotenv";
import { PocketError } from "../../core/errors";
import { EXPORT_FORMATS, exportVariables } from "../../core/generate";
import {
  folderInProject,
  isEnvPath,
  locateRoot,
  readLocalFiles,
  readTarget,
  writeTargets
} from "../../core/project";
import { runCommand } from "../../core/run";
import { editSaved, readLatest } from "../../core/sync";
import {
  answered,
  confirmAction,
  confirmOverwrite,
  loadVariables,
  openSession,
  readPrivately,
  requireArgument
} from "../context";
import type { Command, Context } from "../context";
import type { ExportFormat, Variables } from "../../types";

function chooseLocalFile(context: Context): { root: string; path: string } {
  const root = locateRoot(context.cwd);
  const folder = folderInProject(root, context.cwd);
  const { env, file } = context.options;
  const name = file ?? (env ? `.env.${env}` : ".env");
  const path = folder ? `${folder}/${name}` : name;
  if (!isEnvPath(path)) {
    throw new PocketError(`${name} is not an env file pocket can change.`);
  }
  return { root, path };
}

function pickVariables(
  variables: Variables,
  list: string | undefined
): Variables {
  if (list === undefined) return variables;
  const names = list
    .split(",")
    .map((name) => name.trim())
    .filter(Boolean);
  if (names.length === 0) {
    throw new PocketError("Name at least one variable after --only.");
  }
  const missing = names.filter((name) => !variables.has(name));
  if (missing.length > 0) {
    throw new PocketError(
      `These variables are not saved: ${missing.join(", ")}`
    );
  }
  return new Map(names.map((name) => [name, variables.get(name)!]));
}

async function readText(context: Context, path: string, root: string) {
  if (!context.options.saved) return readTarget(root, path)?.toString() ?? "";
  const latest = await readLatest(await openSession(context));
  return latest?.files.get(path)?.toString() ?? "";
}

async function changeFile(
  context: Context,
  change: (text: string) => string,
  note: string
): Promise<string> {
  const { root, path } = chooseLocalFile(context);
  if (context.options.saved) {
    const version = await editSaved(
      await openSession(context),
      context.options.note || note,
      (files) => {
        const text = files.get(path)?.toString() ?? "";
        return files.set(path, Buffer.from(change(text)));
      }
    );
    return `${path}, saved as version ${version}.`;
  }
  const next = change(readTarget(root, path)?.toString() ?? "");
  writeTargets(root, new Map([[path, Buffer.from(next)]]));
  return `${path}. Run "pocket push" to save it.`;
}

export const run: Command = async (context) => {
  if (context.rest.length === 0) {
    throw new PocketError(
      "Put the command after two dashes.",
      "For example: pocket run -- npm run dev"
    );
  }
  const { variables } = await loadVariables(context, true);
  const chosen = pickVariables(variables, context.options.only);
  return runCommand(context.rest, chosen, context.options.mask);
};

export const get: Command = async (context) => {
  const name = requireArgument(
    context,
    "Say which variable to print.",
    "pocket get API_KEY"
  );
  const { root, path } = chooseLocalFile(context);
  const value = parseDotenv(await readText(context, path, root)).get(name);
  if (value === undefined) {
    throw new PocketError(`${name} is not in ${path}.`);
  }
  console.log(value);
};

export const set: Command = async (context) => {
  const input = requireArgument(
    context,
    "Say which variable to set.",
    "pocket set API_KEY"
  );
  const separator = input.indexOf("=");
  const name = separator < 0 ? input : input.slice(0, separator);
  assertName(name);
  chooseLocalFile(context);
  const value =
    separator < 0
      ? await readPrivately(context, `Value for ${name}`)
      : input.slice(separator + 1);
  const place = await changeFile(
    context,
    (text) => setVariable(text, name, value),
    `Set ${name}`
  );
  console.log(`Set ${name} in ${place}`);
};

export const unset: Command = async (context) => {
  const name = requireArgument(
    context,
    "Say which variable to remove.",
    "pocket unset API_KEY"
  );
  const { path } = chooseLocalFile(context);
  const place = await changeFile(
    context,
    (text) => {
      if (!parseDotenv(text).has(name)) {
        throw new PocketError(`${name} is not in ${path}.`);
      }
      return unsetVariable(text, name);
    },
    `Removed ${name}`
  );
  console.log(`Removed ${name} from ${place}`);
};

export const use: Command = async (context) => {
  const name = requireArgument(
    context,
    "Say which env file to use.",
    "pocket use staging"
  );
  const session = await openSession(context);
  const { root } = session.project;
  const folder = folderInProject(root, context.cwd);
  const inFolder = (file: string) => (folder ? `${folder}/${file}` : file);
  const target = inFolder(".env");
  const source = inFolder(`.env.${name}`);
  const { files: local } = readLocalFiles(root);
  const saved = (await readLatest(session))?.files;
  const content = local.get(source) ?? saved?.get(source);
  if (!content) {
    throw new PocketError(`There is no ${source} here or in your vault.`);
  }
  const current = readTarget(root, target);
  const copies = [
    saved?.get(target),
    ...[...local].filter(([path]) => path !== target).map(([, file]) => file),
    ...(saved?.values() ?? [])
  ];
  const safe = !current || copies.some((copy) => copy?.equals(current));
  if (!safe && !(await confirmOverwrite(context, [target]))) return;
  writeTargets(root, new Map([[target, content]]));
  console.log(`${target} now holds ${source}.`);
};

export const exportCommand: Command = async (context) => {
  const format = context.options.format as ExportFormat;
  if (!EXPORT_FORMATS.includes(format)) {
    throw new PocketError(
      `pocket cannot export as "${format}".`,
      `Choose one of: ${EXPORT_FORMATS.join(", ")}`
    );
  }
  const { variables, projectId } = await loadVariables(context, true);
  console.log(exportVariables(variables, format, projectId));
};

async function chooseEnvironment(
  context: Context,
  needed: boolean
): Promise<string | undefined> {
  if (context.options.env || !needed) return context.options.env;
  if (!context.interactive) {
    throw new PocketError(
      "Choose an environment with --env.",
      "For example: pocket deploy vercel --env production"
    );
  }
  return answered(
    await prompts.select({
      message: "Which environment?",
      options: ["production", "preview", "development"].map((value) => ({
        value,
        label: value
      }))
    })
  );
}

export const deploy: Command = async (context) => {
  const target = findTarget(context.args[0]);
  const { label, needsEnvironment } = DEPLOY_TARGETS[target];
  const env = await chooseEnvironment(context, needsEnvironment);
  const chosen: Context = env
    ? { ...context, options: { ...context.options, env } }
    : context;
  const { variables, paths, source } = await loadVariables(chosen, false);
  const { ready, skipped } = splitDeployable(
    target,
    pickVariables(variables, context.options.only)
  );
  if (ready.size === 0) throw new PocketError("There is nothing to send.");
  const place = env ? `${label} (${env})` : label;
  console.log(
    `From ${paths.join(", ")} in ${source}: ${[...ready.keys()].join(", ")}`
  );
  if (skipped.length > 0) {
    console.log(
      `Skipped, because they are empty or reserved: ${skipped.join(", ")}`
    );
  }
  await confirmAction(
    context,
    `Send ${ready.size} ${ready.size === 1 ? "variable" : "variables"} to ${place}, replacing any with the same name?`
  );
  const result = await deployVariables(target, ready, env, context.cwd);
  if (result.sent.length > 0) {
    console.log(`Sent to ${place}: ${result.sent.join(", ")}`);
  }
  for (const { name, reason } of result.failed) {
    console.error(`Could not send ${name}: ${reason}`);
  }
  if (target === "vercel" && result.sent.length > 0) {
    console.log("Vercel uses new values from the next deployment.");
  }
  return result.failed.length > 0 ? 1 : 0;
};
