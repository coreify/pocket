import { execFileSync } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync
} from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { connect, Device, storedFiles } from "./helpers";

function isVersion(path: string): boolean {
  return path.endsWith(".pocket");
}

describe.concurrent("two devices", () => {
  it("env files move to a second device and storage reveals nothing", async (context) => {
    const { laptop, desktop, storage } = await connect(context);
    laptop.write(".env", "API_KEY=topsecretvalue\n");
    laptop.write("apps/web/.env.local", "WEB=ünïcode\r\n");
    laptop.write(".env.example", "API_KEY=\n");
    laptop.write("node_modules/x/.env", "NO=1\n");
    const pushed = await laptop.ok("push", "-m", "first");
    expect(pushed).toMatch(/version 1/);
    expect(pushed).not.toMatch(/topsecretvalue|example|node_modules/);
    await desktop.ok("pull");
    expect(desktop.read(".env")).toBe("API_KEY=topsecretvalue\n");
    expect(desktop.read("apps/web/.env.local")).toBe("WEB=ünïcode\r\n");
    if (process.platform !== "win32")
      expect(statSync(join(desktop.folder, ".env")).mode & 0o777).toBe(0o600);
    for (const path of storedFiles(storage)) {
      expect(path + readFileSync(join(storage, path), "latin1")).not.toMatch(
        /topsecretvalue|API_KEY|kiron|laptop/
      );
    }
    expect(await desktop.ok("list")).toMatch(
      /github\.com\/kiron\/app {2}version 1/
    );
    expect(await desktop.ok("status")).toMatch(/Everything matches/);
  });

  it("a deleted env file comes back and is never dropped by a push", async (context) => {
    const { laptop } = await connect(context);
    laptop.write(".env", "A=1\n");
    laptop.write(".env.local", "B=1\n");
    await laptop.ok("push");
    rmSync(join(laptop.folder, ".env"));
    laptop.write(".env.local", "B=2\n");
    expect(await laptop.ok("push")).toMatch(
      /Kept in your vault, though missing here: \.env\n/
    );
    await laptop.ok("pull");
    expect(laptop.read(".env")).toBe("A=1\n");
    rmSync(join(laptop.folder, ".env"));
    rmSync(join(laptop.folder, ".env.local"));
    await laptop.fails(/no env files to push/, "push");
    await laptop.ok("pull");
    expect(laptop.read(".env.local")).toBe("B=2\n");
    rmSync(join(laptop.folder, ".env"));
    expect(await laptop.ok("push", "--prune")).toMatch(/missing +\.env/);
    await laptop.ok("pull");
    expect(existsSync(join(laptop.folder, ".env"))).toBe(false);
  });

  it("neither push nor pull silently loses work", async (context) => {
    const { laptop, desktop } = await connect(context);
    laptop.write(".env", "A=1\n");
    await laptop.ok("push");
    desktop.write(".env", "A=desktop\n");
    await desktop.fails(/pull" first/, "push");
    await desktop.fails(/not pushed: \.env/, "pull");
    expect(desktop.read(".env")).toBe("A=desktop\n");
    await desktop.ok("push", "--force");
    await laptop.ok("pull");
    expect(laptop.read(".env")).toBe("A=desktop\n");
    laptop.write(".env", "A=3\n");
    await laptop.ok("push");
    expect(await desktop.ok("status")).toMatch(/newer than your last sync/);
    await desktop.ok("pull");
    expect(desktop.read(".env")).toBe("A=3\n");
    expect(await desktop.ok("push")).toMatch(/Nothing new to push/);
  });

  it("older versions can be restored and pushed again", async (context) => {
    const { laptop, desktop } = await connect(context);
    for (const value of ["one", "two", "three"]) {
      laptop.write(".env", `A=${value}\n`);
      await laptop.ok("push", "-m", value);
    }
    expect(await laptop.ok("history")).toMatch(
      /^3 .*"three"\n2 .*"two"\n1 .*"one"\n$/
    );
    await laptop.ok("restore", "1");
    expect(laptop.read(".env")).toBe("A=one\n");
    await laptop.fails(/no saved version 9/, "restore", "9");
    expect(await laptop.ok("push")).toMatch(/version 4/);
    await desktop.ok("pull");
    expect(desktop.read(".env")).toBe("A=one\n");
    desktop.write(".env", "A=unsaved\n");
    await desktop.fails(/not pushed/, "restore", "2");
  });

  it("simultaneous pushes keep both versions", async (context) => {
    const { laptop, desktop, storage } = await connect(context);
    laptop.write(".env", "A=0\n");
    await laptop.ok("push");
    await desktop.ok("pull");
    const slot = join(
      storage,
      "projects",
      readdirSync(join(storage, "projects"))[0]!
    );
    desktop.write(".env", "A=desktop\n");
    await desktop.ok("push");
    const rival = readdirSync(slot).find((name) => name.startsWith("000002"))!;
    const held = join(storage, "..", rival);
    copyFileSync(join(slot, rival), held);
    rmSync(join(slot, rival));
    laptop.write(".env", "A=laptop\n");
    await laptop.ok("push");
    copyFileSync(held, join(slot, rival));
    const history = await laptop.ok("history");
    const ids = history.match(/000002-[0-9a-f]{12}/g)!;
    expect(ids.length).toBe(2);
    await laptop.fails(/Two devices saved/, "restore", "2");
    await laptop.ok("restore", rival.replace(".pocket", ""));
    expect(laptop.read(".env")).toBe("A=desktop\n");
    expect(await desktop.ok("pull", "--force")).toMatch(/same time/);
  });

  it("rolled back, altered and swapped storage is refused", async (context) => {
    const { laptop, desktop, storage } = await connect(context);
    for (const value of ["1", "2"]) {
      laptop.write(".env", `A=${value}\n`);
      await laptop.ok("push");
    }
    await desktop.ok("pull");
    const slot = join(
      storage,
      "projects",
      readdirSync(join(storage, "projects"))[0]!
    );
    const [first, second] = readdirSync(slot).sort() as [string, string];
    const original = readFileSync(join(slot, second));
    copyFileSync(join(slot, first), join(slot, second));
    await desktop.fails(/damaged or was changed/, "pull", "--force");
    expect(await desktop.ok("history")).toMatch(/unreadable/);
    writeFileSync(join(slot, second), original.subarray(0, 40));
    await desktop.fails(/damaged|not readable/, "pull");
    rmSync(join(slot, second));
    await desktop.fails(/has seen version 2/, "pull");
    await desktop.ok("pull", "--force");
    expect(desktop.read(".env")).toBe("A=1\n");
  });

  it("a damaged version never costs a good one", async (context) => {
    const { laptop, desktop, storage } = await connect(context);
    laptop.write(".env.local", "LOCAL=1\n");
    for (const value of ["1", "2", "3"]) {
      laptop.write(".env", `A=${value}\n`);
      await laptop.ok("push");
    }
    const versions = () => storedFiles(storage).filter(isVersion).sort();
    const damage = (path: string) =>
      writeFileSync(join(storage, path), "garbage");
    damage(versions().at(-1)!);
    await laptop.fails(/restore 2".*push --force/, "pull");
    expect(await laptop.ok("forget", "--keep", "1", "--yes")).toMatch(
      /Deleted 1 saved version /
    );
    expect(await laptop.ok("history")).toMatch(/^3 .*unreadable\n2 .*\n$/);
    rmSync(join(laptop.folder, ".env.local"));
    await laptop.ok("restore", "2", "--force");
    rmSync(join(laptop.folder, ".env.local"));
    const saved = await laptop.ok("push", "--force");
    expect(saved).toMatch(/Saved version 4/);
    expect(saved).toMatch(
      /Kept in your vault, though missing here: \.env\.local/
    );
    await desktop.ok("pull");
    expect(desktop.read(".env")).toBe("A=2\n");
    expect(desktop.read(".env.local")).toBe("LOCAL=1\n");
    await laptop.ok("forget", "--keep", "1", "--yes");
    expect(versions()).toHaveLength(1);
    await laptop.ok("rotate", "--yes");
    damage(versions()[0]!);
    await laptop.fails(/nothing was deleted/, "forget", "--keep", "1", "--yes");
    expect(versions()).toHaveLength(1);
  });

  it("setup refuses wrong keys, half-synced folders and duplicate vaults", async (context) => {
    const { base, cloud, laptop, key, storage } = await connect(context);
    const phone = new Device(base, "phone");
    const join1 = await phone.run(["setup", "--storage", cloud], {
      POCKET_RECOVERY_KEY: `${key.slice(0, -1)}${key.endsWith("0") ? "1" : "0"}`
    });
    expect(join1.output).toMatch(/typo/);
    const other = join(base, "other");
    mkdirSync(other);
    await phone.fails(/No vault was found/, "setup", "--storage", other);
    const second = /POCKET(-[0-9A-Z]{4}){9}/.exec(
      await phone.ok("setup", "--storage", other, "--new")
    )![0];
    const join2 = await phone.run(["setup", "--storage", cloud], {
      POCKET_RECOVERY_KEY: second
    });
    expect(join2.output).toMatch(/different vault/);
    await phone.fails(/already a vault/, "setup", "--storage", cloud, "--new");
    laptop.write(".env", "A=1\n");
    await laptop.ok("push");
    rmSync(join(storage, "vault.json"));
    await phone.fails(
      /has not synced yet/,
      "setup",
      "--storage",
      cloud,
      "--new"
    );
    rmSync(storage, { recursive: true });
    await laptop.fails(/not available/, "pull");
  });

  it("projects without a remote, tracked files and symlinks are handled", async (context) => {
    const { base, cloud, key } = await connect(context);
    const loose = new Device(base, "loose", "");
    await loose.run(["setup", "--storage", cloud], {
      POCKET_RECOVERY_KEY: key
    });
    loose.write(".env", "A=1\n");
    await loose.fails(/no git remote/, "push");
    await loose.ok("init", "my notes");
    rmSync(join(loose.folder, ".gitignore"));
    loose.write(".env.shared", "PUBLIC=1\n");
    execFileSync("git", ["add", ".env.shared"], { cwd: loose.folder });
    const output = await loose.ok("push");
    expect(output).toMatch(/my notes/);
    expect(output).toMatch(/git tracks them: \.env\.shared/);
    expect(output).toMatch(/does not ignore \.env\./);
    rmSync(join(loose.folder, ".env"));
    writeFileSync(join(base, "elsewhere"), "untouched");
    symlinkSync(join(base, "elsewhere"), join(loose.folder, ".env"));
    await loose.fails(/symbolic link/, "pull", "--force");
    expect(readFileSync(join(base, "elsewhere"), "utf8")).toBe("untouched");
  });

  it("options a command does not use are refused", async (context) => {
    const { laptop } = await connect(context);
    laptop.write(".env", "A=1\n");
    laptop.write(".env.local", "B=1\n");
    await laptop.fails(
      /"pocket push" does not use --file/,
      "push",
      "--file",
      ".env"
    );
    await laptop.fails(/"pocket pull" does not use --env/, "pull", "-e", "x");
    await laptop.fails(/Nothing is saved yet/, "pull");
    await laptop.ok("push", "--yes");
  });

  it("commands explain themselves", async (context) => {
    const { laptop, base } = await connect(context);
    const fresh = new Device(base, "fresh");
    await fresh.fails(/not set up on this device/, "push");
    await laptop.fails(/not a pocket command/, "toString");
    await laptop.fails(/only shown in a terminal/, "recovery-key");
    await laptop.fails(/Nothing is saved yet/, "pull");
    expect(await laptop.ok("--help")).toMatch(/pocket setup/);
    expect(await laptop.ok("--version")).toMatch(/^\d+\.\d+\.\d+\n$/);
  });
});
