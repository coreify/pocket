import { describe, expect, it } from "vitest";
import { createMasker } from "../src/core/run";

function maskChunks(chunks: string[], values: string[]): string {
  const masker = createMasker(values);
  return chunks.map((chunk) => masker.write(chunk)).join("") + masker.end();
}

describe("masked output", () => {
  it("hides values however the output is split", () => {
    const text = "key=supersecret, again supersecret!\nend";
    for (let size = 1; size <= text.length; size++) {
      const chunks = text.match(new RegExp(`[\\s\\S]{1,${size}}`, "g"))!;
      expect(maskChunks(chunks, ["supersecret"])).toBe(
        "key=****, again ****!\nend"
      );
    }
  });

  it("hides the longest value first and ignores short ones", () => {
    expect(
      maskChunks(["abcdef abcdefgh true"], ["abcdef", "abcdefgh", "true"])
    ).toBe("**** **** true");
  });

  it("does not hold back text that cannot be a secret", () => {
    expect(createMasker(["supersecret"]).write("Ready? ")).toBe("Ready? ");
  });
});
