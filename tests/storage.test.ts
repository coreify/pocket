import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { detectStorage } from "../src/core/storage";

describe("storage", () => {
  it("cloud folders are detected", () => {
    const home = mkdtempSync(join(tmpdir(), "pocket-home-"));
    try {
      mkdirSync(join(home, "Library/Mobile Documents/com~apple~CloudDocs"), {
        recursive: true
      });
      mkdirSync(
        join(home, "Library/CloudStorage/GoogleDrive-me@x-y.com/My Drive"),
        { recursive: true }
      );
      mkdirSync(join(home, "Library/CloudStorage/Dropbox"), {
        recursive: true
      });
      expect(
        detectStorage(home, "darwin").map((option) => option.label)
      ).toEqual(["iCloud Drive", "Dropbox", "Google Drive (me@x-y.com)"]);
      expect(detectStorage(home, "linux")).toEqual([]);
    } finally {
      rmSync(home, { recursive: true });
    }
  });
});
