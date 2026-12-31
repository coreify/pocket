import { FolderStore } from "./folder-store";
import { GitStore, isGit } from "./git-store";
import type { Store } from "../types";

export function openStore(location: string, home: string): Store {
  return isGit(location)
    ? new GitStore(location, home)
    : new FolderStore(location);
}
