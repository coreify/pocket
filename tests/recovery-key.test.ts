import { describe, expect, it } from "vitest";
import {
  formatRecoveryKey,
  generateMaster,
  parseRecoveryKey
} from "../src/core/recovery-key";

describe("recovery keys", () => {
  it("recovery keys survive a round trip and sloppy typing", () => {
    for (let round = 0; round < 200; round++) {
      const master = generateMaster();
      const key = formatRecoveryKey(master);
      expect(key).toMatch(/^POCKET(-[0-9A-Z]{4}){9}$/);
      expect(parseRecoveryKey(key)).toEqual(master);
      expect(
        parseRecoveryKey(` ${key.toLowerCase().replaceAll("-", " ")} `)
      ).toEqual(master);
    }
    expect(parseRecoveryKey(formatRecoveryKey(new Uint8Array(20)))).toEqual(
      new Uint8Array(20)
    );
  });

  it("recovery key typos are caught", () => {
    const key = formatRecoveryKey(generateMaster());
    const wrong = key.slice(0, 7) + (key[7] === "A" ? "B" : "A") + key.slice(8);
    expect(() => parseRecoveryKey(wrong)).toThrow(/typo/);
    expect(() => parseRecoveryKey(key.slice(0, -1))).toThrow(/complete/);
  });
});
