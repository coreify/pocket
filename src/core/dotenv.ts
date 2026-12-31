import { PocketError } from "./errors";
import type { Variables } from "../types";

const ASSIGNMENT =
  /^[^\S\r\n]*(?:export[^\S\r\n]+)?([A-Za-z_][\w.-]*)[^\S\r\n]*=[^\S\r\n]*('(?:\\'|[^'])*'|"(?:\\"|[^"])*"|`(?:\\`|[^`])*`|[^\r\n]*?)[^\S\r\n]*(?:#[^\r\n]*)?$/gm;
const NAME = /^[A-Za-z_][\w.-]*$/;
const PLAIN_VALUE = /^[\w@%+./:,=-]*$/;

function readValue(raw: string): string {
  const quote = raw[0];
  const quoted =
    raw.length > 1 &&
    (quote === "'" || quote === '"' || quote === "`") &&
    raw.endsWith(quote);
  if (!quoted) return raw;
  const inner = raw.slice(1, -1).replace(/\r\n?/g, "\n");
  return quote === '"'
    ? inner.replace(/\\n/g, "\n").replace(/\\r/g, "\r")
    : inner;
}

export function parseDotenv(content: string | Buffer): Variables {
  const text = content.toString().replace(/^\uFEFF/, "");
  return new Map(
    [...text.matchAll(ASSIGNMENT)].map((match) => [
      match[1]!,
      readValue(match[2]!)
    ])
  );
}

export function formatValue(value: string): string {
  if (PLAIN_VALUE.test(value)) return value;
  if (!value.includes("'")) return `'${value}'`;
  if (!value.includes('"') && !/\\[nr]/.test(value)) return `"${value}"`;
  if (!value.includes("`")) return `\`${value}\``;
  throw new PocketError(
    "This value uses every kind of quote, so it cannot be written to an env file."
  );
}

export function assertName(name: string): void {
  if (!NAME.test(name)) {
    throw new PocketError(
      `"${name}" is not a valid variable name.`,
      "Use letters, digits and underscores, like API_KEY."
    );
  }
}

export function setVariable(text: string, name: string, value: string): string {
  assertName(name);
  const line = `${name}=${formatValue(value)}`;
  const last = [...text.matchAll(ASSIGNMENT)]
    .filter((match) => match[1] === name)
    .at(-1);
  if (last) {
    return (
      text.slice(0, last.index) + line + text.slice(last.index + last[0].length)
    );
  }
  const newline = text.includes("\r\n") ? "\r\n" : "\n";
  const separator = text === "" || text.endsWith("\n") ? "" : newline;
  return `${text}${separator}${line}${newline}`;
}

export function unsetVariable(text: string, name: string): string {
  return [...text.matchAll(ASSIGNMENT)]
    .filter((match) => match[1] === name)
    .reverse()
    .reduce((result, match) => {
      const rest = result.slice(match.index + match[0].length);
      return result.slice(0, match.index) + rest.replace(/^\r?\n/, "");
    }, text);
}
