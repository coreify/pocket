import { describe, expect, it } from "vitest";
import { findLeaks } from "../src/core/scan";

describe("leak finder", () => {
  it("reports the variable and line, never the value", () => {
    const secrets = new Map([["correct-horse-battery", "DB_PASSWORD"]]);
    expect(
      findLeaks("a.ts", "one\nconst x = 'correct-horse-battery'", secrets)
    ).toEqual([{ path: "a.ts", line: 2, name: "DB_PASSWORD" }]);
  });

  it("recognizes well known tokens", () => {
    const samples = [
      "AKIA" + "A".repeat(16),
      "ghp_" + "a".repeat(36),
      "sk_" + "live_" + "a".repeat(24),
      "-----BEGIN " + "PRIVATE KEY-----"
    ];
    for (const sample of samples) {
      expect(findLeaks("a", sample, new Map())).toHaveLength(1);
    }
    expect(findLeaks("a", "nothing here", new Map())).toEqual([]);
  });
});
