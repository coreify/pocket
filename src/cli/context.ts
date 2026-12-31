import { text } from "node:stream/consumers";
import * as prompts from "@clack/prompts";
import { findVaultConfig, requireConfig } from "../core/config";
import { selectVariables } from "../core/environment";
import { PocketError, StorageError } from "../core/errors";
import { loadMaster } from "../core/key-store";
import {
  findNamedFolder,
  findProject,
  folderInProject,
  readLocalFiles
} from "../core/project";
import { openStore } from "../core/store";
import { readLatest, refreshProject, startSession } from "../core/sync";
import { assertCurrentVault, slotFolder } from "../core/vault";
import type { Arguments } from "./arguments";
import type { LocalFiles, OpenVault, Session, Variables } from "../types";

export class Cancelled extends Error {}

export interface Context extends Arguments {
  home: string;
  cwd: string;
  interactive: boolean;
}

export type Command = (context: Context) => Promise<number | void>;

export function answered<T>(answer: T): Exclude<T, symbol> {
  if (typeof answer === "symbol") throw new Cancelled();
  return answer as Exclude<T, symbol>;
}

async function unlockVault(
  context: Context,
  projectId: string | undefined,
  quick: boolean
): Promise<OpenVault> {
  const config = requireConfig(context.home);
  const remembered =
    projectId && Object.hasOwn(config.projects, projectId)
      ? config.projects[projectId]
      : undefined;
  const name = context.options.vault ?? remembered ?? config.defaultVault;
  const vault = findVaultConfig(config, name);
  return {
    name,
    config: vault,
    store: openStore(vault.storage, context.home, quick),
    master: await loadMaster(context.home, vault.vaultId)
  };
}

export async function openVault(
  context: Context,
  projectId?: string
): Promise<OpenVault> {
  const vault = await unlockVault(context, projectId, false);
  await assertCurrentVault(vault.store, vault.config.vaultId);
  return vault;
}

async function connectSession(session: Session): Promise<void> {
  const { store, config } = session.vault;
  await refreshProject(session);
  const saved = await store.list(slotFolder(session.vaultProject.slot));
  if (!store.remote || saved.length === 0) {
    await assertCurrentVault(store, config.vaultId);
  }
}

async function createSession(
  context: Context,
  quick: boolean
): Promise<Session> {
  requireConfig(context.home);
  const project = findProject(context.cwd);
  const vault = await unlockVault(context, project.id, quick);
  return startSession(context.home, vault, project);
}

export async function openSession(context: Context): Promise<Session> {
  const session = await createSession(context, false);
  await connectSession(session);
  return session;
}

async function openReadOnlySession(context: Context): Promise<Session> {
  const session = await createSession(context, true);
  const folder = slotFolder(session.vaultProject.slot);
  const { store } = session.vault;
  if (context.options.offline) {
    if (!store.useLastListing(folder)) {
      throw new PocketError(
        "This project has no offline copy on this device yet.",
        "Run the command once without --offline."
      );
    }
    return session;
  }
  try {
    await connectSession(session);
    await readLatest(session);
  } catch (error) {
    const usable =
      error instanceof StorageError &&
      store.remote &&
      store.useLastListing(folder);
    if (!usable) throw error;
    console.error(`Using the last copy on this device. ${error.message}`);
  }
  return session;
}

export async function confirmOverwrite(
  context: Context,
  paths: string[]
): Promise<boolean> {
  if (context.options.force) return true;
  const list = paths.join(", ");
  if (!context.interactive) {
    throw new PocketError(
      `These files have changes you have not pushed: ${list}`,
      "Push them first, or use --force to overwrite them."
    );
  }
  return answered(
    await prompts.confirm({
      message: `Overwrite changes you have not pushed in ${list}?`,
      initialValue: false
    })
  );
}

export async function confirmAction(
  context: Context,
  message: string
): Promise<void> {
  if (context.options.yes) return;
  if (!context.interactive) {
    throw new PocketError(
      `${message.replace(/\?$/, "")} needs your confirmation.`,
      "Run it in a terminal, or add --yes."
    );
  }
  const agreed = answered(
    await prompts.confirm({ message, initialValue: false })
  );
  if (!agreed) throw new Cancelled();
}

export async function readPrivately(
  context: Context,
  message: string
): Promise<string> {
  if (!context.interactive) {
    return (await text(process.stdin)).replace(/\r?\n$/, "");
  }
  return answered(await prompts.password({ message })) ?? "";
}

export function requireArgument(
  context: Context,
  message: string,
  example: string
): string {
  const [value] = context.args;
  if (!value) throw new PocketError(message, `For example: ${example}`);
  return value;
}

export interface LoadedVariables {
  projectId: string;
  variables: Variables;
  paths: string[];
  source: string;
}

async function loadFiles(
  context: Context
): Promise<{ id: string; root: string; files: LocalFiles; source: string }> {
  if (context.options.local) {
    const { id, root } = findNamedFolder(context.cwd);
    return {
      id,
      root,
      files: readLocalFiles(root).files,
      source: "this folder"
    };
  }
  const session = await openReadOnlySession(context);
  const latest = await readLatest(session, context.options.offline);
  if (!latest) {
    throw new PocketError(
      `Nothing is saved yet for ${session.project.id}.`,
      'Run "pocket push" first, or add --local to use the files in this folder.'
    );
  }
  return {
    ...session.project,
    files: latest.files,
    source: `version ${latest.ref.version}`
  };
}

export async function loadVariables(
  context: Context,
  includeLocal: boolean
): Promise<LoadedVariables> {
  const { id, root, files, source } = await loadFiles(context);
  const selected = selectVariables(files, {
    folder: folderInProject(root, context.cwd),
    environment: context.options.env,
    file: context.options.file,
    includeLocal
  });
  return { projectId: id, source, ...selected };
}
