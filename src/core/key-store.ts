import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { encodeIdentity } from "./crypto";
import { PocketError } from "./errors";
import { writeAtomic } from "./files";
import { formatRecoveryKey, parseRecoveryKey } from "./recovery-key";
import type { KeyLocation } from "../types";

const SERVICE = "pocket";
const SHARE_IDENTITY = "share-identity";

function keyFile(home: string, account: string): string {
  return join(home, "keys", `${account}.key`);
}

function usesKeychain(): boolean {
  return process.env.POCKET_KEY_STORE !== "file";
}

async function keychainEntry(account: string) {
  const { Entry } = await import("@napi-rs/keyring");
  return new Entry(SERVICE, account);
}

async function saveSecret(
  home: string,
  account: string,
  value: string
): Promise<KeyLocation> {
  if (usesKeychain()) {
    try {
      const entry = await keychainEntry(account);
      entry.setPassword(value);
      if (entry.getPassword() === value) {
        rmSync(keyFile(home, account), { force: true });
        return "keychain";
      }
    } catch {
      writeAtomic(keyFile(home, account), value);
      return "file";
    }
  }
  writeAtomic(keyFile(home, account), value);
  return "file";
}

async function loadSecret(
  home: string,
  account: string
): Promise<string | undefined> {
  const path = keyFile(home, account);
  if (existsSync(path)) return readFileSync(path, "utf8");
  if (!usesKeychain()) return undefined;
  try {
    return (await keychainEntry(account)).getPassword() ?? undefined;
  } catch {
    return undefined;
  }
}

export function saveMaster(
  home: string,
  vaultId: string,
  master: Uint8Array
): Promise<KeyLocation> {
  return saveSecret(home, vaultId, formatRecoveryKey(master));
}

export async function loadMaster(
  home: string,
  vaultId: string
): Promise<Uint8Array> {
  const stored = await loadSecret(home, vaultId);
  if (!stored) {
    throw new PocketError(
      "This device could not read its pocket key.",
      'Unlock your keychain, or run "pocket setup" and enter your recovery key.'
    );
  }
  return parseRecoveryKey(stored);
}

export async function removeMaster(
  home: string,
  vaultId: string
): Promise<void> {
  rmSync(keyFile(home, vaultId), { force: true });
  if (!usesKeychain()) return;
  try {
    (await keychainEntry(vaultId)).deletePassword();
  } catch {
    return;
  }
}

export async function loadShareIdentity(home: string): Promise<string> {
  const stored = await loadSecret(home, SHARE_IDENTITY);
  if (stored) return stored;
  const identity = encodeIdentity(randomBytes(32));
  await saveSecret(home, SHARE_IDENTITY, identity);
  return identity;
}
