import { execFile, execFileSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { expect } from "vitest";
import type { TestContext } from "vitest";

export const CLI =
  process.env.POCKET_CLI ?? resolve(import.meta.dirname, "../dist/cli.js");

export interface Result {
  code: number;
  output: string;
}

export class Device {
  readonly home: string;
  readonly folder: string;
  readonly extra: Record<string, string>;

  constructor(
    base: string,
    name: string,
    remote: string | undefined = "git@github.com:kiron/app.git",
    extra: Record<string, string> = {}
  ) {
    this.extra = extra;
    this.home = join(base, `${name}-home`);
    this.folder = join(base, name);
    mkdirSync(this.folder);
    execFileSync("git", ["init", "-q", this.folder]);
    if (remote)
      execFileSync("git", ["remote", "add", "origin", remote], {
        cwd: this.folder
      });
    this.write(".gitignore", ".env*\n");
  }

  environment(): Record<string, string> {
    return {
      POCKET_HOME: this.home,
      POCKET_KEY_STORE: "file",
      NO_COLOR: "1",
      ...this.extra
    };
  }

  run(
    args: string[],
    extra: Record<string, string> = {},
    input = ""
  ): Promise<Result> {
    const env = { ...process.env, ...this.environment(), ...extra };
    return new Promise((done) => {
      const child = execFile(
        process.execPath,
        [CLI, ...args],
        { cwd: this.folder, env },
        (error, stdout, stderr) => {
          done({
            code: error ? Number(error.code) : 0,
            output: stdout + stderr
          });
        }
      );
      child.stdin!.end(input);
    });
  }

  async ok(...args: string[]): Promise<string> {
    const result = await this.run(args);
    expect(result.code, result.output).toBe(0);
    return result.output;
  }

  async fails(pattern: RegExp, ...args: string[]): Promise<void> {
    const result = await this.run(args);
    expect(result.code, result.output).toBe(1);
    expect(result.output).toMatch(pattern);
  }

  write(path: string, content: string): void {
    mkdirSync(join(this.folder, path, ".."), { recursive: true });
    writeFileSync(join(this.folder, path), content);
  }

  read(path: string): string {
    return readFileSync(join(this.folder, path), "utf8");
  }
}

export function createFolder({ onTestFinished }: TestContext): string {
  const base = realpathSync(mkdtempSync(join(tmpdir(), "pocket-test-")));
  onTestFinished(() =>
    rmSync(base, {
      recursive: true,
      force: true,
      maxRetries: 10,
      retryDelay: 100
    })
  );
  return base;
}

export async function connect(context: TestContext) {
  const base = createFolder(context);
  const cloud = join(base, "cloud");
  mkdirSync(cloud);
  const laptop = new Device(base, "laptop");
  const desktop = new Device(base, "desktop", "https://github.com/kiron/app");
  const created = await laptop.ok("setup", "--storage", cloud, "--new");
  const key = /POCKET(-[0-9A-Z]{4}){9}/.exec(created)![0];
  const joined = await desktop.run(["setup", "--storage", cloud], {
    POCKET_RECOVERY_KEY: key
  });
  expect(joined.code, joined.output).toBe(0);
  return { base, cloud, laptop, desktop, key, storage: join(cloud, "Pocket") };
}

export function storedFiles(storage: string): string[] {
  return readdirSync(storage, { recursive: true, encoding: "utf8" }).filter(
    (path) => statSync(join(storage, path)).isFile()
  );
}
