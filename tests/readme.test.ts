import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import manifest from "../package.json";

function read(path: string): string {
  return readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
}

function commandsIn(text: string, pattern: RegExp): string[] {
  return [...new Set([...text.matchAll(pattern)].map((match) => match[1]!))];
}

describe("documentation", () => {
  const readme = read("README.md");
  const help = commandsIn(read("src/cli/help.ts"), /^ {2}pocket ([\w-]+)/gm);

  it("finds the commands", () => {
    expect(help.length).toBeGreaterThanOrEqual(30);
  });

  it("lists every command in the README table", () => {
    const table = commandsIn(readme, /^\| `pocket ([\w-]+)/gm);
    expect(table.sort()).toEqual([...help].sort());
  });

  it("has a working command for each one", () => {
    const code = read("src/cli/index.ts");
    for (const command of help) {
      expect(code).toMatch(new RegExp(`^  "?${command}"?[:,]`, "m"));
    }
  });

  it("never mentions a command that does not exist", () => {
    for (const command of commandsIn(readme, /`pocket ([a-z][\w-]*)/g)) {
      expect(help).toContain(command);
    }
  });

  it("has a changelog entry for this version", () => {
    expect(read("CHANGELOG.md")).toContain(`## ${manifest.version}`);
  });
});
