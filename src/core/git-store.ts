import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { PocketError, StorageError } from "./errors";
import { FolderStore } from "./folder-store";
import { withLock } from "./lock";
import { runProcess } from "./process";
import type { ProcessResult } from "./process";
import type { Store, StoredFiles } from "../types";

export const GIT_PREFIX = "git:";
const BRANCH = "refs/heads/main";
const LATEST = "refs/pocket/latest";
const PUSH_ATTEMPTS = 6;
const SETTINGS = [
  "user.name=Pocket",
  "user.email=pocket@localhost",
  "commit.gpgSign=false",
  "core.autocrlf=false",
  "core.hooksPath=/dev/null",
  "core.attributesFile=/dev/null",
  "credential.https://github.com.helper=!gh auth git-credential"
].flatMap((setting) => ["-c", setting]);
const PROJECT_VARIABLES =
  /^GIT_(DIR|WORK_TREE|INDEX_FILE|OBJECT_DIRECTORY|ALTERNATE_OBJECT_DIRECTORIES|COMMON_DIR|NAMESPACE|PREFIX|CONFIG|CONFIG_PARAMETERS|CONFIG_COUNT|GRAFT_FILE|SHALLOW_FILE|QUARANTINE_PATH|AUTHOR_\w+|COMMITTER_\w+)$/;

function gitEnvironment(): NodeJS.ProcessEnv {
  const inherited = Object.keys(process.env).filter((name) =>
    PROJECT_VARIABLES.test(name)
  );
  return {
    ...Object.fromEntries(inherited.map((name) => [name, undefined])),
    GIT_TERMINAL_PROMPT: "0",
    GIT_ALLOW_PROTOCOL: "https:ssh:file"
  };
}

export function isGit(location: string): boolean {
  return location.startsWith(GIT_PREFIX);
}

function lastLine(text: string): string {
  return text.trim().split("\n").at(-1) ?? "";
}

export class GitStore implements Store {
  readonly location: string;
  readonly remote = true;
  private readonly url: string;
  private readonly folder: string;
  private readonly files: FolderStore;
  private commit = "";
  private isFresh = false;

  constructor(location: string, home: string) {
    this.location = location;
    this.url = location.slice(GIT_PREFIX.length);
    const name = createHash("sha256").update(location).digest("hex");
    this.folder = join(home, "repositories", name.slice(0, 16));
    this.files = new FolderStore(this.folder);
  }

  private run(args: string[]): Promise<ProcessResult> {
    const place = [
      `--git-dir=${join(this.folder, ".git")}`,
      `--work-tree=${this.folder}`
    ];
    return runProcess("git", [...place, ...SETTINGS, ...args], {
      cwd: this.folder,
      env: gitEnvironment()
    });
  }

  private async git(...args: string[]): Promise<string> {
    const result = await this.run(args);
    if (result.code !== 0) {
      throw new StorageError(
        `Your repository could not be used: ${this.url}`,
        lastLine(result.stderr)
      );
    }
    return result.stdout.toString().trim();
  }

  private async fetchLatest(): Promise<void> {
    if (!existsSync(join(this.folder, ".git"))) {
      mkdirSync(this.folder, { recursive: true });
      await this.git("init", "--quiet");
    }
    const listed = await this.git("ls-remote", "--", this.url, BRANCH);
    let latest = listed.split(/\s/)[0] ?? "";
    if (!latest) {
      this.clearFiles();
    } else {
      const known = await this.run(["cat-file", "-e", `${latest}^{commit}`]);
      if (known.code !== 0) {
        await this.git(
          ...["fetch", "--quiet", "--depth=1", "--no-tags"],
          ...["--", this.url, `+${BRANCH}:${LATEST}`]
        );
        latest = await this.git("rev-parse", LATEST);
      }
      await this.git("read-tree", "--reset", "-u", latest);
      await this.git("clean", "--quiet", "-fdx");
    }
    this.commit = latest;
    this.isFresh = true;
  }

  private clearFiles(): void {
    for (const name of readdirSync(this.folder)) {
      if (name !== ".git") {
        rmSync(join(this.folder, name), { recursive: true, force: true });
      }
    }
  }

  private async assertOwnRepository(): Promise<void> {
    const names = await this.list("");
    if (names.length > 0 && !names.includes("vault.json")) {
      throw new PocketError(
        `This repository already holds other files: ${this.url}`,
        "Use an empty repository, so pocket cannot touch your work."
      );
    }
  }

  private withLock<T>(work: () => Promise<T>): Promise<T> {
    return withLock(`${this.folder}.lock`, work);
  }

  private change(apply: () => Promise<void>): Promise<void> {
    return this.withLock(() => this.changeLocked(apply));
  }

  private async changeLocked(apply: () => Promise<void>): Promise<void> {
    for (let attempt = 1; ; attempt++) {
      if (!this.isFresh || attempt > 1) await this.fetchLatest();
      await this.assertOwnRepository();
      this.isFresh = false;
      await apply();
      await this.git("add", "--all", "--force");
      const tree = await this.git("write-tree");
      const commit = await this.git("commit-tree", tree, "-m", "Update");
      const pushed = await this.run([
        ...["push", "--quiet", `--force-with-lease=${BRANCH}:${this.commit}`],
        ...["--", this.url, `${commit}:${BRANCH}`]
      ]);
      if (pushed.code === 0) {
        await this.git("update-ref", LATEST, commit);
        this.commit = commit;
        this.isFresh = true;
        return;
      }
      const outdated =
        /stale info|rejected|cannot lock ref|failed to update ref/;
      if (!outdated.test(pushed.stderr) || attempt === PUSH_ATTEMPTS) {
        throw new StorageError(
          `Pocket could not save to ${this.url}`,
          lastLine(pushed.stderr)
        );
      }
    }
  }

  async check(): Promise<void> {
    if (!this.isFresh) await this.refresh();
  }

  async refresh(): Promise<void> {
    await this.withLock(() => this.fetchLatest());
  }

  useLastListing(): boolean {
    return existsSync(join(this.folder, "vault.json"));
  }

  async list(folder: string): Promise<string[]> {
    const names = await this.files.list(folder);
    return names.filter((name) => name !== ".git");
  }

  read(path: string): Promise<Buffer | undefined> {
    return this.files.read(path);
  }

  write(path: string, content: Uint8Array): Promise<void> {
    return this.change(() => this.files.write(path, content));
  }

  async create(files: StoredFiles): Promise<void> {
    if (files.size > 0) await this.change(() => this.files.create(files));
  }

  async holds(files: StoredFiles): Promise<boolean> {
    await this.refresh();
    return this.files.holds(files);
  }

  async remove(paths: string[]): Promise<void> {
    if (paths.length > 0) await this.change(() => this.files.remove(paths));
  }

  async removeFolder(folder: string): Promise<void> {
    if (folder) await this.files.removeFolder(folder);
  }

  clearCache(): void {
    rmSync(this.folder, { recursive: true, force: true });
  }
}
