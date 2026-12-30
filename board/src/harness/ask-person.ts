/** Owner 30 Dec: what one person wants from another reached them as a decision, do it or not, and the answer went to the agent.
 * Now it reaches them as a message from the one who asked, and the answer stands in the same discussion. */
import { readFileSync } from "node:fs";
import path from "node:path";
import { installDir } from "../config.ts";
import { DecisionService } from "../decisions.ts";
import { askPerson } from "../forwards.ts";
import { changeNotices, mentioned, peopleOf } from "../notices.ts";
import { authorIn } from "../people.ts";
import { TeamAccounts } from "../team-accounts.ts";
import { forwardedFrom } from "./message-sender.ts";
import { projectChatFolder } from "./project-chats.ts";

type Started = {
  text?: string;
  by?: string;
  byOwner?: boolean;
  author?: string;
  ownerAccess?: boolean;
  source?: string;
  originTurn?: string;
};
/** The person whose message started this turn, from the saved turn and never from what the model says. Empty when it was no person. */
function askerOf(accounts: TeamAccounts, ray: string, turn: Started) {
  if (turn.source) return "";
  if (turn.by)
    return (
      accounts.list(ray).find((m) => authorIn(ray, m.id) === turn.author)?.id ??
      ""
    );
  const agent = forwardedFrom(turn.text);
  return turn.byOwner ||
    (turn.ownerAccess && (!agent || agent.endsWith("personal agent")))
    ? "owner"
    : "";
}

export function askTeammate(
  root: string,
  ray: string,
  chat: string,
  turnId: string,
  args: Record<string, unknown>,
) {
  const accounts = new TeamAccounts(installDir()),
    board = {
      dir: installDir(),
      root,
      accounts,
      decisions: new DecisionService(root),
    },
    saved = (id: string): Started =>
      JSON.parse(
        readFileSync(
          path.join(projectChatFolder(root, ray, chat), "turns", id + ".json"),
          "utf8",
        ),
      );
  let turn = saved(turnId);
  // A reply that broke off and goes on still answers the person who wrote the request.
  if (turn.originTurn) turn = saved(turn.originTurn);
  const from = askerOf(accounts, ray, turn),
    people = peopleOf(accounts, ray),
    wanted = String(args.to ?? "")
      .trim()
      .replace(/^@/, "")
      .toLowerCase(),
    named = mentioned(turn.text ?? "", people);
  if (
    from &&
    people.some(
      ({ id, name, handle }) =>
        named.has(id) && [name, handle].some((x) => x.toLowerCase() === wanted),
    )
  )
    throw Error(
      "NOT ASKED AGAIN: the message names " +
        args.to +
        " with an @, so it already stands in their notifications and opens this discussion. Put what helps them into your reply here.",
    );
  let to = "";
  try {
    to = askPerson(board, from, {
      ray,
      chat,
      turn: turnId,
      to: wanted,
      text: String(args.text ?? ""),
    }).to;
  } catch (error) {
    throw Error((error as Error).message.replace("NOT FORWARDED", "NOT ASKED"));
  }
  // Whoever asks is told of the answer, also when they had only answered a decision here before.
  if (from)
    changeNotices(board, from, {
      follow: { chat: ray + "/" + chat },
      on: true,
    });
  return (
    "Asked " +
    to +
    ". It stands in their notifications and opens this discussion. Their answer appears here" +
    (from ? ", and the person who asked is told." : ".") +
    " Say in your reply whom you asked and what, and do not ask it again as a decision."
  );
}
