import {
  existsSync,
  readFileSync,
  readdirSync,
  rmSync,
  rmdirSync,
  statSync
} from "node:fs";
import { join } from "node:path";
import { StorageError } from "./errors";
import { writeAtomic, writeOnce } from "./files";
import { RcloneStore, RCLONE_PREFIX } from "./rclone";
import type { Store, StoredFiles } from "../types";

export function isFolder(path: string): boolean {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}

class FolderStore implements Store {
  readonly location: string;
  readonly remote = false;

  constructor(location: string) {
    this.location = location;
  }

  async check(): Promise<void> {
    if (!isFolder(this.location)) {
      throw new StorageError(
        `Your pocket storage is not available at ${this.location}.`,
        'Check that your cloud drive app is running, or run "pocket setup" to pick another place.'
      );
    }
  }

  async refresh(): Promise<void> {
    await this.check();
  }

  useLastListing(): boolean {
    return isFolder(this.location);
  }

  async list(folder: string): Promise<string[]> {
    const path = join(this.location, folder);
    return existsSync(path) ? readdirSync(path) : [];
  }

  async read(path: string): Promise<Buffer | undefined> {
    const target = join(this.location, path);
    return existsSync(target) ? readFileSync(target) : undefined;
  }

  async prefetch(): Promise<void> {
    return;
  }

  async write(path: string, content: Uint8Array): Promise<void> {
    writeAtomic(join(this.location, path), content);
  }

  async create(files: StoredFiles): Promise<void> {
    for (const [path, content] of files) {
      writeOnce(join(this.location, path), content);
    }
  }

  async holds(files: StoredFiles): Promise<boolean> {
    for (const [path, content] of files) {
      if (!(await this.read(path))?.equals(content)) return false;
    }
    return true;
  }

  async remove(paths: string[]): Promise<void> {
    for (const path of paths) {
      rmSync(join(this.location, path), { force: true });
    }
  }

  async removeFolder(folder: string): Promise<void> {
    const path = join(this.location, folder);
    if (existsSync(path) && readdirSync(path).length === 0) rmdirSync(path);
  }

  clearCache(): void {
    return;
  }
}

export function openStore(
  location: string,
  home: string,
  quick = false
): Store {
  return location.startsWith(RCLONE_PREFIX)
    ? new RcloneStore(location, home, quick)
    : new FolderStore(location);
}
