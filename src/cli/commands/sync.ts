import { rememberProjectVault } from "../../core/config";
import {
  compareSnapshots,
  findStale,
  trackVariables
} from "../../core/insights";
import {
  findVersion,
  getHistory,
  getStatus,
  pull as pullFiles,
  push as pushFiles,
  readLatest,
  restore as restoreFiles
} from "../../core/sync";
import { listProjects } from "../../core/vault";
import { watchProject } from "../../core/watch";
import { readNumber } from "../arguments";
import {
  confirmOverwrite,
  openSession,
  openVault,
  requireArgument
} from "../context";
import {
  formatDate,
  printChanges,
  printJson,
  reportWritten,
  warnUnignored
} from "../output";
import type { Command, Context } from "../context";
import type { Session, VariableChange } from "../../types";

function rememberVault({ home, options }: Context, session: Session): void {
  if (options.vault) {
    rememberProjectVault(home, session.project.id, options.vault);
  }
}

export const push: Command = async (context) => {
  const { force, prune, note } = context.options;
  const session = await openSession(context);
  const result = await pushFiles(session, { force, prune, note });
  rememberVault(context, session);
  console.log(
    result.changes.length > 0
      ? `Saved version ${result.version} of ${session.project.id}`
      : `Nothing new to push. Version ${result.version} is current.`
  );
  printChanges(result.changes);
  if (result.kept.length > 0) {
    console.log(
      `Kept in your vault, though missing here: ${result.kept.join(", ")}`
    );
  }
  if (result.committed.length > 0) {
    console.warn(
      `Skipped because git tracks them: ${result.committed.join(", ")}`
    );
  }
  warnUnignored(session.project.root, result.paths);
};

export const pull: Command = async (context) => {
  const session = await openSession(context);
  const result = await pullFiles(session, context.options.force, (paths) =>
    confirmOverwrite(context, paths)
  );
  rememberVault(context, session);
  reportWritten(session, result, "Pulled");
};

export const watch: Command = async (context) => {
  const seconds = readNumber(context.options.interval, "--interval", 0.1);
  const session = await openSession(context);
  const stop = new AbortController();
  process.once("SIGINT", () => stop.abort());
  process.once("SIGTERM", () => stop.abort());
  console.log(`Watching ${session.project.id}. Press Ctrl+C to stop.`);
  await watchProject(
    session,
    seconds * 1000,
    {
      pushed: (version, paths) =>
        console.log(`Saved version ${version}: ${paths.join(", ")}`),
      pulled: (version, paths) =>
        console.log(`Pulled version ${version}: ${paths.join(", ")}`),
      problem: (message) => console.warn(`Waiting: ${message}`)
    },
    stop.signal
  );
};

export const status: Command = async (context) => {
  const session = await openSession(context);
  const { latest, changes, behind, committed } = await getStatus(session);
  if (context.options.json) {
    printJson({
      project: session.project.id,
      vault: session.vault.name,
      version: latest?.ref.version ?? null,
      behind,
      changes
    });
    return;
  }
  const saved = latest
    ? `version ${latest.ref.version} from ${latest.snapshot.device}, ${formatDate(latest.snapshot.createdAt)}`
    : "nothing yet";
  console.log(`Project  ${session.project.id}`);
  console.log(
    `Vault    ${session.vault.name}, ${session.vault.store.location}`
  );
  console.log(`Saved    ${saved}`);
  if (committed.length > 0) {
    console.log(`Skipped  ${committed.join(", ")} (tracked by git)`);
  }
  if (changes.length === 0) {
    console.log(
      latest ? "\nEverything matches." : "\nNo env files found here."
    );
    return;
  }
  console.log("\nThis folder compared with the saved version:");
  printChanges(changes);
  if (behind) {
    console.log(
      '\nThe saved version is newer than your last sync. Run "pocket pull".'
    );
  }
};

export const list: Command = async (context) => {
  const { projects, unreadable } = await listProjects(await openVault(context));
  const rows = projects.map(({ project, version, createdAt, device }) => ({
    project,
    version,
    createdAt,
    device
  }));
  if (context.options.json) {
    printJson(rows);
    return;
  }
  if (rows.length === 0) console.log("No projects saved yet.");
  for (const row of rows) {
    console.log(
      `${row.project}  version ${row.version}, ${formatDate(row.createdAt)}, ${row.device}`
    );
  }
  if (unreadable > 0) {
    console.warn(
      `Warning: ${unreadable} saved ${unreadable === 1 ? "project" : "projects"} could not be read.`
    );
  }
};

function printVariableChanges(changes: VariableChange[]): void {
  for (const change of changes) {
    console.log(
      `${String(change.version).padEnd(4)}  ${formatDate(change.createdAt)}  ${change.device}  ${change.kind} ${change.name} in ${change.path}`
    );
  }
}

export const history: Command = async (context) => {
  const entries = await getHistory(await openSession(context));
  const [name] = context.args;
  if (name) {
    const changes = trackVariables(entries)
      .filter((change) => change.name === name)
      .reverse();
    if (context.options.json) printJson(changes);
    else if (changes.length === 0) console.log(`${name} was never saved.`);
    else printVariableChanges(changes);
    return;
  }
  if (context.options.json) {
    printJson(
      entries.map(({ id, version, snapshot }) => ({
        id,
        version,
        createdAt: snapshot?.createdAt ?? null,
        device: snapshot?.device ?? null,
        note: snapshot?.note ?? null,
        files: snapshot?.files.map((file) => file.path) ?? null
      }))
    );
    return;
  }
  for (const { id, version, snapshot } of entries) {
    const shared =
      entries.filter((entry) => entry.version === version).length > 1;
    const label = (shared ? id : String(version)).padEnd(4);
    if (!snapshot) {
      console.log(`${label}  unreadable`);
      continue;
    }
    const paths = snapshot.files.map((file) => file.path).join(", ");
    const note = snapshot.note ? `  "${snapshot.note}"` : "";
    console.log(
      `${label}  ${formatDate(snapshot.createdAt)}  ${snapshot.device}  ${paths}${note}`
    );
  }
};

export const diff: Command = async (context) => {
  const from = requireArgument(
    context,
    "Say which version to compare.",
    "pocket diff 3"
  );
  const session = await openSession(context);
  const older = await findVersion(session, from);
  const wanted = context.args[1];
  const newer = wanted
    ? (await findVersion(session, wanted)).snapshot
    : (await readLatest(session))!.snapshot;
  const changes = compareSnapshots(older.snapshot, newer);
  console.log(`Version ${older.ref.version} to version ${newer.version}:`);
  if (changes.length === 0) console.log("  no differences");
  printChanges(changes);
};

export const restore: Command = async (context) => {
  const wanted = requireArgument(
    context,
    "Say which version to restore.",
    "pocket restore 3"
  );
  const session = await openSession(context);
  const result = await restoreFiles(session, wanted, (paths) =>
    confirmOverwrite(context, paths)
  );
  reportWritten(session, result, "Restored");
  if (result && result.written.length > 0) {
    console.log(
      'Run "pocket push" to make this the current version on your other devices.'
    );
  }
};

export const stale: Command = async (context) => {
  const days = readNumber(context.options.days, "--days", 0);
  const entries = await getHistory(await openSession(context));
  const changes = findStale(entries, days);
  if (context.options.json) printJson(changes);
  else if (changes.length === 0) {
    console.log(`Every variable changed in the last ${days} days.`);
  } else {
    console.log(`Not changed for ${days} days or more:`);
    printVariableChanges(changes);
  }
};
