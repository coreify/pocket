import { existsSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { PocketError } from "./errors";
import { isFolder } from "./folder-store";
import { GIT_PREFIX, isGit } from "./git-store";
import type { StorageOption } from "../types";

const FOLDER = "Pocket";

function macCloudFolders(home: string): StorageOption[] {
  const parent = join(home, "Library", "CloudStorage");
  if (!existsSync(parent)) return [];
  return readdirSync(parent).flatMap((name) => {
    const [provider = "", ...account] = name.split("-");
    const suffix = account.length > 0 ? ` (${account.join("-")})` : "";
    if (provider === "GoogleDrive")
      return [
        { label: `Google Drive${suffix}`, path: join(parent, name, "My Drive") }
      ];
    if (provider === "Dropbox" || provider === "OneDrive")
      return [{ label: `${provider}${suffix}`, path: join(parent, name) }];
    return [];
  });
}

function windowsCloudFolders(home: string): StorageOption[] {
  const googleDrives = [..."DEFGHIJKLMNOPQRSTUVWXYZ"].map((letter) => ({
    label: "Google Drive",
    path: `${letter}:\\My Drive`
  }));
  const oneDrive = process.env.OneDrive
    ? [{ label: "OneDrive", path: process.env.OneDrive }]
    : [];
  return [
    { label: "iCloud Drive", path: join(home, "iCloudDrive") },
    ...googleDrives,
    ...oneDrive
  ];
}

export function detectStorage(
  home = homedir(),
  platform: NodeJS.Platform = process.platform
): StorageOption[] {
  const candidates = [{ label: "Dropbox", path: join(home, "Dropbox") }];
  if (platform === "darwin") {
    candidates.unshift(
      {
        label: "iCloud Drive",
        path: join(home, "Library", "Mobile Documents", "com~apple~CloudDocs")
      },
      ...macCloudFolders(home)
    );
  }
  if (platform === "win32") candidates.unshift(...windowsCloudFolders(home));
  return candidates.filter((option) => isFolder(option.path));
}

const GIT_ADDRESS = /^(https:\/\/|ssh:\/\/|file:\/\/|[\w.-]+@[\w.-]+:)\S+$/;

function resolveRepository(location: string): string {
  if (!GIT_ADDRESS.test(location.slice(GIT_PREFIX.length))) {
    throw new PocketError(
      "That is not a git address.",
      "Use git:<address>, for example git:git@gitlab.com:you/pocket-vault.git"
    );
  }
  return location;
}

export function resolveStorage(input: string): string {
  if (isGit(input.trim())) return resolveRepository(input.trim());
  const expanded = input.trim().replace(/^~(?=$|[\\/])/, homedir());
  const path = resolve(expanded);
  const storage = basename(path) === FOLDER ? path : join(path, FOLDER);
  if (!isFolder(dirname(storage)))
    throw new PocketError(`The folder ${dirname(storage)} does not exist.`);
  return storage;
}
