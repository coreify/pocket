export interface VaultConfig {
  vaultId: string;
  storage: string;
  device: string;
}

export interface Config {
  defaultVault: string;
  vaults: Record<string, VaultConfig>;
  projects: Record<string, string>;
}

export interface CheckoutState {
  base: string;
  files: Record<string, string>;
}

export type StoredFiles = Map<string, Uint8Array>;

export interface Store {
  readonly location: string;
  readonly remote: boolean;
  check(): Promise<void>;
  refresh(folder?: string): Promise<void>;
  useLastListing(folder: string): boolean;
  list(folder: string): Promise<string[]>;
  read(path: string): Promise<Buffer | undefined>;
  prefetch(paths: string[]): Promise<void>;
  write(path: string, content: Uint8Array): Promise<void>;
  create(files: StoredFiles): Promise<void>;
  holds(files: StoredFiles): Promise<boolean>;
  remove(paths: string[]): Promise<void>;
  removeFolder(folder: string): Promise<void>;
  clearCache(): void;
}

export interface RemoteDetails {
  type: string;
  readOnly: boolean;
  signedOut: boolean;
  sharedClient: boolean;
}

export interface Project {
  id: string;
  root: string;
  checkout: string;
}

export type LocalFiles = Map<string, Buffer>;

export type Variables = Map<string, string>;

export interface FileChange {
  path: string;
  kind: "added" | "changed" | "missing";
  names: string[];
}

export interface ProjectKeys {
  identity: string;
  macKey: Uint8Array;
}

export interface OpenProject {
  slot: string;
  keys: ProjectKeys;
}

export interface VaultFile {
  format: number;
  id: string;
  check: string;
}

export interface SnapshotFile {
  path: string;
  content: string;
}

export interface Snapshot {
  project: string;
  version: number;
  parent: string | null;
  createdAt: string;
  device: string;
  note: string;
  files: SnapshotFile[];
}

export interface SnapshotRef {
  id: string;
  version: number;
}

export interface OpenVault {
  name: string;
  config: VaultConfig;
  store: Store;
  master: Uint8Array;
}

export interface Session {
  home: string;
  vault: OpenVault;
  project: Project;
  vaultProject: OpenProject;
}

export interface Latest {
  ref: SnapshotRef;
  snapshot: Snapshot;
  files: LocalFiles;
  rivals: number;
}

export interface Status {
  latest: Latest | undefined;
  changes: FileChange[];
  behind: boolean;
  committed: string[];
}

export interface PushOptions {
  force: boolean;
  prune: boolean;
  note: string;
}

export interface PushResult {
  version: number;
  changes: FileChange[];
  kept: string[];
  paths: string[];
  committed: string[];
}

export interface PullResult {
  version: number;
  written: string[];
  paths: string[];
  rivals: number;
}

export interface HistoryEntry {
  id: string;
  version: number;
  snapshot: Snapshot | undefined;
}

export interface VariableChange {
  path: string;
  name: string;
  kind: "added" | "changed" | "removed";
  version: number;
  createdAt: string;
  device: string;
}

export interface Leak {
  path: string;
  line: number;
  name: string;
}

export interface SharedBundle {
  format: number;
  project: string;
  from: string;
  createdAt: string;
  note: string;
  files: SnapshotFile[];
}

export interface DeployTarget {
  label: string;
  command: string;
  blockedPrefix: RegExp | undefined;
  needsEnvironment: boolean;
}

export type ExportFormat = "dotenv" | "json" | "shell" | "docker" | "yaml";

export type ConfirmOverwrite = (paths: string[]) => Promise<boolean>;

export interface StorageOption {
  label: string;
  path: string;
}

export type KeyLocation = "keychain" | "file";
