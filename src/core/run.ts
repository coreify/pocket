import { StringDecoder } from "node:string_decoder";
import { constants } from "node:os";
import { spawn } from "cross-spawn";
import type { Variables } from "../types";

const MIN_MASKED_LENGTH = 6;
const NOT_FOUND = 127;
const START_FAILURES: Record<string, number> = {
  ENOENT: NOT_FOUND,
  EACCES: 126
};
export const POCKET_FAILURE = 125;

export interface Masker {
  write(text: string): string;
  end(): string;
}

function pendingLength(text: string, secrets: string[]): number {
  const longest = Math.max(0, ...secrets.map((secret) => secret.length - 1));
  for (let length = Math.min(longest, text.length); length > 0; length--) {
    const tail = text.slice(-length);
    const partial = secrets.some(
      (secret) => secret.length > length && secret.startsWith(tail)
    );
    if (partial) return length;
  }
  return 0;
}

export function createMasker(values: Iterable<string>): Masker {
  const secrets = [...new Set(values)]
    .filter((value) => value.length >= MIN_MASKED_LENGTH)
    .sort((left, right) => right.length - left.length);
  let buffer = "";
  const mask = (text: string) =>
    secrets.reduce((result, secret) => result.replaceAll(secret, "****"), text);
  return {
    write(text) {
      buffer = mask(buffer + text);
      const keep = pendingLength(buffer, secrets);
      const ready = buffer.slice(0, buffer.length - keep);
      buffer = buffer.slice(buffer.length - keep);
      return ready;
    },
    end() {
      const rest = buffer;
      buffer = "";
      return rest;
    }
  };
}

function pipeMasked(
  source: NodeJS.ReadableStream,
  target: NodeJS.WritableStream,
  values: Iterable<string>
): void {
  const decoder = new StringDecoder("utf8");
  const masker = createMasker(values);
  source.on("data", (chunk: Buffer) => {
    target.write(masker.write(decoder.write(chunk)));
  });
  source.on("end", () => {
    target.write(masker.write(decoder.end()) + masker.end());
  });
}

export function runCommand(
  command: string[],
  variables: Variables,
  masked: boolean
): Promise<number> {
  const [program, ...args] = command;
  const environment = { ...Object.fromEntries(variables), ...process.env };
  delete environment.POCKET_RECOVERY_KEY;
  return new Promise((resolve, reject) => {
    const child = spawn(program!, args, {
      env: environment,
      stdio: masked ? ["inherit", "pipe", "pipe"] : "inherit"
    });
    if (child.stdout)
      pipeMasked(child.stdout, process.stdout, variables.values());
    if (child.stderr)
      pipeMasked(child.stderr, process.stderr, variables.values());
    const forward = (signal: NodeJS.Signals) => child.kill(signal);
    process.on("SIGTERM", forward);
    process.on("SIGHUP", forward);
    process.on("SIGINT", () => undefined);
    child.on("error", (error: NodeJS.ErrnoException) => {
      const code = START_FAILURES[error.code ?? ""];
      if (code === undefined) return reject(error);
      console.error(
        code === NOT_FOUND
          ? `The command "${program}" was not found.`
          : `The command "${program}" could not be started.`
      );
      resolve(code);
    });
    child.on("close", (code, signal) =>
      resolve(code ?? 128 + (signal ? constants.signals[signal] : 0))
    );
  });
}
