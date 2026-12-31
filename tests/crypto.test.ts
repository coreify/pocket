import { describe, expect, it } from "vitest";
import { open, projectKeys, projectSlot, seal } from "../src/core/crypto";
import { generateMaster } from "../src/core/recovery-key";

describe("encryption", () => {
  it("sealed data opens only with the same key, place and bytes", async () => {
    const master = generateMaster();
    const keys = projectKeys(master, projectSlot(master, "github.com/a/b"));
    const sealed = await seal(keys, "slot/1", Buffer.from("API_KEY=secret"));
    expect(Buffer.from(await open(keys, "slot/1", sealed)).toString()).toBe(
      "API_KEY=secret"
    );
    expect(Buffer.from(sealed).includes("secret")).toBe(false);
    await expect(open(keys, "slot/2", sealed)).rejects.toThrow(/damaged/);
    const altered = new Uint8Array(sealed);
    altered[altered.length - 1]! ^= 1;
    await expect(open(keys, "slot/1", altered)).rejects.toThrow(/damaged/);
    await expect(
      open(projectKeys(master, "other"), "slot/1", sealed)
    ).rejects.toThrow(/damaged/);
    await expect(open(keys, "slot/1", sealed.subarray(0, 20))).rejects.toThrow(
      /not readable/
    );
    await expect(open(keys, "slot/1", new Uint8Array())).rejects.toThrow(
      /not readable/
    );
  });
});
