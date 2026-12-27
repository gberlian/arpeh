/** Which login a private conversation folder belongs to. Kept apart so that the subscription code can ask it too. */
import { createHash } from "node:crypto";
import { installDir } from "../config.ts";
import { TeamAccounts } from "../team-accounts.ts";

/** The folder of one person's conversation; a teammate's login ID never appears in it. */
export const personFolder = (person: string) =>
  person === "owner"
    ? person
    : "p-" +
      createHash("sha256")
        .update("personal-agent:" + person)
        .digest("hex")
        .slice(0, 24);
const TEAMMATE = /^p-[a-f0-9]{24}$/;
export const loginOf = (folder: string) =>
  TEAMMATE.test(folder)
    ? new TeamAccounts(installDir())
        .all()
        .find((account) => personFolder(account.id) === folder)
    : undefined;
/** A teammate's personal agent answers on the AI subscriptions of their own workspace, under the same limits. */
export function payingWorkspace(name: string): string;
export function payingWorkspace(name?: string): string | undefined;
export function payingWorkspace(name?: string) {
  return (name && loginOf(name)?.workspace) || name;
}
