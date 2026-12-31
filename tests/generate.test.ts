import { describe, expect, it } from "vitest";
import {
  exportVariables,
  extendExample,
  generateTypes
} from "../src/core/generate";

const variables = new Map([
  ["A", "1"],
  ["B", "it's $HOME"]
]);

describe("generated files", () => {
  it("exports every format", () => {
    expect(exportVariables(variables, "dotenv", "x")).toBe(
      'A=1\nB="it\'s $HOME"'
    );
    expect(JSON.parse(exportVariables(variables, "json", "x"))).toEqual({
      A: "1",
      B: "it's $HOME"
    });
    expect(exportVariables(variables, "shell", "x")).toBe(
      "export A='1'\nexport B='it'\\''s $HOME'"
    );
    expect(exportVariables(variables, "docker", "x")).toBe("A=1\nB=it's $HOME");
    expect(exportVariables(variables, "yaml", "github.com/me/My_App")).toMatch(
      /name: my-app-env[\s\S]*"B": "it's \$HOME"/
    );
  });

  it("refuses what a format cannot hold", () => {
    expect(() =>
      exportVariables(new Map([["A", "1\n2"]]), "docker", "x")
    ).toThrow(/more than one line/);
    expect(() =>
      exportVariables(new Map([["A.B;rm", "1"]]), "shell", "x")
    ).toThrow(/not a valid shell/);
  });

  it("adds names to an example without touching it", () => {
    expect(extendExample("# keep\nA=demo", ["A", "B"])).toEqual({
      content: "# keep\nA=demo\nB=\n",
      added: ["B"]
    });
  });

  it("types process.env", () => {
    expect(generateTypes(["B", "A"])).toMatch(
      /ProcessEnv \{\n {6}"A": string;\n {6}"B": string;/
    );
  });
});
