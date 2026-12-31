import { formatValue, parseDotenv } from "./dotenv";
import { PocketError } from "./errors";
import type { ExportFormat, Variables } from "../types";

const SHELL_NAME = /^[A-Za-z_]\w*$/;

export const EXPORT_FORMATS: ExportFormat[] = [
  "dotenv",
  "json",
  "shell",
  "docker",
  "yaml"
];

function toShell([name, value]: [string, string]): string {
  if (!SHELL_NAME.test(name)) {
    throw new PocketError(`${name} is not a valid shell variable name.`);
  }
  return `export ${name}='${value.replaceAll("'", "'\\''")}'`;
}

function toDocker([name, value]: [string, string]): string {
  if (/[\r\n]/.test(value)) {
    throw new PocketError(
      `${name} has more than one line, which Docker env files do not support.`
    );
  }
  return `${name}=${value}`;
}

function toYaml(variables: Variables, project: string): string {
  const name = project
    .toLowerCase()
    .split("/")
    .at(-1)!
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  const values = [...variables].map(
    ([key, value]) => `  ${JSON.stringify(key)}: ${JSON.stringify(value)}`
  );
  return [
    "apiVersion: v1",
    "kind: Secret",
    "metadata:",
    `  name: ${name || "app"}-env`,
    "type: Opaque",
    "stringData:",
    ...values
  ].join("\n");
}

export function exportVariables(
  variables: Variables,
  format: ExportFormat,
  project: string
): string {
  const entries = [...variables];
  switch (format) {
    case "dotenv":
      return entries
        .map(([name, value]) => `${name}=${formatValue(value)}`)
        .join("\n");
    case "json":
      return JSON.stringify(Object.fromEntries(entries), null, 2);
    case "shell":
      return entries.map(toShell).join("\n");
    case "docker":
      return entries.map(toDocker).join("\n");
    case "yaml":
      return toYaml(variables, project);
  }
}

export function extendExample(
  example: string,
  names: Iterable<string>
): { content: string; added: string[] } {
  const known = parseDotenv(example);
  const added = [...names].filter((name) => !known.has(name));
  const separator = example === "" || example.endsWith("\n") ? "" : "\n";
  const lines = added.map((name) => `${name}=\n`).join("");
  return { content: example + separator + lines, added };
}

export function generateTypes(names: Iterable<string>): string {
  const lines = [...names]
    .sort()
    .map((name) => `      ${JSON.stringify(name)}: string;`);
  return [
    "declare global {",
    "  namespace NodeJS {",
    "    interface ProcessEnv {",
    ...lines,
    "    }",
    "  }",
    "}",
    "",
    "export {};"
  ].join("\n");
}
