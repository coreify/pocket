import * as prompts from "@clack/prompts";
import { PocketError, StorageError } from "../core/errors";
import { GIT_PREFIX } from "../core/git-store";
import { runProcess } from "../core/process";
import { resolveStorage } from "../core/storage";
import { answered, Cancelled } from "./context";
import type { Context } from "./context";

const DEFAULT_REPOSITORY = "pocket-vault";
const REPOSITORY = /^[\w-][\w.-]*\/[\w-][\w.-]*$/;

async function gh(...args: string[]): Promise<string | undefined> {
  try {
    const { code, stdout } = await runProcess("gh", args);
    return code === 0 ? stdout.toString().trim() : undefined;
  } catch (error) {
    if (error instanceof StorageError) throw error;
    return undefined;
  }
}

async function findOwnRepository(vault: string): Promise<string> {
  const login = await gh("api", "user", "--jq", ".login");
  if (!login) {
    throw new PocketError(
      "Pocket could not find your GitHub account.",
      'Install the GitHub CLI from https://cli.github.com and run "gh auth login".'
    );
  }
  const suffix = vault === "personal" ? "" : `-${vault}`;
  return `${login}/${DEFAULT_REPOSITORY}${suffix}`;
}

async function createRepository(
  context: Context,
  repository: string
): Promise<void> {
  if (!context.interactive && !context.options.new) {
    throw new PocketError(
      `There is no repository named ${repository}.`,
      "Use --new on your first device."
    );
  }
  if (context.interactive) {
    const agreed = answered(
      await prompts.confirm({
        message: `Create the private repository ${repository}?`
      })
    );
    if (!agreed) throw new Cancelled();
  }
  const created = await gh(
    ...["repo", "create", repository, "--private"],
    ...["--description", "Encrypted env files, managed by Pocket"]
  );
  if (created === undefined) {
    throw new PocketError(
      `GitHub did not create ${repository}.`,
      'Run "gh auth status" to check your sign-in.'
    );
  }
  context.options.new = true;
}

export async function chooseLocation(
  context: Context,
  input: string,
  vault: string
): Promise<string> {
  const wanted = input.trim();
  if (wanted !== "github" && !wanted.startsWith("github:")) {
    return resolveStorage(wanted);
  }
  const named = wanted.slice("github:".length);
  const repository = named || (await findOwnRepository(vault));
  if (!REPOSITORY.test(repository)) {
    throw new PocketError(
      `"${repository}" is not a GitHub repository.`,
      "Write it as github:owner/name."
    );
  }
  const isPrivate = await gh(
    ...["repo", "view", repository, "--json", "isPrivate"],
    ...["--jq", ".isPrivate"]
  );
  if (isPrivate === "false") {
    throw new PocketError(
      `${repository} is public.`,
      "Make it private first, or use another repository."
    );
  }
  if (isPrivate === undefined && !named) {
    await createRepository(context, repository);
  }
  return `${GIT_PREFIX}https://github.com/${repository}.git`;
}
