import { execFileSync, spawn, spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync
} from "node:fs";
import { delimiter, join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { CLI, connect, Device, storedFiles } from "./helpers";

const NODE = process.execPath;
const isWindows = process.platform === "win32";

function printVariable(name: string): string[] {
  return ["--", NODE, "-p", `process.env.${name} ?? "none"`];
}

function fakeCommand(base: string, name: string): Record<string, string> {
  const folder = join(base, "bin");
  mkdirSync(folder, { recursive: true });
  const script = `#!${NODE}
const { appendFileSync, readFileSync } = require("node:fs");
const args = process.argv.slice(2);
const input = readFileSync(0, "utf8");
if (args.includes("BROKEN")) { console.error("cannot store " + input); process.exit(1); }
appendFileSync(${JSON.stringify(join(base, `${name}.log`))}, JSON.stringify({ args, input }) + "\\n");
`;
  writeFileSync(join(folder, name), script);
  chmodSync(join(folder, name), 0o755);
  return { PATH: `${folder}${delimiter}${process.env.PATH}` };
}

function readCalls(base: string, name: string) {
  return readFileSync(join(base, `${name}.log`), "utf8")
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line) as { args: string[]; input: string })
    .sort((left, right) => left.args.join().localeCompare(right.args.join()));
}

describe.concurrent("features", () => {
  it("runs a command without an env file on disk", async (context) => {
    const { laptop } = await connect(context);
    laptop.write(".env", "TOKEN=base-value\nONLY=base\n");
    laptop.write(".env.staging", "TOKEN=staging-value\n");
    await laptop.ok("push");
    rmSync(join(laptop.folder, ".env"));
    rmSync(join(laptop.folder, ".env.staging"));
    expect(await laptop.ok("run", ...printVariable("TOKEN"))).toBe(
      "base-value\n"
    );
    const staging = ["run", "-e", "staging"];
    expect(await laptop.ok(...staging, ...printVariable("TOKEN"))).toBe(
      "staging-value\n"
    );
    expect(await laptop.ok(...staging, ...printVariable("ONLY"))).toBe(
      "base\n"
    );
    expect(await laptop.ok("run", "--mask", ...printVariable("TOKEN"))).toBe(
      "****\n"
    );
    const existing = await laptop.run(["run", ...printVariable("TOKEN")], {
      TOKEN: "from-shell"
    });
    expect(existing.output).toBe("from-shell\n");
    const hidden = await laptop.run(
      ["run", ...printVariable("POCKET_RECOVERY_KEY")],
      { POCKET_RECOVERY_KEY: "x" }
    );
    expect(hidden.output).toBe("none\n");
    const failed = await laptop.run([
      "run",
      "--",
      NODE,
      "-e",
      "process.exit(7)"
    ]);
    expect(failed.code).toBe(7);
    expect(existsSync(join(laptop.folder, ".env"))).toBe(false);
    const only = ["run", "--only", "ONLY"];
    expect(await laptop.ok(...only, ...printVariable("TOKEN"))).toBe("none\n");
    expect(await laptop.ok(...only, ...printVariable("ONLY"))).toBe("base\n");
    const failures: [string[], number, RegExp][] = [
      [["run"], 125, /two dashes/],
      [["run", "--", "no-such-command-xyz"], 127, /was not found/],
      [["run", "--file", ".env.x", "--", NODE], 125, /No matching env file/],
      [["run", "--only", "NOPE", "--", NODE], 125, /not saved: NOPE/]
    ];
    for (const [args, code, message] of failures) {
      const result = await laptop.run(args);
      expect(result.code, result.output).toBe(code);
      expect(result.output).toMatch(message);
    }
  });

  it("edits, exports and switches variables", async (context) => {
    const { laptop } = await connect(context);
    laptop.write(".env", "# keep me\nA=1\n");
    await laptop.ok("set", "A=2");
    await laptop.ok("set", "B=two words");
    expect(laptop.read(".env")).toBe("# keep me\nA=2\nB='two words'\n");
    expect(await laptop.ok("get", "B")).toBe("two words\n");
    await laptop.ok("unset", "A");
    expect(laptop.read(".env")).toBe("# keep me\nB='two words'\n");
    await laptop.fails(/A is not in \.env/, "get", "A");
    await laptop.fails(/not an env file/, "set", "A=1", "--file", "../.env");
    expect(await laptop.ok("export", "--local", "--format", "json")).toBe(
      '{\n  "B": "two words"\n}\n'
    );
    await laptop.fails(/cannot export/, "export", "--format", "xml");
    laptop.write(".env.staging", "B=staging\n");
    await laptop.fails(/not pushed/, "use", "staging");
    await laptop.ok("push");
    await laptop.ok("use", "staging");
    expect(laptop.read(".env")).toBe("B=staging\n");
  });

  it("shows when variables changed and which are old", async (context) => {
    const { laptop } = await connect(context);
    laptop.write(".env", "A=first-secret\nB=1\n");
    await laptop.ok("push");
    laptop.write(".env", "A=second-secret\nB=1\nC=1\n");
    await laptop.ok("push");
    const changes = await laptop.ok("history", "A");
    expect(changes).toMatch(/^2 .*changed A in \.env\n1 .*added A in \.env\n$/);
    expect(changes).not.toMatch(/secret/);
    expect(await laptop.ok("history", "Z")).toMatch(/never saved/);
    expect(await laptop.ok("diff", "1")).toBe(
      "Version 1 to version 2:\n  changed  .env  ~A +C\n"
    );
    expect(await laptop.ok("diff", "2", "2")).toMatch(/no differences/);
    expect(await laptop.ok("stale")).toMatch(/last 90 days/);
    const old = JSON.parse(await laptop.ok("stale", "--days", "0", "--json"));
    expect(old).toHaveLength(3);
    const status = JSON.parse(await laptop.ok("status", "--json"));
    expect(status).toMatchObject({ version: 2, behind: false, changes: [] });
    await laptop.fails(/must be a number/, "stale", "--days", "soon");
  });

  it("shares one project with a friend who has nothing set up", async (context) => {
    const { base, laptop } = await connect(context);
    laptop.write(".env", "API_KEY=friendly-secret\n");
    laptop.write(".env.production", "API_KEY=production-secret\n");
    const friend = new Device(base, "friend");
    const file = join(friend.folder, "app.pocket-share");
    const shared = await laptop.ok("share", "--file", ".env", "--out", file);
    const passphrase = /Passphrase: (\S+)/.exec(shared)![1]!;
    expect(readFileSync(file, "utf8")).not.toMatch(/API_KEY|friendly/);
    const wrong = await friend.run(["accept", file, "--yes"], {}, "nope");
    expect(wrong.output).toMatch(/Check the passphrase/);
    const accepted = await friend.run(
      ["accept", file, "--yes"],
      {},
      passphrase
    );
    expect(accepted.code, accepted.output).toBe(0);
    expect(accepted.output).toMatch(/\.env {2}API_KEY/);
    expect(accepted.output).not.toMatch(/friendly-secret/);
    expect(friend.read(".env")).toBe("API_KEY=friendly-secret\n");
    expect(existsSync(join(friend.folder, ".env.production"))).toBe(false);

    const id = (await friend.ok("id")).trim();
    const second = join(friend.folder, "second.pocket-share");
    laptop.write(".env", "API_KEY=changed\n");
    await laptop.ok("share", id, "--out", second);
    await laptop.fails(/another device/, "accept", second, "--yes");
    friend.write(".env", "API_KEY=mine\n");
    await friend.fails(/have not pushed/, "accept", second, "--yes");
    await friend.ok("accept", second, "--yes", "--force");
    expect(friend.read(".env")).toBe("API_KEY=changed\n");
  });

  it("keeps a team vault apart from the personal one", async (context) => {
    const { base, laptop, desktop } = await connect(context);
    const team = join(base, "team");
    mkdirSync(team);
    const setup = ["setup", "--vault", "work", "--storage", team];
    const created = await laptop.ok(...setup, "--new");
    const key = /POCKET(-[0-9A-Z]{4}){9}/.exec(created)![0];
    laptop.write(".env", "A=team\n");
    await laptop.ok("push", "--vault", "work");
    laptop.write(".env", "A=team2\n");
    expect(await laptop.ok("push")).toMatch(/version 2/);
    expect(await laptop.ok("vaults")).toMatch(/personal \(default\).*\nwork /);
    await desktop.fails(/Nothing is saved yet/, "pull");
    await desktop.fails(/no vault named "work"/, "pull", "--vault", "work");
    const joined = await desktop.run(setup, { POCKET_RECOVERY_KEY: key });
    expect(joined.code, joined.output).toBe(0);
    await desktop.ok("pull", "--vault", "work");
    expect(desktop.read(".env")).toBe("A=team2\n");
    await laptop.fails(/not a valid vault name/, "setup", "--vault", "../x");
  });

  it("replaces the recovery key and locks out the old one", async (context) => {
    const { cloud, laptop, desktop, key, storage } = await connect(context);
    for (const value of ["1", "2"]) {
      laptop.write(".env", `A=${value}\n`);
      await laptop.ok("push");
    }
    await desktop.ok("pull");
    const before = storedFiles(storage).sort();
    const rotated = await laptop.ok("rotate", "--yes");
    const next = /POCKET(-[0-9A-Z]{4}){9}/.exec(rotated)![0];
    expect(next).not.toBe(key);
    const after = storedFiles(storage).sort();
    expect(after).toHaveLength(before.length);
    expect(after.filter((path) => before.includes(path))).toEqual([
      "vault.json"
    ]);
    laptop.write(".env", "A=3\n");
    expect(await laptop.ok("push")).toMatch(/version 3/);
    await laptop.ok("restore", "1");
    await desktop.fails(/changed on another device/, "pull");
    const setup = ["setup", "--storage", cloud];
    const refused = await desktop.run(setup, { POCKET_RECOVERY_KEY: key });
    expect(refused.output).toMatch(/different vault/);
    await desktop.run(setup, { POCKET_RECOVERY_KEY: next });
    await desktop.ok("pull", "--force");
    expect(desktop.read(".env")).toBe("A=3\n");
  });

  it("renames, trims, forgets and moves saved projects", async (context) => {
    const { base, laptop, storage } = await connect(context);
    for (const value of ["1", "2", "3"]) {
      laptop.write(".env", `A=${value}\n`);
      await laptop.ok("push");
    }
    execFileSync(
      "git",
      ["remote", "set-url", "origin", "git@x.com:a/new.git"],
      {
        cwd: laptop.folder
      }
    );
    await laptop.fails(/Nothing is saved yet/, "pull");
    await laptop.ok("rename", "github.com/kiron/app");
    expect(await laptop.ok("history")).toMatch(/^3 .*\n2 .*\n1 .*\n$/);
    expect(await laptop.ok("list")).toMatch(/^x\.com\/a\/new {2}version 3/);
    await laptop.fails(/needs your confirmation/, "forget");
    expect(await laptop.ok("forget", "--keep", "2", "--yes")).toMatch(
      /Deleted 1 saved version /
    );
    const next = join(base, "next");
    mkdirSync(next);
    await laptop.ok("move", next, "--yes");
    expect(storedFiles(storage)).toHaveLength(3);
    rmSync(storage, { recursive: true });
    laptop.write(".env", "A=4\n");
    expect(await laptop.ok("push")).toMatch(/version 4/);
    await laptop.ok("forget", "--yes");
    expect(readdirSync(join(next, "Pocket", "projects"))).toEqual([]);
    expect(laptop.read(".env")).toBe("A=4\n");
    expect(await laptop.ok("push")).toMatch(/version 1/);
  });

  it("finds missing variables and writes examples", async (context) => {
    const { laptop } = await connect(context);
    laptop.write(".env", "A=1\nB=secret-value\n");
    laptop.write(".env.example", "A=\nC=\nD=\n");
    await laptop.fails(/Missing or empty: C, D/, "check");
    const partly = await laptop.run(["check"], { C: "1", D: "1" });
    expect(partly.code, partly.output).toBe(0);
    await laptop.ok("example");
    expect(laptop.read(".env.example")).toBe("A=\nC=\nD=\nB=\n");
    expect(await laptop.ok("types")).toMatch(/"B": string;/);
  });

  it("finds leaked secrets and guards commits", async (context) => {
    const { laptop } = await connect(context);
    const git = (...args: string[]) =>
      spawnSync("git", args, { cwd: laptop.folder, encoding: "utf8" });
    laptop.write(
      ".env",
      "DB_PASSWORD=correct-horse-battery\nNEXT_PUBLIC_NAME=visible-to-everyone\n"
    );
    laptop.write("app.ts", "connect('correct-horse-battery')\n");
    laptop.write("page.ts", "title('visible-to-everyone')\n");
    expect(await laptop.ok("scan")).toMatch(/No secrets found in 0 files/);
    git("add", ".");
    const found = await laptop.run(["scan", "--staged"]);
    expect(found.code).toBe(1);
    expect(found.output).toMatch(/app\.ts:1 {2}DB_PASSWORD/);
    expect(found.output).not.toMatch(/correct-horse|page\.ts/);
    laptop.write("app.ts", "connect(process.env.DB_PASSWORD)\n");
    git("add", ".");
    await laptop.ok("scan");
    await laptop.ok("hook");
    await laptop.ok("hook");
    const hook = join(laptop.folder, ".git/hooks/pre-commit");
    expect(readFileSync(hook, "utf8")).toMatch(/pocket scan --staged/);
    writeFileSync(hook, "#!/bin/sh\n");
    await laptop.fails(/already has a pre-commit hook/, "hook");
  });

  it("reports problems and good health", async (context) => {
    const { laptop } = await connect(context);
    laptop.write(".env", "A=1\n");
    await laptop.fails(/Nothing is saved yet/, "doctor");
    await laptop.ok("push");
    expect(await laptop.ok("doctor")).toMatch(/No problems found/);
    rmSync(join(laptop.folder, ".gitignore"));
    await laptop.fails(/Git does not ignore \.env/, "doctor");
  });

  it("syncs both ways while watching", async (context) => {
    const { laptop, desktop } = await connect(context);
    laptop.write(".env", "A=1\n");
    await laptop.ok("push");
    const child = spawn(NODE, [CLI, "watch", "--interval", "0.1"], {
      cwd: desktop.folder,
      env: {
        ...process.env,
        POCKET_HOME: desktop.home,
        POCKET_KEY_STORE: "file"
      }
    });
    context.onTestFinished(() => void child.kill("SIGKILL"));
    let output = "";
    child.stdout.on("data", (chunk) => (output += chunk));
    child.stderr.on("data", (chunk) => (output += chunk));
    const wait = { timeout: 10_000, interval: 50 };
    await vi.waitFor(() => expect(desktop.read(".env")).toBe("A=1\n"), wait);
    desktop.write(".env", "A=2\n");
    await vi.waitFor(() => expect(output).toMatch(/Saved version 2/), wait);
    await laptop.ok("pull");
    expect(laptop.read(".env")).toBe("A=2\n");
    laptop.write(".env", "A=3\n");
    await laptop.ok("push");
    await vi.waitFor(() => expect(desktop.read(".env")).toBe("A=3\n"), wait);
    const closed = new Promise((done) => child.on("close", done));
    child.kill("SIGTERM");
    const code = await closed;
    if (!isWindows) expect(code).toBe(0);
  });

  it.skipIf(isWindows)(
    "sends variables without exposing them",
    async (context) => {
      const { base, laptop } = await connect(context);
      laptop.write(".env", "A=shared-value\nVERCEL_ENV=x\nEMPTY=\n");
      laptop.write(".env.production", "B=prod\n");
      laptop.write(".env.local", "LOCAL=1\n");
      await laptop.ok("push");
      const vercel = fakeCommand(base, "vercel");
      const args = ["deploy", "vercel", "--env", "production"];
      const refused = await laptop.run(args, vercel);
      expect(refused.output).toMatch(/needs your confirmation/);
      expect(existsSync(join(base, "vercel.log"))).toBe(false);
      const sent = await laptop.run([...args, "--yes"], vercel);
      expect(sent.code, sent.output).toBe(0);
      expect(sent.output).toMatch(/reserved: VERCEL_ENV, EMPTY/);
      expect(sent.output).not.toMatch(/shared-value|LOCAL/);
      const flags = [
        "--environment",
        "production",
        "--force",
        "--yes",
        "--sensitive"
      ];
      expect(readCalls(base, "vercel")).toEqual([
        { args: ["env", "add", "A", ...flags], input: "shared-value" },
        { args: ["env", "add", "B", ...flags], input: "prod" }
      ]);
      const one = ["deploy", "vercel", "-e", "production", "--yes", "--only"];
      await laptop.run([...one, "A"], vercel);
      await laptop.fails(/at least one variable/, ...one, "");
      await laptop.fails(/not saved: NOPE/, ...one, "A,NOPE");
      expect(readCalls(base, "vercel").map(({ args }) => args[2])).toEqual([
        "A",
        "A",
        "B"
      ]);
      await laptop.run(["deploy", "github", "--yes"], fakeCommand(base, "gh"));
      expect(readCalls(base, "gh")[0]).toEqual({
        args: ["secret", "set", "A"],
        input: "shared-value"
      });
      await laptop.run(
        ["deploy", "cloudflare", "-e", "production", "--yes"],
        fakeCommand(base, "wrangler")
      );
      const [call] = readCalls(base, "wrangler");
      expect(call!.args).toEqual(["secret", "bulk", "--env", "production"]);
      expect(JSON.parse(call!.input)).toMatchObject({
        A: "shared-value",
        B: "prod"
      });
      laptop.write(".env", "BROKEN=hide-this-value\n");
      const broken = await laptop.run(
        ["deploy", "github", "--local", "--yes"],
        fakeCommand(base, "gh")
      );
      expect(broken.code).toBe(1);
      expect(broken.output).toMatch(/Could not send BROKEN: .*\[hidden\]/);
      expect(broken.output).not.toMatch(/hide-this-value/);
      await laptop.fails(/cannot deploy to "aws"/, "deploy", "aws");
    }
  );

  it("changes saved variables without a file on disk", async (context) => {
    const { laptop, desktop } = await connect(context);
    laptop.write(".env", "A=1\nB=2\n");
    await laptop.ok("push");
    expect(await desktop.ok("set", "A=9", "--saved")).toMatch(/version 2/);
    await desktop.ok("unset", "B", "--saved");
    expect(await desktop.ok("get", "A", "--saved")).toBe("9\n");
    await desktop.fails(/B is not in \.env/, "unset", "B", "--saved");
    expect(existsSync(join(desktop.folder, ".env"))).toBe(false);
    expect(await laptop.ok("history")).toMatch(/"Removed B"\n.*"Set A"\n/);
    laptop.write(".env", "A=mine\n");
    await laptop.fails(/pull" first/, "push");
    await laptop.ok("pull", "--force");
    expect(laptop.read(".env")).toBe("A=9\n");
  });

  it("disconnects a device and deletes a vault", async (context) => {
    const { cloud, laptop, desktop, key, storage } = await connect(context);
    laptop.write(".env", "A=1\n");
    await laptop.ok("push");
    await desktop.fails(/needs your confirmation/, "disconnect");
    await desktop.ok("disconnect", "--yes");
    expect(readdirSync(join(desktop.home, "keys"))).toEqual([]);
    await desktop.fails(/not set up on this device/, "pull");
    expect(storedFiles(storage)).toHaveLength(2);
    const again = await desktop.run(["setup", "--storage", cloud], {
      POCKET_RECOVERY_KEY: key
    });
    expect(again.code, again.output).toBe(0);
    await desktop.ok("pull");
    await desktop.ok("disconnect", "--delete", "--yes");
    expect(existsSync(storage)).toBe(false);
    expect(laptop.read(".env")).toBe("A=1\n");
    await laptop.fails(/not available/, "pull");
    await laptop.ok("disconnect", "--yes");
  });
});
