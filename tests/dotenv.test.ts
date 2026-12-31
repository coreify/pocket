import { parseEnv } from "node:util";
import { describe, expect, it } from "vitest";
import {
  formatValue,
  parseDotenv,
  setVariable,
  unsetVariable
} from "../src/core/dotenv";

const SAMPLE = `# comment
PLAIN=value
  export EXPORTED = spaced value  # note
EMPTY=
SINGLE='it is # not a comment'
DOUBLE="line one\\nline two"
MULTI="first
second=2
third"
TICK=\`has 'both' "quotes"\`
URL=postgres://user:pa=ss@host/db?x=1
`;

describe("env file parser", () => {
  it("reads quotes, comments and several lines", () => {
    expect(Object.fromEntries(parseDotenv(SAMPLE))).toEqual({
      PLAIN: "value",
      EXPORTED: "spaced value",
      EMPTY: "",
      SINGLE: "it is # not a comment",
      DOUBLE: "line one\nline two",
      MULTI: "first\nsecond=2\nthird",
      TICK: `has 'both' "quotes"`,
      URL: "postgres://user:pa=ss@host/db?x=1"
    });
  });

  it("agrees with Node.js and accepts Windows files", () => {
    expect(Object.fromEntries(parseDotenv(SAMPLE))).toEqual({
      ...parseEnv(SAMPLE)
    });
    expect([...parseDotenv("\uFEFFA=1\r\nB='2'\r\n")]).toEqual([
      ["A", "1"],
      ["B", "2"]
    ]);
  });

  it("reads several lines from Windows files like any other", () => {
    expect(parseDotenv('KEY="one\r\ntwo"\r\n').get("KEY")).toBe("one\ntwo");
  });

  it("writes values that read back the same", () => {
    const values = [
      "simple",
      "",
      "two words",
      "has # hash",
      "it's",
      'say "hi"',
      `both ' and "`,
      "line\nbreak",
      "literal \\n stays",
      "$HOME ${X}",
      " padded ",
      "back\\slash",
      `it's a "mix"\nwith lines`
    ];
    for (const value of values) {
      expect(parseDotenv(`A=${formatValue(value)}\nB=2`).get("A")).toBe(value);
    }
    expect(() => formatValue(`'"\``)).toThrow(/every kind of quote/);
  });

  it("changes one variable and leaves the rest alone", () => {
    const changed = setVariable(SAMPLE, "MULTI", "one");
    expect(changed).toBe(SAMPLE.replace('"first\nsecond=2\nthird"', "one"));
    expect(setVariable("A=1", "B", "$& two")).toBe("A=1\nB='$& two'\n");
    expect(setVariable("", "A", "1")).toBe("A=1\n");
    expect(unsetVariable("A=1\nB=2\nA=3\nC=4\n", "A")).toBe("B=2\nC=4\n");
    expect(() => setVariable("", "BAD NAME", "1")).toThrow(/valid variable/);
  });

  it("stays fast on hostile input", () => {
    const started = performance.now();
    parseDotenv(`A="${'\\"'.repeat(20_000)}`);
    parseDotenv(`A=${" ".repeat(20_000)}x`);
    expect(performance.now() - started).toBeLessThan(3000);
  });
});
