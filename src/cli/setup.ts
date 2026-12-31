import { hostname } from "node:os";
import * as prompts from "@clack/prompts";
import {
  assertVaultName,
  DEFAULT_VAULT,
  readConfig,
  saveVaultConfig
} from "../core/config";
import { PocketError } from "../core/errors";
import { saveMaster } from "../core/key-store";
import {
  formatRecoveryKey,
  generateMaster,
  parseRecoveryKey
} from "../core/recovery-key";
import { detectStorage, resolveStorage } from "../core/storage";
import {
  assertUsableRemote,
  describeRemotes,
  describeSharedClient,
  RCLONE_PREFIX,
  remoteName
} from "../core/rclone";
import { openStore } from "../core/store";
import { findVault, newVault, storeVault, unlocks } from "../core/vault";
import { answered } from "./context";
import type { Command, Context } from "./context";
import type { KeyLocation, VaultFile } from "../types";

function validateWith(check: () => unknown): string | undefined {
  try {
    check();
    return undefined;
  } catch (error) {
    return (error as Error).message;
  }
}

async function chooseStorage(): Promise<string> {
  const folders = detectStorage();
  const remotes = await describeRemotes();
  const choice = answered(
    await prompts.select({
      message: "Where should your encrypted env files live?",
      options: [
        ...folders.map((option) => ({
          value: option.path,
          label: option.label,
          hint: option.path
        })),
        ...[...remotes]
          .filter(([, details]) => !details.readOnly && !details.signedOut)
          .map(([name]) => ({
            value: `${RCLONE_PREFIX}${name}:`,
            label: `rclone remote ${name}`,
            hint: "no desktop app needed"
          })),
        {
          value: "",
          label: "Another folder",
          hint: "any folder that syncs between your devices"
        }
      ]
    })
  );
  if (choice) return resolveStorage(choice);
  const typed = answered(
    await prompts.text({
      message: "Folder path",
      validate: (value) =>
        value
          ? validateWith(() => resolveStorage(value))
          : "Type a folder path."
    })
  );
  return resolveStorage(typed);
}

async function chooseVaultName(context: Context): Promise<string> {
  const { home, options, interactive } = context;
  if (options.vault) return options.vault;
  const current = readConfig(home);
  if (!current) return DEFAULT_VAULT;
  if (!interactive || options.storage) return current.defaultVault;
  const names = Object.keys(current.vaults);
  const choice = answered(
    await prompts.select({
      message: "This device is already set up. What do you want to do?",
      options: [
        {
          value: "add",
          label: "Add another vault",
          hint: "for example one you share with a team"
        },
        ...names.map((name) => ({
          value: `again:${name}`,
          label: `Set up "${name}" again`,
          hint: current.vaults[name]!.storage
        }))
      ]
    })
  );
  if (choice !== "add") return choice.slice("again:".length);
  return answered(
    await prompts.text({
      message: "Name for the new vault",
      placeholder: "work",
      validate: (value) =>
        names.includes(value ?? "")
          ? "This device already has a vault with that name."
          : validateWith(() => assertVaultName(value ?? ""))
    })
  );
}

async function askRecoveryKey(vault: VaultFile): Promise<Uint8Array> {
  const check = (value: string) => {
    if (!unlocks(vault, parseRecoveryKey(value))) {
      throw new PocketError("That recovery key is for a different vault.");
    }
  };
  const typed = answered(
    await prompts.password({
      message: "Found a pocket vault. Enter its recovery key",
      validate: (value) => validateWith(() => check(value ?? ""))
    })
  );
  return parseRecoveryKey(typed);
}

export async function presentRecoveryKey(
  master: Uint8Array,
  interactive: boolean
): Promise<void> {
  const key = formatRecoveryKey(master);
  if (!interactive) {
    console.log(`Recovery key: ${key}`);
    return;
  }
  prompts.log.step("Your recovery key");
  console.log(`\n${key}\n`);
  prompts.log.warn(
    "Save this in your password manager now. You need it on every new device, and nobody can recover your env files without it."
  );
  const ending = key.slice(-4);
  answered(
    await prompts.text({
      message: "Type the last 4 characters to confirm you saved it",
      validate: (value) =>
        value?.trim().toUpperCase() === ending
          ? undefined
          : "That does not match the end of the key."
    })
  );
}

function describeLocation(location: KeyLocation, home: string): void {
  if (location === "keychain") {
    prompts.log.success("Key stored in your system keychain.");
  } else {
    prompts.log.warn(
      `No system keychain was used, so the key is in a private file under ${home}.`
    );
  }
}

async function confirmFirstDevice(context: Context, storage: string) {
  if (context.options.new) return;
  if (!context.interactive) {
    throw new PocketError(
      `No vault was found in ${storage}.`,
      "Use --new on your first device. On other devices, wait for the folder to sync."
    );
  }
  const first = answered(
    await prompts.select({
      message: "No pocket vault was found there. Is this your first device?",
      options: [
        { value: true, label: "Yes, create a new vault" },
        { value: false, label: "No, I already use pocket on another device" }
      ]
    })
  );
  if (!first) {
    throw new PocketError(
      "Your vault has not reached this device yet.",
      'Wait for your cloud drive to finish syncing the Pocket folder, then run "pocket setup" again.'
    );
  }
}

export const setup: Command = async (context) => {
  const { home, options, interactive } = context;
  if (options.vault) assertVaultName(options.vault);
  prompts.intro("pocket setup");
  const name = await chooseVaultName(context);
  if (!options.storage && !interactive) {
    throw new PocketError(
      "Choose a place with --storage <folder> when running without a terminal."
    );
  }
  const storage = options.storage
    ? resolveStorage(options.storage)
    : await chooseStorage();
  const store = openStore(storage, home);
  if (store.remote) {
    const name = remoteName(storage);
    const details = (await describeRemotes()).get(name);
    assertUsableRemote(name, details);
    if (details?.sharedClient) prompts.log.warn(describeSharedClient(name));
  }
  const existing = await findVault(store);
  const device = hostname().replace(/\.local$/, "") || "unknown device";

  if (existing) {
    if (options.new) {
      throw new PocketError(
        `There is already a vault in ${storage}.`,
        "Run setup without --new to join it."
      );
    }
    const provided = process.env.POCKET_RECOVERY_KEY;
    if (!provided && !interactive) {
      throw new PocketError(
        "This vault needs its recovery key.",
        'Run "pocket setup" in a terminal, or set POCKET_RECOVERY_KEY.'
      );
    }
    const master = provided
      ? parseRecoveryKey(provided)
      : await askRecoveryKey(existing);
    if (!unlocks(existing, master)) {
      throw new PocketError("That recovery key is for a different vault.");
    }
    describeLocation(await saveMaster(home, existing.id, master), home);
    saveVaultConfig(home, name, { vaultId: existing.id, storage, device });
    prompts.outro(
      'This device is connected. Open a project and run "pocket pull".'
    );
    return;
  }

  await confirmFirstDevice(context, storage);
  const master = generateMaster();
  const vault = newVault(master);
  const location = await saveMaster(home, vault.id, master);
  await storeVault(store, vault);
  if ((await findVault(store))?.id !== vault.id) {
    throw new PocketError(
      `The new vault could not be read back from ${storage}.`,
      "Check that this place can be written to, then try again."
    );
  }
  saveVaultConfig(home, name, { vaultId: vault.id, storage, device });
  prompts.log.success(`Vault created in ${storage}`);
  describeLocation(location, home);
  await presentRecoveryKey(master, interactive);
  prompts.outro('Ready. Open a project and run "pocket push".');
};
