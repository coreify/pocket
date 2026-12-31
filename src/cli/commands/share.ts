import { existsSync, readFileSync } from "node:fs";
import { hostname } from "node:os";
import { basename, resolve } from "node:path";
import * as prompts from "@clack/prompts";
import { parseDotenv } from "../../core/dotenv";
import { PocketError } from "../../core/errors";
import { writeOnce } from "../../core/files";
import { loadShareIdentity } from "../../core/key-store";
import {
  findNamedFolder,
  findProject,
  locateRoot,
  readLocalFiles,
  readTarget,
  writeTargets
} from "../../core/project";
import {
  assertRecipient,
  createBundle,
  createPassphrase,
  getShareId,
  needsPassphrase,
  openBundle,
  sealBundle
} from "../../core/share";
import {
  confirmAction,
  confirmOverwrite,
  readPrivately,
  requireArgument
} from "../context";
import { formatDate, warnUnignored } from "../output";
import type { Command } from "../context";
import type { LocalFiles } from "../../types";

export const id: Command = async ({ home }) => {
  console.log(await getShareId(await loadShareIdentity(home)));
};

export const share: Command = async (context) => {
  const [recipient] = context.args;
  if (recipient) assertRecipient(recipient);
  const { file, note, out } = context.options;
  const project = findNamedFolder(context.cwd);
  const { files } = readLocalFiles(project.root);
  const chosen: LocalFiles = file
    ? new Map([...files].filter(([path]) => path === file))
    : files;
  if (chosen.size === 0) {
    throw new PocketError(
      file ? `${file} is not here.` : "There are no env files to share here.",
      files.size > 0
        ? `Choose from: ${[...files.keys()].join(", ")}`
        : undefined
    );
  }
  const name = basename(project.id).replace(/[^\w.-]+/g, "-") || "project";
  const target = resolve(context.cwd, out ?? `${name}.pocket-share`);
  if (existsSync(target)) {
    throw new PocketError(
      `${target} already exists.`,
      "Delete it, or choose another place with --out."
    );
  }
  const passphrase = createPassphrase();
  const bundle = createBundle(project.id, hostname(), note, chosen);
  writeOnce(
    target,
    await sealBundle(bundle, recipient ? { recipient } : { passphrase })
  );
  console.log(`Shared ${[...chosen.keys()].join(", ")} in ${target}`);
  if (recipient) {
    console.log("Only the owner of that sharing id can open it.");
  } else {
    console.log(`Passphrase: ${passphrase}`);
    console.log("Send the file one way and the passphrase another way.");
  }
  console.log(`They run: npx @coreify/pocket accept ${basename(target)}`);
};

function assertSameProject(cwd: string, project: string): string | undefined {
  try {
    const current = findProject(cwd).id;
    return current === project ? undefined : current;
  } catch {
    return undefined;
  }
}

export const accept: Command = async (context) => {
  const path = requireArgument(
    context,
    "Say which file to open.",
    "pocket accept app.pocket-share"
  );
  const target = resolve(context.cwd, path);
  if (!existsSync(target)) throw new PocketError(`${target} does not exist.`);
  const sealed = readFileSync(target, "utf8");
  const bundle = await openBundle(
    sealed,
    needsPassphrase(sealed)
      ? { passphrase: await readPrivately(context, "Passphrase") }
      : { identity: await loadShareIdentity(context.home) }
  );
  const root = locateRoot(context.cwd);
  const files: LocalFiles = new Map(
    bundle.files.map((file) => [file.path, Buffer.from(file.content, "base64")])
  );
  console.log(
    `${bundle.project}, shared from ${bundle.from} on ${formatDate(bundle.createdAt)}${bundle.note ? `: "${bundle.note}"` : ""}`
  );
  for (const [file, content] of files) {
    console.log(`  ${file}  ${[...parseDotenv(content).keys()].join(" ")}`);
  }
  const other = assertSameProject(context.cwd, bundle.project);
  if (other) {
    prompts.log.warn(`This folder is ${other}, a different project.`);
  }
  await confirmAction(context, `Write these files to ${root}?`);
  const replaced = [...files]
    .filter(([file, content]) => {
      const current = readTarget(root, file);
      return current !== undefined && !current.equals(content);
    })
    .map(([file]) => file);
  if (replaced.length > 0 && !(await confirmOverwrite(context, replaced))) {
    return;
  }
  writeTargets(root, files);
  console.log(`Wrote ${[...files.keys()].join(", ")}`);
  warnUnignored(root, [...files.keys()]);
};
