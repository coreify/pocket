import { execFileSync, spawn } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync
} from "node:fs";
import { delimiter, join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { describe, expect, it } from "vitest";
import type { TestContext } from "vitest";
import { isBusyMessage } from "../src/core/rclone";
import { CLI, createFolder, Device, storedFiles } from "./helpers";

const GOOGLE_LIMIT =
  "googleapi: Error 403: User Rate Limit Exceeded. Rate of requests for user exceed configured project quota, userRateLimitExceeded";
const RECOVERY_KEY = /POCKET(-[0-9A-Z]{4}){9}/;

function findRclone(): string | undefined {
  if (process.platform === "win32") return undefined;
  try {
    return execFileSync("which", ["rclone"], { encoding: "utf8" }).trim();
  } catch {
    return undefined;
  }
}

const rclone = findRclone();

function createRemote(context: TestContext) {
  const base = createFolder(context);
  const remote = join(base, "remote");
  const bin = join(base, "bin");
  mkdirSync(remote);
  mkdirSync(bin);
  const files = {
    log: join(base, "calls"),
    limit: join(base, "limit"),
    lost: join(base, "lost")
  };
  writeFileSync(
    join(bin, "rclone"),
    `#!/bin/sh
[ "$1" = config ] || echo "$1" >> "${files.log}"
limited() { echo "2026/12/31 03:33:29 ERROR : ${GOOGLE_LIMIT}" >&2; exit 1; }
left=$(cat "${files.limit}" 2>/dev/null || echo 0)
if [ "$left" -gt 0 ]; then echo $((left - 1)) > "${files.limit}"; limited; fi
if [ "$1" = copy ] && [ -e "${files.lost}" ]; then rm "${files.lost}"; "${rclone}" "$@"; limited; fi
exec "${rclone}" "$@"
`
  );
  chmodSync(join(bin, "rclone"), 0o755);
  const settings = {
    PATH: `${bin}${delimiter}${process.env.PATH}`,
    RCLONE_CONFIG: join(base, "rclone.conf"),
    RCLONE_CONFIG_BOX_TYPE: "alias",
    RCLONE_CONFIG_BOX_REMOTE: remote
  };
  return {
    settings,
    one: new Device(base, "one", undefined, settings),
    two: new Device(base, "two", undefined, settings),
    vault: join(remote, "Apps", "Pocket"),
    limitNext: (calls: number) => writeFileSync(files.limit, String(calls)),
    loseNextReply: () => writeFileSync(files.lost, ""),
    async count(work: () => Promise<unknown>): Promise<number> {
      rmSync(files.log, { force: true });
      await work();
      return existsSync(files.log)
        ? readFileSync(files.log, "utf8").trim().split("\n").length
        : 0;
    }
  };
}

const SETUP = ["setup", "--storage", "rclone:box:Apps"];

describe("rate limit messages", () => {
  it("recognizes how providers say slow down", () => {
    const messages = [
      GOOGLE_LIMIT,
      "too_many_requests/..: Too many requests or write operations",
      "SlowDown: Please reduce your request rate. status code: 503",
      "HTTP error 429",
      "Quota exceeded for quota metric 'Queries'"
    ];
    for (const message of messages) {
      expect(isBusyMessage(message), message).toBe(true);
    }
    expect(isBusyMessage("directory not found")).toBe(false);
    expect(isBusyMessage("couldn't connect to 10.0.14290.1")).toBe(false);
  });
});

describe.skipIf(!rclone)("rclone storage", { concurrent: true }, () => {
  it("does everything a folder does", async (context) => {
    const { one, two, vault } = createRemote(context);
    const key = RECOVERY_KEY.exec(await one.ok(...SETUP, "--new"))![0];
    const joined = await two.run(SETUP, { POCKET_RECOVERY_KEY: key });
    expect(joined.code, joined.output).toBe(0);
    for (const value of ["1", "2"]) {
      one.write(".env", `A=${value}\n`);
      await one.ok("push");
    }
    await two.ok("pull");
    expect(two.read(".env")).toBe("A=2\n");
    expect(await two.ok("history")).toMatch(/^2 .*\n1 .*\n$/);
    expect(await two.ok("list")).toMatch(/kiron\/app {2}version 2/);
    await two.ok("restore", "1");
    const next = RECOVERY_KEY.exec(await one.ok("rotate", "--yes"))![0];
    expect(await one.ok("history")).toMatch(/^2 .*\n1 .*\n$/);
    await two.fails(/changed on another device/, "pull", "--force");
    await two.run(SETUP, { POCKET_RECOVERY_KEY: next });
    await two.ok("pull", "--force");
    await one.ok("move", "rclone:box:Other", "--yes");
    expect(await one.ok("history")).toMatch(/^2 .*\n1 .*\n$/);
    expect(storedFiles(vault)).toHaveLength(3);
    await one.ok("forget", "--yes");
    await one.ok("disconnect", "--delete", "--yes");
    await one.fails(/not an rclone remote/, "setup", "--storage", "rclone:-x");
    await one.fails(
      /rclone could not reach/,
      ...["setup", "--storage", "rclone:nope:x", "--new"]
    );
  });

  it("makes few requests", async (context) => {
    const { one, count } = createRemote(context);
    await one.ok(...SETUP, "--new");
    for (const value of ["1", "2", "3", "4", "5", "6"]) {
      one.write(".env", `A=${value}\n`);
      await one.ok("push");
    }
    one.write(".env", "A=7\n");
    expect(await count(() => one.ok("push"))).toBeLessThanOrEqual(3);
    expect(await count(() => one.ok("pull"))).toBe(1);
    expect(await count(() => one.ok("status"))).toBe(1);
    expect(await count(() => one.ok("history"))).toBe(1);
    rmSync(join(one.home, "cache"), { recursive: true });
    expect(await count(() => one.ok("history"))).toBe(2);
    expect(await count(() => one.ok("rotate", "--yes"))).toBeLessThanOrEqual(5);
    const offline = ["run", "--offline", "--", process.execPath, "-e", "0"];
    await one.fails(/no offline copy/, "export", "--offline");
    await one.ok("status");
    expect(await count(() => one.ok(...offline))).toBe(0);
  });

  it("waits and carries on when requests are limited", async (context) => {
    const { one, vault, limitNext, loseNextReply } = createRemote(context);
    await one.ok(...SETUP, "--new");
    one.write(".env", "A=1\n");
    limitNext(1);
    const limited = await one.ok("push");
    expect(limited).toMatch(/limiting requests\. Trying again in 2 seconds/);
    expect(limited).toMatch(/Saved version 1/);
    one.write(".env", "A=2\n");
    loseNextReply();
    expect(await one.ok("push")).toMatch(/Saved version 2/);
    expect(storedFiles(vault)).toHaveLength(3);
    expect(await one.ok("history")).toMatch(/^2 .*\n1 .*\n$/);
  });

  it("keeps commands running while requests are limited", async (context) => {
    const { one, limitNext } = createRemote(context);
    await one.ok(...SETUP, "--new");
    one.write(".env", "A=works\n");
    await one.ok("push");
    limitNext(99);
    const started = Date.now();
    const result = await one.ok(
      ...["run", "--", process.execPath, "-p", "process.env.A"]
    );
    expect(result).toMatch(/works/);
    expect(result).toMatch(/Using the last copy on this device/);
    expect(Date.now() - started).toBeLessThan(4000);
  });

  it("does not keep asking while watching", async (context) => {
    const { one, count } = createRemote(context);
    await one.ok(...SETUP, "--new");
    one.write(".env", "A=1\n");
    await one.ok("push");
    const calls = await count(async () => {
      const child = spawn(
        process.execPath,
        [CLI, "watch", "--interval", "0.2"],
        {
          cwd: one.folder,
          env: { ...process.env, ...one.environment() },
          stdio: "ignore"
        }
      );
      await wait(5000);
      child.kill("SIGKILL");
    });
    expect(calls).toBeGreaterThan(0);
    expect(calls).toBeLessThanOrEqual(3);
  });

  it("refuses remotes that cannot work", async (context) => {
    const { one, settings } = createRemote(context);
    writeFileSync(
      settings.RCLONE_CONFIG,
      "[reader]\ntype = drive\nscope = drive.readonly\ntoken = {}\n[empty]\ntype = drive\nscope = drive\n"
    );
    await one.fails(
      /reader is read-only/,
      ...["setup", "--storage", "rclone:reader:", "--new"]
    );
    await one.fails(
      /empty is not signed in/,
      ...["setup", "--storage", "rclone:empty:", "--new"]
    );
  });
});
