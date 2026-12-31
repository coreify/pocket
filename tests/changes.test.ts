import { describe, expect, it } from "vitest";
import { compareFiles } from "../src/core/changes";

describe("changes", () => {
  it("changes name variables without values", () => {
    const saved = new Map([[".env", Buffer.from("A=1\nB=2\n")]]);
    const local = new Map([[".env", Buffer.from("A=1\nB=3\nexport C=4\n")]]);
    expect(compareFiles(saved, local)).toEqual([
      { path: ".env", kind: "changed", names: ["~B", "+C"] }
    ]);
  });
});
