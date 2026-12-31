import { describe, expect, it } from "vitest";
import { isEnvPath, normalizeRemote } from "../src/core/project";

describe("projects", () => {
  it("every form of a git remote maps to one project", () => {
    const forms = [
      "git@github.com:Kiron/App.git",
      "https://github.com/kiron/app",
      "https://user:token@github.com/kiron/app.git\n",
      "ssh://git@github.com:22/kiron/app.git",
      "https://github.com/kiron/app/"
    ];
    for (const form of forms)
      expect(normalizeRemote(form)).toBe("github.com/kiron/app");
    expect(normalizeRemote("/srv/repos/app.git")).toBe(undefined);
    expect(normalizeRemote("C:\\repos\\app")).toBe(undefined);
    expect(normalizeRemote("file:///srv/repos/app")).toBe(undefined);
  });

  it("only env files inside the project are accepted", () => {
    for (const path of [".env", ".env.local", "apps/web/.env.production"])
      expect(isEnvPath(path), path).toBe(true);
    for (const path of [
      "../.env",
      "/etc/.env",
      "a/../../.env",
      "a\\.env",
      ".git/.env",
      ".zshrc",
      "env",
      ".env.example",
      ".env/x",
      "C:/.env"
    ]) {
      expect(isEnvPath(path), path).toBe(false);
    }
  });
});
