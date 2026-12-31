import { randomBytes } from "node:crypto";
import { stripVTControlCharacters } from "node:util";
import {
  armor,
  Decrypter,
  Encrypter,
  identityToRecipient
} from "age-encryption";
import { PocketError } from "./errors";
import { isEnvPath } from "./project";
import type { LocalFiles, SharedBundle } from "../types";

const LETTERS = "abcdefghjkmnpqrstvwxyz0123456789";
const PASSPHRASE_GROUPS = 4;
const UNPRINTABLE = /[\p{Cc}\u202a-\u202e\u2066-\u2069]/gu;

function printable(text: string): string {
  return stripVTControlCharacters(String(text)).replace(UNPRINTABLE, "");
}

export function createPassphrase(): string {
  const characters = Array.from(
    randomBytes(PASSPHRASE_GROUPS * 4),
    (byte) => LETTERS[byte & 31]
  ).join("");
  return characters.match(/.{4}/g)!.join("-");
}

export function assertRecipient(recipient: string): void {
  if (!/^age1[0-9a-z]{58}$/.test(recipient)) {
    throw new PocketError(
      "That is not a pocket sharing id.",
      'Ask your friend to run "pocket id" and send you the result.'
    );
  }
}

export function getShareId(identity: string): Promise<string> {
  return identityToRecipient(identity);
}

export function createBundle(
  project: string,
  from: string,
  note: string,
  files: LocalFiles
): SharedBundle {
  return {
    format: 1,
    project,
    from,
    note,
    createdAt: new Date().toISOString(),
    files: [...files].map(([path, content]) => ({
      path,
      content: content.toString("base64")
    }))
  };
}

export async function sealBundle(
  bundle: SharedBundle,
  access: { recipient: string } | { passphrase: string }
): Promise<string> {
  const encrypter = new Encrypter();
  if ("recipient" in access) encrypter.addRecipient(access.recipient);
  else encrypter.setPassphrase(access.passphrase);
  return armor.encode(await encrypter.encrypt(JSON.stringify(bundle)));
}

export function needsPassphrase(sealed: string): boolean {
  try {
    const header = Buffer.from(armor.decode(sealed)).toString("latin1");
    return header.startsWith("age-encryption.org/v1\n-> scrypt ");
  } catch {
    throw new PocketError("That is not a file shared with pocket.");
  }
}

export async function openBundle(
  sealed: string,
  access: { identity: string } | { passphrase: string }
): Promise<SharedBundle> {
  const decrypter = new Decrypter();
  if ("identity" in access) decrypter.addIdentity(access.identity);
  else decrypter.addPassphrase(access.passphrase.trim().toLowerCase());
  let text: string;
  try {
    text = await decrypter.decrypt(armor.decode(sealed), "text");
  } catch {
    throw new PocketError(
      "This shared file could not be opened.",
      "identity" in access
        ? "It was made for another device. Ask for a new one with your pocket id."
        : "Check the passphrase and try again."
    );
  }
  const bundle = JSON.parse(text) as SharedBundle;
  const valid =
    bundle.format === 1 &&
    Array.isArray(bundle.files) &&
    bundle.files.every(
      ({ path }) => isEnvPath(path) && path === printable(path)
    );
  if (!valid) {
    throw new PocketError(
      "This shared file has contents pocket does not accept."
    );
  }
  return {
    ...bundle,
    project: printable(bundle.project),
    from: printable(bundle.from),
    note: printable(bundle.note)
  };
}
