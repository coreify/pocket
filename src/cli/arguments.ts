import { parseArgs } from "node:util";
import { PocketError } from "../core/errors";

const OPTIONS = {
  note: { type: "string", short: "m", default: "" },
  force: { type: "boolean", short: "f", default: false },
  yes: { type: "boolean", short: "y", default: false },
  env: { type: "string", short: "e" },
  file: { type: "string" },
  local: { type: "boolean", default: false },
  vault: { type: "string" },
  storage: { type: "string" },
  new: { type: "boolean", default: false },
  prune: { type: "boolean", default: false },
  keep: { type: "string" },
  days: { type: "string", default: "90" },
  format: { type: "string", default: "dotenv" },
  out: { type: "string" },
  only: { type: "string" },
  offline: { type: "boolean", default: false },
  saved: { type: "boolean", default: false },
  delete: { type: "boolean", default: false },
  mask: { type: "boolean", default: false },
  staged: { type: "boolean", default: false },
  interval: { type: "string", default: "3" },
  json: { type: "boolean", default: false },
  help: { type: "boolean", short: "h", default: false },
  version: { type: "boolean", short: "v", default: false }
} as const;

type OptionName = keyof typeof OPTIONS;

const EVERYWHERE: OptionName[] = ["help", "version", "yes"];
const VARIABLES = ["env", "file", "local", "offline", "vault"] as const;
const ONE_FILE = ["env", "file", "saved", "vault"] as const;

const COMMAND_OPTIONS = {
  setup: ["storage", "new", "vault"],
  push: ["note", "force", "prune", "vault"],
  pull: ["force", "vault"],
  watch: ["interval", "vault"],
  status: ["json", "vault"],
  list: ["json", "vault"],
  history: ["json", "vault"],
  diff: ["vault"],
  restore: ["force", "vault"],
  stale: ["days", "json", "vault"],
  run: [...VARIABLES, "only", "mask"],
  get: ONE_FILE,
  set: [...ONE_FILE, "note"],
  unset: [...ONE_FILE, "note"],
  use: ["force", "vault"],
  export: [...VARIABLES, "format"],
  deploy: [...VARIABLES, "only"],
  share: ["file", "note", "out"],
  accept: ["force"],
  id: [],
  check: ["env", "file"],
  example: [],
  types: [],
  scan: ["staged", "vault"],
  hook: [],
  doctor: ["vault"],
  init: [],
  rename: ["vault"],
  forget: ["keep", "vault"],
  vaults: [],
  disconnect: ["delete", "vault"],
  move: ["new", "vault"],
  rotate: ["vault"],
  "recovery-key": ["vault"],
  help: []
} satisfies Record<string, readonly OptionName[]>;

export type CommandName = keyof typeof COMMAND_OPTIONS;

function parse(args: string[]) {
  return parseArgs({
    args,
    allowPositionals: true,
    options: OPTIONS,
    tokens: true
  });
}

type Options = ReturnType<typeof parse>["values"];

export interface Arguments {
  options: Options;
  given: OptionName[];
  command: string | undefined;
  args: string[];
  rest: string[];
}

export function readArguments(argv: string[]): Arguments {
  const separator = argv.indexOf("--");
  const own = separator < 0 ? argv : argv.slice(0, separator);
  try {
    const { values, positionals, tokens } = parse(own);
    return {
      options: values,
      given: tokens.flatMap((token) =>
        token.kind === "option" ? [token.name] : []
      ),
      command: positionals[0],
      args: positionals.slice(1),
      rest: separator < 0 ? [] : argv.slice(separator + 1)
    };
  } catch (error) {
    const [message = ""] = (error as Error).message.split(". ");
    throw new PocketError(message, 'Run "pocket --help" to see every option.');
  }
}

export function isCommand(name: string): name is CommandName {
  return Object.hasOwn(COMMAND_OPTIONS, name);
}

export function assertOptions(command: CommandName, given: OptionName[]): void {
  const allowed: readonly OptionName[] = COMMAND_OPTIONS[command];
  const unused = given.find(
    (name) => !allowed.includes(name) && !EVERYWHERE.includes(name)
  );
  if (unused) {
    throw new PocketError(
      `"pocket ${command}" does not use --${unused}.`,
      'Run "pocket --help" to see what each option is for.'
    );
  }
}

export function readNumber(
  value: string,
  option: string,
  minimum: number
): number {
  const number = Number(value);
  if (!Number.isFinite(number) || value.trim() === "" || number < minimum) {
    throw new PocketError(`${option} must be a number of at least ${minimum}.`);
  }
  return number;
}
