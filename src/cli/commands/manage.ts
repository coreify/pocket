import {
  deleteVault,
  disconnectVault,
  forgetProject,
  moveVault,
  renameProject,
  rotateKey
} from "../../core/maintenance";
import { findVaultConfig, requireConfig } from "../../core/config";
import { PocketError } from "../../core/errors";
import { findProject, nameProject } from "../../core/project";
import { formatRecoveryKey } from "../../core/recovery-key";
import { readNumber } from "../arguments";
import {
  confirmAction,
  openSession,
  openVault,
  requireArgument
} from "../context";
import { chooseLocation } from "../github";
import { presentRecoveryKey } from "../setup";
import type { Command } from "../context";

export const init: Command = async (context) => {
  const { root, name } = nameProject(context.cwd, context.args[0]);
  console.log(
    `Named this project "${name}" in ${root}. Use the same name on your other devices.`
  );
};

export const rename: Command = async (context) => {
  const old = requireArgument(
    context,
    "Say what the project was called before.",
    "pocket rename github.com/you/old-name"
  );
  const session = await openSession(context);
  const versions = await renameProject(session, old);
  console.log(
    `Moved ${versions} versions from ${old} to ${session.project.id}.`
  );
};

export const forget: Command = async (context) => {
  const id = context.args[0] ?? findProject(context.cwd).id;
  const keep =
    context.options.keep === undefined
      ? 0
      : Math.floor(readNumber(context.options.keep, "--keep", 1));
  const vault = await openVault(context, id);
  await confirmAction(
    context,
    keep > 0
      ? `Permanently delete all but the newest ${keep} versions of ${id} from every device?`
      : `Permanently delete every saved version of ${id} from every device?`
  );
  const removed = await forgetProject(context.home, vault, id, keep);
  console.log(
    `Deleted ${removed} saved ${removed === 1 ? "version" : "versions"} of ${id}. Files on your disk were not touched.`
  );
};

export const vaults: Command = async ({ home }) => {
  const config = requireConfig(home);
  for (const [name, vault] of Object.entries(config.vaults)) {
    const mark = name === config.defaultVault ? " (default)" : "";
    console.log(`${name}${mark}  ${vault.storage}`);
  }
};

export const disconnect: Command = async (context) => {
  const config = requireConfig(context.home);
  const name = context.args[0] ?? context.options.vault ?? config.defaultVault;
  const vault = findVaultConfig(config, name);
  if (context.options.delete) {
    const opened = await openVault({
      ...context,
      options: { ...context.options, vault: name }
    });
    await confirmAction(
      context,
      `Delete the vault "${name}" with every saved project from ${vault.storage}, for every device?`
    );
    const projects = await deleteVault(opened);
    console.log(
      `Deleted ${projects} saved ${projects === 1 ? "project" : "projects"} from ${vault.storage}.`
    );
  } else {
    await confirmAction(
      context,
      `Remove the vault "${name}" and its key from this device? You need the recovery key to connect again.`
    );
  }
  await disconnectVault(context.home, name, vault);
  console.log(
    `This device no longer uses "${name}". Your env files were not touched.`
  );
};

export const move: Command = async (context) => {
  const place = requireArgument(
    context,
    "Say where to move your vault.",
    "pocket move ~/Dropbox"
  );
  const vault = await openVault(context);
  const location = await chooseLocation(context, place, vault.name);
  await confirmAction(
    context,
    `Copy your vault to ${location} and use it there?`
  );
  const versions = await moveVault(context.home, vault, location);
  console.log(`Copied ${versions} saved versions to ${location}.`);
  console.log(
    `Run "pocket setup" on your other devices to use the new place. The old copy is still in ${vault.config.storage}.`
  );
};

export const rotate: Command = async (context) => {
  const vault = await openVault(context);
  await confirmAction(
    context,
    `Replace the recovery key of "${vault.name}"? Every other device must then run setup with the new key.`
  );
  const result = await rotateKey(context.home, vault);
  console.log(
    `Encrypted ${result.projects} ${result.projects === 1 ? "project" : "projects"} again with a new key.`
  );
  if (result.skipped > 0) {
    console.warn(
      `Warning: ${result.skipped} saved projects could not be read and were left alone.`
    );
  }
  await presentRecoveryKey(result.master, context.interactive);
  console.log(
    "If someone else had the old key, change the secrets they could see too."
  );
};

export const recoveryKey: Command = async (context) => {
  if (!context.interactive) {
    throw new PocketError("The recovery key is only shown in a terminal.");
  }
  const { master } = await openVault(context);
  await confirmAction(
    context,
    "Show your recovery key on screen? Anyone who has it can read every saved env file."
  );
  console.log(formatRecoveryKey(master));
};
