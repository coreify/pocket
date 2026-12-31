import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import manifest from "../package.json";

const cli = fileURLToPath(
  new URL(`../${manifest.bin.pocket}`, import.meta.url)
);

describe("built package", () => {
  it("runs as a command and reports the package version", () => {
    const output = execFileSync(process.execPath, [cli, "--version"], {
      encoding: "utf8"
    });

    expect(output.trim()).toBe(manifest.version);
    expect(readFileSync(cli, "utf8")).toMatch(/^#!\/usr\/bin\/env node\n/);
  });

  it("only imports packages it declares", () => {
    const code = readFileSync(cli, "utf8");
    const imports = [
      ...code.matchAll(/(?:from|import\()\s*["'](@?[\w-]+(?:\/[\w-]+)?)["']/g)
    ].map((match) => match[1]!);
    const external = imports.filter(
      (name) => name.startsWith("@") || name.includes("-")
    );

    expect([...new Set(external)].sort()).toEqual(
      Object.keys(manifest.dependencies).sort()
    );
  });

  it("ships every file it lists", () => {
    for (const path of manifest.files) {
      expect(existsSync(new URL(`../${path}`, import.meta.url)), path).toBe(
        true
      );
    }
  });
});
