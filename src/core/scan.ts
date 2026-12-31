import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { parseDotenv } from "./dotenv";
import { PocketError } from "./errors";
import { git } from "./project";
import type { Leak, LocalFiles } from "../types";

const MAX_BYTES = 2 * 1024 * 1024;
const MIN_SECRET_LENGTH = 12;
const PUBLIC_NAME =
  /^(NEXT_PUBLIC|VITE|PUBLIC|REACT_APP|EXPO_PUBLIC|NUXT_PUBLIC|GATSBY)_/;
const PLAIN_ADDRESS = /^(https?|wss?):\/\/[^@\s?]*$/;
const EXAMPLE_NAME = /(^|\/)\.env\.(example|sample|template)$/;
const KNOWN_TOKENS: [string, RegExp][] = [
  ["Private key", /-----BEGIN (?:[A-Z]+ )?PRIVATE KEY-----/],
  ["AWS access key", /\bAKIA[0-9A-Z]{16}\b/],
  ["GitHub token", /\b(?:gh[pousr]_[A-Za-z0-9]{36}|github_pat_\w{60,})/],
  ["GitLab token", /\bglpat-[\w-]{20,}/],
  ["Google API key", /\bAIza[\w-]{35}/],
  ["npm token", /\bnpm_[A-Za-z0-9]{36}\b/],
  ["Slack token", /\bxox[abprs]-[\w-]{10,}/],
  ["Stripe live key", /\b[rs]k_live_[A-Za-z0-9]{16,}/],
  ["pocket recovery key", /\bPOCKET(?:-[0-9A-Z]{4}){9}\b/]
];

function collectSecrets(sources: LocalFiles[]): Map<string, string> {
  const secrets = new Map<string, string>();
  for (const content of sources.flatMap((files) => [...files.values()])) {
    for (const [name, value] of parseDotenv(content)) {
      const secret =
        value.length >= MIN_SECRET_LENGTH &&
        !PUBLIC_NAME.test(name) &&
        !PLAIN_ADDRESS.test(value);
      if (secret) secrets.set(value, name);
    }
  }
  return secrets;
}

function readStaged(root: string, path: string): string | undefined {
  return git(root, ["show", `:${path}`]);
}

function readWorking(root: string, path: string): string | undefined {
  try {
    const target = join(root, path);
    return statSync(target).size > MAX_BYTES
      ? undefined
      : readFileSync(target, "utf8");
  } catch {
    return undefined;
  }
}

function lineOf(content: string, index: number): number {
  return content.slice(0, index).split("\n").length;
}

export function findLeaks(
  path: string,
  content: string,
  secrets: Map<string, string>
): Leak[] {
  const values = [...secrets].flatMap(([value, name]) => {
    const index = content.indexOf(value);
    return index < 0 ? [] : [{ path, line: lineOf(content, index), name }];
  });
  const tokens = KNOWN_TOKENS.flatMap(([name, pattern]) => {
    const match = pattern.exec(content);
    return match ? [{ path, line: lineOf(content, match.index), name }] : [];
  });
  const lines = new Set(values.map((leak) => leak.line));
  return [...values, ...tokens.filter((leak) => !lines.has(leak.line))];
}

export function scanProject(
  root: string,
  sources: LocalFiles[],
  stagedOnly: boolean
): { leaks: Leak[]; scanned: number } {
  const listing = stagedOnly
    ? git(root, ["diff", "--cached", "--name-only", "-z", "--diff-filter=ACMR"])
    : git(root, ["ls-files", "-z"]);
  if (listing === undefined) {
    throw new PocketError("pocket scan works inside a git repository.");
  }
  const secrets = collectSecrets(sources);
  const paths = listing
    .split("\0")
    .filter((path) => path && !EXAMPLE_NAME.test(path));
  const leaks = paths.flatMap((path) => {
    const content = stagedOnly
      ? readStaged(root, path)
      : readWorking(root, path);
    if (!content || content.length > MAX_BYTES || content.includes("\0")) {
      return [];
    }
    return findLeaks(path, content, secrets);
  });
  return { leaks, scanned: paths.length };
}
