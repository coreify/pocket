import { execFileSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync
} from "node:fs";
import { delimiter, join } from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";
import type { TestContext } from "vitest";
import { CLI, createFolder, Device } from "./helpers";

const RECOVERY_KEY = /POCKET(-[0-9A-Z]{4}){9}/;
const isWindows = process.platform === "win32";

function createRepository(context: TestContext) {
  const base = createFolder(context);
  const bare = join(base, "vault.git");
  execFileSync("git", ["init", "-q", "--bare", bare]);
  const git = (...args: string[]) =>
    execFileSync("git", ["--git-dir", bare, ...args], {
      encoding: "utf8"
    }).trim();
  const address = `git:${pathToFileURL(bare).href}`;
  return {
    base,
    bare,
    git,
    address,
    setup: ["setup", "--storage", address],
    files: () => git("ls-tree", "-r", "--name-only", "main").split("\n")
  };
}

async function connectTwo(context: TestContext) {
  const repository = createRepository(context);
  const { base, setup } = repository;
  const one = new Device(base, "one");
  const two = new Device(base, "two");
  const key = RECOVERY_KEY.exec(await one.ok(...setup, "--new"))![0];
  const joined = await two.run(setup, { POCKET_RECOVERY_KEY: key });
  expect(joined.code, joined.output).toBe(0);
  return { ...repository, one, two, key };
}

describe.concurrent("repository storage", () => {
  it("does everything a folder does", async (context) => {
    const { git, files, one, two, setup } = await connectTwo(context);
    for (const value of ["1", "2", "3"]) {
      one.write(".env", `API_KEY=secret-${value}\n`);
      await one.ok("push");
    }
    await two.ok("pull");
    expect(two.read(".env")).toBe("API_KEY=secret-3\n");
    expect(await two.ok("history")).toMatch(/^3 .*\n2 .*\n1 .*\n$/);
    expect(await two.ok("list")).toMatch(/kiron\/app {2}version 3/);
    const everything = git(
      "log",
      "-p",
      "--text",
      "--format=%an %ae %s",
      "main"
    );
    expect(everything).not.toMatch(/API_KEY|secret-|kiron|one\b/);

    await one.ok("forget", "--keep", "1", "--yes");
    expect(files()).toHaveLength(2);
    const next = RECOVERY_KEY.exec(await one.ok("rotate", "--yes"))![0];
    await two.fails(/changed on another device/, "pull", "--force");
    await two.run(setup, { POCKET_RECOVERY_KEY: next });
    await two.ok("pull", "--force");
    expect(git("rev-list", "--count", "main")).toBe("1");

    await one.ok("disconnect", "--delete", "--yes");
    expect(git("ls-tree", "-r", "--name-only", "main")).toBe("");
    await one.ok(...setup, "--new");
  });

  it("keeps every push when devices push at the same moment", async (context) => {
    const { base, address, key, files } = await connectTwo(context);
    const devices = await Promise.all(
      ["a", "b", "c", "d"].map(async (name) => {
        const device = new Device(
          base,
          name,
          `git@github.com:kiron/${name}.git`
        );
        const joined = await device.run(["setup", "--storage", address], {
          POCKET_RECOVERY_KEY: key
        });
        expect(joined.code, joined.output).toBe(0);
        device.write(".env", `A=${name}\n`);
        return device;
      })
    );
    await Promise.all(devices.map((device) => device.ok("push")));
    expect(files()).toHaveLength(5);
  });

  it.skipIf(isWindows)(
    "copes when another device pushes between two steps",
    async (context) => {
      const { base, one, two } = await connectTwo(context);
      one.write(".env", "A=1\n");
      await one.ok("push");
      await two.ok("pull");
      two.write(".env", "A=2\n");
      await two.ok("push");
      two.write(".env", "A=3\n");
      const bin = join(base, "slow");
      mkdirSync(bin);
      const git = execFileSync("which", ["git"], { encoding: "utf8" }).trim();
      writeFileSync(
        join(bin, "git"),
        `#!/bin/sh
case " $* " in
  *" ls-remote "*)
    "${git}" "$@"
    if mkdir "${base}/interrupted" 2>/dev/null; then
      cd "${two.folder}" && PATH="${process.env.PATH}" POCKET_HOME="${two.home}" "${process.execPath}" "${CLI}" push >/dev/null 2>&1
    fi
    exit 0 ;;
esac
exec "${git}" "$@"
`
      );
      chmodSync(join(bin, "git"), 0o755);
      const result = await one.run(["pull"], {
        PATH: `${bin}${delimiter}${process.env.PATH}`
      });
      expect(existsSync(join(base, "interrupted"))).toBe(true);
      expect(result.code, result.output).toBe(0);
      expect(one.read(".env")).toBe("A=3\n");
    }
  );

  it("takes turns when one device runs several commands", async (context) => {
    const { base, one, files } = await connectTwo(context);
    const others = ["x", "y", "z"].map((name) => {
      const device = new Device(base, name, `git@github.com:kiron/${name}.git`);
      device.write(".env", `A=${name}\n`);
      return device;
    });
    const results = await Promise.all(
      others.map((device) => device.run(["push"], { POCKET_HOME: one.home }))
    );
    for (const { code, output } of results) expect(code, output).toBe(0);
    expect(files()).toHaveLength(4);
  });

  it("never touches a repository that holds other work", async (context) => {
    const { base, git, setup } = createRepository(context);
    const work = join(base, "work");
    execFileSync("git", ["init", "-q", "-b", "main", work]);
    writeFileSync(join(work, "code.ts"), "export {}\n");
    const inWork = (...args: string[]) =>
      execFileSync(
        "git",
        ["-c", "user.name=a", "-c", "user.email=a@b.c", ...args],
        { cwd: work }
      );
    inWork("add", ".");
    inWork("commit", "-qm", "work");
    inWork("push", "-q", setup[2]!.slice("git:".length), "main");
    const before = git("rev-parse", "main");
    const device = new Device(base, "device");
    await device.fails(/already holds other files/, ...setup, "--new");
    expect(git("rev-parse", "main")).toBe(before);
  });

  it.skipIf(isWindows)(
    "leaves your project alone inside a commit hook",
    async (context) => {
      const { base, one } = await connectTwo(context);
      const bin = join(base, "bin");
      mkdirSync(bin);
      writeFileSync(
        join(bin, "pocket"),
        `#!/bin/sh\nexec "${process.execPath}" "${CLI}" "$@"\n`
      );
      chmodSync(join(bin, "pocket"), 0o755);
      one.write(".env", "DB_PASSWORD=correct-horse-battery\n");
      await one.ok("push");
      await one.ok("hook");
      one.write("app.ts", "export const safe = true;\n");
      const env = {
        ...process.env,
        ...one.environment(),
        PATH: `${bin}${delimiter}${process.env.PATH}`
      };
      const git = (...args: string[]) =>
        execFileSync(
          "git",
          ["-c", "user.name=a", "-c", "user.email=a@b.c", ...args],
          {
            cwd: one.folder,
            env,
            encoding: "utf8",
            stdio: "pipe"
          }
        );
      git("add", "app.ts");
      git("commit", "-qm", "safe");
      expect(git("ls-files").trim()).toBe("app.ts");
      one.write("leak.ts", "connect('correct-horse-battery')\n");
      git("add", "leak.ts");
      expect(() => git("commit", "-qm", "leak")).toThrow(
        /leak\.ts:1 {2}DB_PASSWORD/
      );
      expect(existsSync(join(one.folder, "vault.json"))).toBe(false);
    }
  );

  it("runs with the last copy when the repository is away", async (context) => {
    const { bare, one } = await connectTwo(context);
    const run = ["run", "--", process.execPath, "-p", "process.env.A"];
    one.write(".env", "A=works\n");
    await one.ok("push");
    const { renameSync } = await import("node:fs");
    renameSync(bare, `${bare}.away`);
    const result = await one.ok(...run);
    expect(result).toMatch(/works/);
    expect(result).toMatch(/last copy on this device/);
    expect(await one.ok("run", "--offline", ...run.slice(1))).toBe("works\n");
    one.write(".env", "A=2\n");
    await one.fails(/could not be used/, "push");
    expect(one.read(".env")).toBe("A=2\n");
  });

  it.skipIf(isWindows)(
    "creates a private GitHub repository only when asked",
    async (context) => {
      const { base, bare } = createRepository(context);
      const bin = join(base, "bin");
      mkdirSync(bin);
      writeFileSync(
        join(bin, "gh"),
        `#!/bin/sh
echo "$@" >> "${base}/gh.log"
case "$1 $2" in
  "api user") echo kiron ;;
  "repo view") if [ "$3" = kiron/open ]; then echo false; elif [ -e "${base}/created" ]; then echo true; else exit 1; fi ;;
  "repo create") touch "${base}/created" ;;
esac
`
      );
      chmodSync(join(bin, "gh"), 0o755);
      const device = new Device(base, "device", undefined, {
        PATH: `${bin}${delimiter}${process.env.PATH}`,
        GIT_CONFIG_GLOBAL: join(base, "gitconfig")
      });
      writeFileSync(
        join(base, "gitconfig"),
        `[url "${pathToFileURL(bare).href}"]\n  insteadOf = https://github.com/kiron/pocket-vault.git\n`
      );
      const log = () => readFileSync(join(base, "gh.log"), "utf8");
      await device.fails(
        /no repository named kiron\/pocket-vault/,
        "setup",
        "--storage",
        "github"
      );
      expect(log()).not.toMatch(/repo create/);
      await device.fails(
        /kiron\/open is public/,
        "setup",
        "--storage",
        "github:kiron/open"
      );
      await device.fails(
        /not a GitHub repository/,
        "setup",
        "--storage",
        "github:-x"
      );
      await device.fails(
        /not a git address/,
        "setup",
        "--storage",
        "git:ext::sh"
      );
      await device.ok("setup", "--storage", "github", "--new");
      expect(log()).toMatch(/repo create kiron\/pocket-vault --private/);
      device.write(".env", "A=1\n");
      await device.ok("push");
    }
  );
});
