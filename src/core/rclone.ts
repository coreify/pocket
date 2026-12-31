import { createHash } from "node:crypto";
import { existsSync, readFileSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { PocketError, StorageError } from "./errors";
import { readJson, writeAtomic, writeJson } from "./files";
import { runProcess } from "./process";
import type { RemoteDetails, Store, StoredFiles } from "../types";

export const RCLONE_PREFIX = "rclone:";
export const CLIENT_ID_HELP =
  "https://rclone.org/drive/#making-your-own-client-id";

const MISSING_CODES = new Set([3, 4]);
const BUSY =
  /rate.?limit|too many requests|\b429\b|quota.{0,20}exceeded|slow.?down|\b503\b/i;
const RETRY_SECONDS = [2, 5, 15, 30];
const COMMON_FLAGS = [
  "--ask-password=false",
  "--retries=1",
  "--low-level-retries=5",
  "--tpslimit=8",
  "--transfers=4",
  "--checkers=4"
];

interface ListedFile {
  Path: string;
  Size: number;
}

type Listing = Record<string, number>;

export function isBusyMessage(message: string): boolean {
  return BUSY.test(message);
}

function lastLine(text: string): string {
  return (
    text
      .trim()
      .split("\n")
      .at(-1)
      ?.replace(/^\d{4}\/\d\d\/\d\d \d\d:\d\d:\d\d \w+\s*: /, "") ?? ""
  );
}

export class RcloneStore implements Store {
  readonly location: string;
  readonly remote = true;
  private readonly target: string;
  private readonly cache: string;
  private readonly quick: boolean;
  private listing: Listing | undefined;
  private scope: string | undefined;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(location: string, home: string, quick: boolean) {
    this.location = location;
    this.quick = quick;
    this.target = location.slice(RCLONE_PREFIX.length);
    const name = createHash("sha256").update(location).digest("hex");
    this.cache = join(home, "cache", name.slice(0, 16));
  }

  private rclone(
    args: string[],
    input?: Uint8Array | string
  ): Promise<Buffer | undefined> {
    const next = this.queue.then(() => this.runPatiently(args, input));
    this.queue = next.catch(() => undefined);
    return next;
  }

  private async runPatiently(
    args: string[],
    input: Uint8Array | string | undefined
  ): Promise<Buffer | undefined> {
    const [command, ...rest] = args;
    const full = [command!, ...COMMON_FLAGS, ...rest];
    for (let attempt = 0; ; attempt++) {
      const result = await runProcess(
        "rclone",
        full,
        input === undefined ? {} : { input }
      );
      if (result.code === 0) return result.stdout;
      if (MISSING_CODES.has(result.code)) return undefined;
      const busy = isBusyMessage(result.stderr);
      const giveUp = this.quick && existsSync(join(this.cache, "listings"));
      const seconds = giveUp ? undefined : RETRY_SECONDS[attempt];
      if (!busy) {
        throw new StorageError(
          `rclone could not reach ${this.target}.`,
          lastLine(result.stderr)
        );
      }
      if (seconds === undefined) {
        throw new StorageError(
          `${this.target} is limiting requests and did not recover.`,
          'Wait a few minutes. If this keeps happening, run "pocket doctor".'
        );
      }
      process.stderr.write(
        `Your storage is limiting requests. Trying again in ${seconds} seconds.\n`
      );
      await wait(seconds * 1000);
    }
  }

  private listingPath(folder: string | undefined): string {
    const name = folder ? folder.replaceAll("/", "-") : "all";
    return join(this.cache, "listings", `${name}.json`);
  }

  private saveListing(): void {
    writeJson(this.listingPath(this.scope), this.listing);
  }

  async check(): Promise<void> {
    return;
  }

  async refresh(folder?: string): Promise<void> {
    const filters = folder ? [`--include=/${folder}/**`] : [];
    const output = await this.rclone([
      "lsjson",
      "--recursive",
      "--files-only",
      "--no-modtime",
      "--no-mimetype",
      ...filters,
      "--",
      this.target
    ]);
    const files = output ? (JSON.parse(output.toString()) as ListedFile[]) : [];
    this.scope = folder;
    this.listing = Object.fromEntries(
      files.map((file) => [file.Path, file.Size])
    );
    this.saveListing();
  }

  useLastListing(folder: string): boolean {
    const saved = readJson<Listing>(this.listingPath(folder));
    if (!saved) return false;
    this.scope = folder;
    this.listing = saved;
    return true;
  }

  private covers(folder: string): boolean {
    return (
      this.listing !== undefined &&
      (this.scope === undefined || this.scope === folder)
    );
  }

  async list(folder: string): Promise<string[]> {
    if (folder === "") {
      const output = await this.rclone(["lsf", "--", this.target]);
      return (output?.toString() ?? "")
        .split("\n")
        .filter(Boolean)
        .map((name) => name.replace(/\/$/, ""));
    }
    if (!this.covers(folder)) {
      await this.refresh(folder === "projects" ? undefined : folder);
    }
    const prefix = `${folder}/`;
    const names = Object.keys(this.listing!)
      .filter((path) => path.startsWith(prefix))
      .map((path) => path.slice(prefix.length).split("/")[0]!);
    return [...new Set(names)];
  }

  private isCached(path: string): boolean {
    const file = join(this.cache, path);
    if (!existsSync(file)) return false;
    const size = this.listing?.[path];
    return size === undefined || size < 0 || statSync(file).size === size;
  }

  async read(path: string): Promise<Buffer | undefined> {
    if (!path.startsWith("projects/")) {
      return this.rclone(["cat", "--", `${this.target}/${path}`]);
    }
    await this.prefetch([path]);
    const file = join(this.cache, path);
    return existsSync(file) ? readFileSync(file) : undefined;
  }

  async prefetch(paths: string[]): Promise<void> {
    const wanted = paths.filter((path) => !this.isCached(path));
    if (wanted.length === 0) return;
    for (const path of wanted) rmSync(join(this.cache, path), { force: true });
    await this.rclone(
      [
        "copy",
        "--files-from-raw=-",
        "--no-traverse",
        "--",
        this.target,
        this.cache
      ],
      wanted.join("\n")
    );
  }

  async write(path: string, content: Uint8Array): Promise<void> {
    const target = `${this.target}/${path}`;
    const written = await this.rclone(["rcat", "--", target], content);
    if (written === undefined) {
      throw new StorageError(`rclone could not write to ${this.target}.`);
    }
  }

  async create(files: StoredFiles): Promise<void> {
    const paths = [...files.keys()];
    if (paths.length === 0) return;
    for (const [path, content] of files) {
      writeAtomic(join(this.cache, path), content);
    }
    try {
      const copied = await this.rclone(
        [
          "copy",
          "--files-from-raw=-",
          "--no-traverse",
          "--",
          this.cache,
          this.target
        ],
        paths.join("\n")
      );
      if (copied === undefined) {
        throw new StorageError(`rclone could not write to ${this.target}.`);
      }
    } catch (error) {
      for (const path of paths) rmSync(join(this.cache, path), { force: true });
      throw error;
    }
    if (!this.listing) return;
    for (const [path, content] of files) this.listing[path] = content.length;
    this.saveListing();
  }

  async holds(files: StoredFiles): Promise<boolean> {
    await this.refresh();
    return [...files].every(
      ([path, content]) => this.listing![path] === content.length
    );
  }

  async remove(paths: string[]): Promise<void> {
    if (paths.length === 0) return;
    await this.rclone(
      ["delete", "--files-from-raw=-", "--", this.target],
      paths.join("\n")
    );
    for (const path of paths) {
      rmSync(join(this.cache, path), { force: true });
      delete this.listing?.[path];
    }
    if (this.listing) this.saveListing();
  }

  async removeFolder(): Promise<void> {
    return;
  }

  clearCache(): void {
    rmSync(this.cache, { recursive: true, force: true });
  }
}

export async function describeRemotes(): Promise<Map<string, RemoteDetails>> {
  try {
    const { code, stdout } = await runProcess("rclone", [
      "config",
      "dump",
      "--ask-password=false"
    ]);
    if (code !== 0) return new Map();
    const remotes = JSON.parse(stdout.toString()) as Record<
      string,
      Record<string, string>
    >;
    return new Map(
      Object.entries(remotes).map(([name, settings]) => {
        const isDrive = settings.type === "drive";
        const serviceAccount = Boolean(
          settings.service_account_file ||
          settings.service_account_credentials ||
          settings.env_auth === "true"
        );
        return [
          name,
          {
            type: settings.type ?? "",
            readOnly: isDrive && /readonly/.test(settings.scope ?? ""),
            signedOut: isDrive && !serviceAccount && !settings.token,
            sharedClient: isDrive && !serviceAccount && !settings.client_id
          }
        ];
      })
    );
  } catch {
    return new Map();
  }
}

export function remoteName(location: string): string {
  return location.slice(RCLONE_PREFIX.length).split(":")[0]!;
}

export function assertUsableRemote(
  name: string,
  details: RemoteDetails | undefined
): void {
  if (details?.readOnly) {
    throw new PocketError(
      `The rclone remote ${name} is read-only, so pocket cannot save there.`,
      "Create another remote for pocket with the drive.file scope."
    );
  }
  if (details?.signedOut) {
    throw new PocketError(
      `The rclone remote ${name} is not signed in.`,
      `Run "rclone config reconnect ${name}:" and try again.`
    );
  }
}

export function describeSharedClient(name: string): string {
  return `${name} uses rclone's shared Google sign-in, which is slow, often rate limited and being shut down. Create your own client id: ${CLIENT_ID_HELP}`;
}
