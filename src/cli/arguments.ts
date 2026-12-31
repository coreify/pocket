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

function parse(args: string[]) {
  return parseArgs({ args, allowPositionals: true, options: OPTIONS });
}

export type Options = ReturnType<typeof parse>["values"];

export interface Arguments {
  options: Options;
  command: string | undefined;
  args: string[];
  rest: string[];
}

export function readArguments(argv: string[]): Arguments {
  const separator = argv.indexOf("--");
  const own = separator < 0 ? argv : argv.slice(0, separator);
  try {
    const { values, positionals } = parse(own);
    return {
      options: values,
      command: positionals[0],
      args: positionals.slice(1),
      rest: separator < 0 ? [] : argv.slice(separator + 1)
    };
  } catch (error) {
    const [message = ""] = (error as Error).message.split(". ");
    throw new PocketError(message, 'Run "pocket --help" to see every option.');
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
