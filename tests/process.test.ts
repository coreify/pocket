import { describe, expect, it } from "vitest";
import { runProcess } from "../src/core/process";

const NODE = process.execPath;

describe("other programs", () => {
  it("are given up on when they never answer", async () => {
    const started = Date.now();
    const forever = ["-e", "setTimeout(() => {}, 20000)"];
    await expect(runProcess(NODE, forever, { limitMs: 500 })).rejects.toThrow(
      /did not answer within/
    );
    expect(Date.now() - started).toBeLessThan(10_000);
  });

  it("return their output when they answer", async () => {
    const result = await runProcess(NODE, ["-p", "1 + 1"]);
    expect(result.code).toBe(0);
    expect(result.stdout.toString()).toBe("2\n");
  });
});
