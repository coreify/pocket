import * as prompts from "@clack/prompts";
import { readConfig } from "../core/config";
import { getStatus } from "../core/sync";
import { answered, openSession } from "./context";
import type { Context } from "./context";

async function describeProject(context: Context): Promise<string> {
  try {
    const session = await openSession(context);
    const { latest, changes, behind } = await getStatus(session);
    const { id } = session.project;
    if (!latest) return `${id} is not saved yet`;
    if (changes.length === 0)
      return `${id} matches version ${latest.ref.version}`;
    return behind
      ? `${id} has a newer saved version`
      : `${id} has changes to push`;
  } catch (error) {
    return (error as Error).message;
  }
}

export async function chooseCommand(context: Context): Promise<string> {
  if (!readConfig(context.home)) return "setup";
  prompts.intro("pocket");
  prompts.log.info(await describeProject(context));
  return answered(
    await prompts.select({
      message: "What do you want to do?",
      options: [
        { value: "pull", label: "Pull", hint: "bring saved env files here" },
        { value: "push", label: "Push", hint: "save this folder's env files" },
        { value: "status", label: "Status", hint: "see what differs" },
        { value: "history", label: "History", hint: "list saved versions" },
        { value: "watch", label: "Watch", hint: "sync while you work" },
        { value: "share", label: "Share", hint: "make a file for a friend" },
        { value: "doctor", label: "Doctor", hint: "look for problems" },
        { value: "list", label: "Projects", hint: "list everything saved" },
        { value: "help", label: "Help", hint: "see every command" }
      ]
    })
  );
}
