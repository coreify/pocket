import { PocketError, StorageError } from "./errors";
import { runProcess } from "./process";
import { mapLimited } from "./run-limited";
import type { DeployTarget, Variables } from "../types";

const PARALLEL_WRITES = 4;

export const DEPLOY_TARGETS = {
  vercel: {
    label: "Vercel",
    command: "vercel",
    blockedPrefix: /^VERCEL(_|$)/,
    needsEnvironment: true
  },
  github: {
    label: "GitHub Actions",
    command: "gh",
    blockedPrefix: /^GITHUB_/i,
    needsEnvironment: false
  },
  cloudflare: {
    label: "Cloudflare Workers",
    command: "wrangler",
    blockedPrefix: undefined,
    needsEnvironment: false
  }
} satisfies Record<string, DeployTarget>;

export type DeployTargetName = keyof typeof DEPLOY_TARGETS;

export function findTarget(name: string | undefined): DeployTargetName {
  if (name && Object.hasOwn(DEPLOY_TARGETS, name)) {
    return name as DeployTargetName;
  }
  throw new PocketError(
    name ? `pocket cannot deploy to "${name}".` : "Say where to deploy.",
    `Choose one of: ${Object.keys(DEPLOY_TARGETS).join(", ")}`
  );
}

export function splitDeployable(
  target: DeployTargetName,
  variables: Variables
): { ready: Variables; skipped: string[] } {
  const { blockedPrefix }: DeployTarget = DEPLOY_TARGETS[target];
  const blocked = (name: string, value: string) =>
    value === "" || (blockedPrefix?.test(name) ?? false);
  const entries = [...variables];
  return {
    ready: new Map(entries.filter(([name, value]) => !blocked(name, value))),
    skipped: entries
      .filter(([name, value]) => blocked(name, value))
      .map(([name]) => name)
  };
}

function vercelArgs(name: string, environment: string): string[] {
  const visibility =
    environment === "development" ? "--no-sensitive" : "--sensitive";
  return [
    "env",
    "add",
    name,
    "--environment",
    environment,
    "--force",
    "--yes",
    visibility
  ];
}

function hideValue(text: string, value: string): string {
  return value ? text.replaceAll(value, "[hidden]") : text;
}

async function sendInput(
  command: string,
  args: string[],
  cwd: string,
  input: string
): Promise<{ code: number; stderr: string }> {
  try {
    return await runProcess(command, args, { cwd, input });
  } catch (error) {
    if (!(error instanceof StorageError)) throw error;
    return { code: 1, stderr: error.message };
  }
}

async function sendOne(
  command: string,
  args: string[],
  cwd: string,
  value: string
): Promise<string | undefined> {
  const result = await sendInput(command, args, cwd, value);
  if (result.code === 0) return undefined;
  const lines = result.stderr.trim().split("\n");
  return hideValue(lines.at(-1) || `exit code ${result.code}`, value);
}

export async function deployVariables(
  target: DeployTargetName,
  variables: Variables,
  environment: string | undefined,
  cwd: string
): Promise<{ sent: string[]; failed: { name: string; reason: string }[] }> {
  const { command } = DEPLOY_TARGETS[target];
  const names = [...variables.keys()];

  if (target === "cloudflare") {
    const args = ["secret", "bulk"];
    if (environment) args.push("--env", environment);
    const input = JSON.stringify(Object.fromEntries(variables));
    const result = await sendInput(command, args, cwd, input);
    if (result.code === 0) return { sent: names, failed: [] };
    const reason = [...variables.values()].reduce(
      hideValue,
      result.stderr.trim().split("\n").at(-1) || `exit code ${result.code}`
    );
    return { sent: [], failed: names.map((name) => ({ name, reason })) };
  }

  const results = await mapLimited(
    [...variables],
    PARALLEL_WRITES,
    async ([name, value]) => {
      const args =
        target === "vercel"
          ? vercelArgs(name, environment!)
          : [
              "secret",
              "set",
              name,
              ...(environment ? ["--env", environment] : [])
            ];
      return { name, reason: await sendOne(command, args, cwd, value) };
    }
  );
  return {
    sent: results
      .filter((result) => result.reason === undefined)
      .map((result) => result.name),
    failed: results.flatMap(({ name, reason }) =>
      reason === undefined ? [] : [{ name, reason }]
    )
  };
}
