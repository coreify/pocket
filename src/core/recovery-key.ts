import { createHash, randomBytes } from "node:crypto";
import { PocketError } from "./errors";

const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const MASTER_BYTES = 20;
const BODY_LENGTH = 32;
const CHECKSUM_LENGTH = 4;

export function generateMaster(): Uint8Array {
  return new Uint8Array(randomBytes(MASTER_BYTES));
}

function toBase32(bytes: Uint8Array): string {
  let value = 0n;
  for (const byte of bytes) value = (value << 8n) | BigInt(byte);
  let output = "";
  for (let index = 0; index < BODY_LENGTH; index++) {
    output = ALPHABET[Number(value & 31n)] + output;
    value >>= 5n;
  }
  return output;
}

function fromBase32(body: string): Uint8Array {
  let value = 0n;
  for (const character of body)
    value = (value << 5n) | BigInt(ALPHABET.indexOf(character));
  const bytes = new Uint8Array(MASTER_BYTES);
  for (let index = MASTER_BYTES - 1; index >= 0; index--) {
    bytes[index] = Number(value & 255n);
    value >>= 8n;
  }
  return bytes;
}

function checksum(master: Uint8Array): string {
  const digest = createHash("sha256")
    .update("pocket-recovery-key")
    .update(master)
    .digest();
  return Array.from(
    digest.subarray(0, CHECKSUM_LENGTH),
    (byte) => ALPHABET[byte & 31]
  ).join("");
}

export function formatRecoveryKey(master: Uint8Array): string {
  const characters = toBase32(master) + checksum(master);
  return `POCKET-${characters.match(/.{4}/g)!.join("-")}`;
}

export function parseRecoveryKey(input: string): Uint8Array {
  const characters = input
    .trim()
    .toUpperCase()
    .replace(/^POCKET/, "")
    .replace(/[\s-]/g, "")
    .replace(/O/g, "0")
    .replace(/[IL]/g, "1");
  const valid =
    characters.length === BODY_LENGTH + CHECKSUM_LENGTH &&
    [...characters].every((character) => ALPHABET.includes(character));
  if (!valid)
    throw new PocketError(
      "That is not a complete recovery key.",
      "It starts with POCKET- and has 9 groups of 4 characters."
    );
  const master = fromBase32(characters.slice(0, BODY_LENGTH));
  if (checksum(master) !== characters.slice(BODY_LENGTH)) {
    throw new PocketError(
      "That recovery key has a typo in it.",
      "Copy it again from where you saved it."
    );
  }
  return master;
}
