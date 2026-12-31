import { existsSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { PocketError } from "./errors";
import { RCLONE_PREFIX } from "./rclone";
import { isFolder } from "./store";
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

function resolveRemote(input: string): string {
  const remote = input.slice(RCLONE_PREFIX.length);
  const match = /^([^-:\s][^:]*:)(.*)$/.exec(remote);
  if (!match) {
    throw new PocketError(
      "That is not an rclone remote.",
      "Use rclone:<remote>:<folder>, for example rclone:gdrive:Apps"
    );
  }
  const folder = match[2]!.replace(/\/+$/, "");
  const inside = folder === FOLDER || folder.endsWith(`/${FOLDER}`);
  const path = inside ? folder : folder ? `${folder}/${FOLDER}` : FOLDER;
  return `${RCLONE_PREFIX}${match[1]}${path}`;
}

export function resolveStorage(input: string): string {
  if (input.trim().startsWith(RCLONE_PREFIX))
    return resolveRemote(input.trim());
  const expanded = input.trim().replace(/^~(?=$|[\\/])/, homedir());
  const path = resolve(expanded);
  const storage = basename(path) === FOLDER ? path : join(path, FOLDER);
  if (!isFolder(dirname(storage)))
    throw new PocketError(`The folder ${dirname(storage)} does not exist.`);
  return storage;
}
