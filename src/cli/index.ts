#!/usr/bin/env node
import * as prompts from "@clack/prompts";
import { pocketHome } from "../core/config";
import { PocketError } from "../core/errors";
import { POCKET_FAILURE } from "../core/run";
import { version } from "../../package.json";
import { assertOptions, isCommand, readArguments } from "./arguments";
import * as checks from "./commands/checks";
import * as manage from "./commands/manage";
import * as sharing from "./commands/share";
import * as sync from "./commands/sync";
import * as values from "./commands/values";
import { Cancelled } from "./context";
import { HELP } from "./help";
import { chooseCommand } from "./menu";
import { setup } from "./setup";
import type { CommandName } from "./arguments";
import type { Command, Context } from "./context";

const COMMANDS: Record<CommandName, Command> = {
  setup,
  push: sync.push,
  pull: sync.pull,
  watch: sync.watch,
  status: sync.status,
  list: sync.list,
  history: sync.history,
  diff: sync.diff,
  restore: sync.restore,
  stale: sync.stale,
  run: values.run,
  get: values.get,
  set: values.set,
  unset: values.unset,
  use: values.use,
  export: values.exportCommand,
  deploy: values.deploy,
  share: sharing.share,
  accept: sharing.accept,
  id: sharing.id,
  check: checks.check,
  example: checks.example,
  types: checks.types,
  scan: checks.scan,
  hook: checks.hook,
  doctor: checks.doctor,
  init: manage.init,
  rename: manage.rename,
  forget: manage.forget,
  vaults: manage.vaults,
  disconnect: manage.disconnect,
  move: manage.move,
  rotate: manage.rotate,
  "recovery-key": manage.recoveryKey,
  help: async () => console.log(HELP)
};

async function main(): Promise<number | void> {
  const parsed = readArguments(process.argv.slice(2));
  const context: Context = {
    ...parsed,
    home: pocketHome(),
    cwd: process.cwd(),
    interactive: Boolean(process.stdin.isTTY && process.stdout.isTTY)
  };
  if (parsed.options.version) {
    console.log(version);
    return;
  }
  if (parsed.options.help || (!parsed.command && !context.interactive)) {
    console.log(HELP);
    return;
  }
  const name = parsed.command ?? (await chooseCommand(context));
  if (!isCommand(name)) {
    throw new PocketError(
      `"${name}" is not a pocket command.`,
      'Run "pocket --help" to see them all.'
    );
  }
  assertOptions(name, parsed.given);
  return COMMANDS[name](context);
}

try {
  process.exitCode = (await main()) ?? 0;
} catch (error) {
  if (error instanceof Cancelled) {
    prompts.cancel("Cancelled.");
  } else if (error instanceof PocketError) {
    console.error(error.message);
    if (error.hint) console.error(error.hint);
  } else {
    console.error(`Unexpected error: ${(error as Error).message}`);
  }
  process.exitCode = process.argv[2] === "run" ? POCKET_FAILURE : 1;
}
