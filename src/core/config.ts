import { randomBytes } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync
} from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { PocketError } from "./errors";
import { readJson, writeAtomic, writeJson } from "./files";
import type { CheckoutState, Config, VaultConfig } from "../types";

export const DEFAULT_VAULT = "personal";
const VAULT_NAME = /^[a-z0-9][a-z0-9-]{0,31}$/;

export function pocketHome(): string {
  return process.env.POCKET_HOME ?? join(homedir(), ".pocket");
}

export function assertVaultName(name: string): void {
  if (!VAULT_NAME.test(name) || name === "constructor") {
    throw new PocketError(
      `"${name}" is not a valid vault name.`,
      "Use lowercase letters, digits and dashes, like work."
    );
  }
}

export function readConfig(home: string): Config | undefined {
  return readJson<Config>(join(home, "config.json"));
}

export function requireConfig(home: string): Config {
  const config = readConfig(home);
  if (!config) {
    throw new PocketError(
      "pocket is not set up on this device yet.",
      'Run "pocket setup" first.'
    );
  }
  return config;
}

export function findVaultConfig(config: Config, name: string): VaultConfig {
  const vault = Object.hasOwn(config.vaults, name)
    ? config.vaults[name]
    : undefined;
  if (!vault) {
    throw new PocketError(
      `There is no vault named "${name}" on this device.`,
      `Run "pocket setup --vault ${name}" to add it.`
    );
  }
  return vault;
}

export function saveVaultConfig(
  home: string,
  name: string,
  vault: VaultConfig
): void {
  const config = readConfig(home);
  writeJson(join(home, "config.json"), {
    defaultVault: config?.defaultVault ?? name,
    vaults: { ...config?.vaults, [name]: vault },
    projects: config?.projects ?? {}
  });
}

export function removeVaultConfig(home: string, name: string): void {
  const config = requireConfig(home);
  const { vaultId } = findVaultConfig(config, name);
  delete config.vaults[name];
  const [next] = Object.keys(config.vaults);
  rmSync(join(home, "state", vaultId), { recursive: true, force: true });
  if (!next) {
    rmSync(join(home, "config.json"), { force: true });
    return;
  }
  if (config.defaultVault === name) config.defaultVault = next;
  config.projects = Object.fromEntries(
    Object.entries(config.projects).filter(([, vault]) => vault !== name)
  );
  writeJson(join(home, "config.json"), config);
}

export function rememberProjectVault(
  home: string,
  projectId: string,
  vault: string
): void {
  const config = requireConfig(home);
  if (config.projects[projectId] === vault) return;
  config.projects[projectId] = vault;
  writeJson(join(home, "config.json"), config);
}

export function deviceHashKey(home: string): Uint8Array {
  const path = join(home, "device.key");
  if (!existsSync(path)) writeAtomic(path, randomBytes(32));
  return readFileSync(path);
}

function slotFolder(home: string, vaultId: string, slot: string): string {
  return join(home, "state", vaultId, slot);
}

export function readCheckout(
  home: string,
  vaultId: string,
  slot: string,
  checkout: string
): CheckoutState | undefined {
  return readJson<CheckoutState>(
    join(slotFolder(home, vaultId, slot), `${checkout}.json`)
  );
}

export function saveCheckout(
  home: string,
  vaultId: string,
  slot: string,
  checkout: string,
  state: CheckoutState
): void {
  writeJson(join(slotFolder(home, vaultId, slot), `${checkout}.json`), state);
}

export function clearCheckout(
  home: string,
  vaultId: string,
  slot: string,
  checkout: string
): void {
  rmSync(join(slotFolder(home, vaultId, slot), `${checkout}.json`), {
    force: true
  });
}

export function readNewestSeen(
  home: string,
  vaultId: string,
  slot: string
): number {
  return (
    readJson<{ version: number }>(
      join(slotFolder(home, vaultId, slot), "newest.json")
    )?.version ?? 0
  );
}

export function saveNewestSeen(
  home: string,
  vaultId: string,
  slot: string,
  version: number
): void {
  if (version > readNewestSeen(home, vaultId, slot)) {
    writeJson(join(slotFolder(home, vaultId, slot), "newest.json"), {
      version
    });
  }
}

export function moveSlotState(
  home: string,
  from: { vaultId: string; slot: string },
  to: { vaultId: string; slot: string }
): void {
  const source = slotFolder(home, from.vaultId, from.slot);
  const target = slotFolder(home, to.vaultId, to.slot);
  if (!existsSync(source)) return;
  rmSync(target, { recursive: true, force: true });
  mkdirSync(dirname(target), { recursive: true });
  renameSync(source, target);
}

export function clearSlotState(
  home: string,
  vaultId: string,
  slot: string
): void {
  rmSync(slotFolder(home, vaultId, slot), { recursive: true, force: true });
}
