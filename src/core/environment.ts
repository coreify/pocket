import { parseDotenv } from "./dotenv";
import { PocketError } from "./errors";
import type { LocalFiles, Variables } from "../types";

export interface Selection {
  folder: string;
  environment: string | undefined;
  file: string | undefined;
  includeLocal: boolean;
}

function inFolder(folder: string, name: string): string {
  return folder ? `${folder}/${name}` : name;
}

function layerNames({ environment, includeLocal }: Selection): string[] {
  const names = [".env"];
  if (includeLocal) names.push(".env.local");
  if (environment) {
    names.push(`.env.${environment}`);
    if (includeLocal) names.push(`.env.${environment}.local`);
  }
  return names;
}

export function selectVariables(
  files: LocalFiles,
  selection: Selection
): { variables: Variables; paths: string[] } {
  const { folder, file } = selection;
  const candidates = file
    ? [[inFolder(folder, file)], [file]]
    : [
        layerNames(selection).map((name) => inFolder(folder, name)),
        layerNames(selection)
      ];
  const paths =
    candidates
      .map((names) => names.filter((name) => files.has(name)))
      .find((names) => names.length > 0) ?? [];
  if (paths.length === 0) {
    const known = [...files.keys()].join(", ");
    throw new PocketError(
      `No matching env file was found${file ? ` for ${file}` : ""}.`,
      known ? `Choose one with --file: ${known}` : "Create a .env file first."
    );
  }
  const variables: Variables = new Map(
    paths.flatMap((path) => [...parseDotenv(files.get(path)!)])
  );
  return { variables, paths };
}
