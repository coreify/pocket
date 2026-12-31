import { createHmac, hkdfSync, timingSafeEqual } from "node:crypto";
import { bech32 } from "@scure/base";
import { Decrypter, Encrypter, identityToRecipient } from "age-encryption";
import { PocketError } from "./errors";
import type { ProjectKeys } from "../types";

const HEADER = "pocket/1";

function derive(master: Uint8Array, purpose: string): Uint8Array {
  return new Uint8Array(hkdfSync("sha256", master, "pocket/v1", purpose, 32));
}

export function encodeIdentity(secret: Uint8Array): string {
  return bech32.encodeFromBytes("AGE-SECRET-KEY-", secret).toUpperCase();
}

export function keyedHash(key: Uint8Array, value: string | Uint8Array): string {
  return createHmac("sha256", key).update(value).digest("hex");
}

export function vaultCheck(master: Uint8Array, vaultId: string): string {
  return keyedHash(derive(master, "vault-check"), vaultId);
}

export function sameHash(left: string, right: string): boolean {
  const first = Buffer.from(left);
  const second = Buffer.from(right);
  return first.length === second.length && timingSafeEqual(first, second);
}

export function projectSlot(master: Uint8Array, projectId: string): string {
  return keyedHash(derive(master, "project-names"), projectId).slice(0, 32);
}

export function projectKeys(master: Uint8Array, slot: string): ProjectKeys {
  const secret = derive(master, `project-identity:${slot}`);
  return {
    identity: encodeIdentity(secret),
    macKey: derive(master, `project-mac:${slot}`)
  };
}

function authenticate(
  keys: ProjectKeys,
  context: string,
  ciphertext: Uint8Array
): string {
  return createHmac("sha256", keys.macKey)
    .update(`${HEADER}\n${context}\n`)
    .update(ciphertext)
    .digest("hex");
}

export async function seal(
  keys: ProjectKeys,
  context: string,
  plaintext: Uint8Array
): Promise<Uint8Array> {
  const encrypter = new Encrypter();
  encrypter.addRecipient(await identityToRecipient(keys.identity));
  const ciphertext = await encrypter.encrypt(plaintext);
  return Buffer.concat([
    Buffer.from(`${HEADER} ${authenticate(keys, context, ciphertext)}\n`),
    ciphertext
  ]);
}

export async function open(
  keys: ProjectKeys,
  context: string,
  sealed: Uint8Array
): Promise<Uint8Array> {
  const buffer = Buffer.from(sealed);
  const headerEnd = buffer.indexOf("\n");
  const [version, tag] = buffer
    .subarray(0, Math.max(headerEnd, 0))
    .toString("utf8")
    .split(" ");
  if (version !== HEADER || !tag) {
    throw new PocketError(
      `Saved version ${context} is not readable.`,
      "It may still be downloading. Let your cloud drive finish syncing and try again."
    );
  }
  const ciphertext = new Uint8Array(buffer.subarray(headerEnd + 1));
  if (!sameHash(tag, authenticate(keys, context, ciphertext))) {
    throw new PocketError(
      `Saved version ${context} is damaged or was changed by someone without your key.`,
      'Run "pocket history" and restore an earlier version.'
    );
  }
  const decrypter = new Decrypter();
  decrypter.addIdentity(keys.identity);
  return decrypter.decrypt(ciphertext, "uint8array");
}
