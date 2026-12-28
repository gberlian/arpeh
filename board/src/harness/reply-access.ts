/** Which replies of other chats the writer of a message may show, and which addresses mean this board. */
import { installDir, settings } from "../config.ts";
import { authorIn } from "../people.ts";
import { settleReplies } from "../reply-embeds.ts";
import { sameBoard } from "../session-chat-render.ts";
import { TeamAccounts } from "../team-accounts.ts";
import { isPersonal, opens } from "./personal-agent.ts";

type Writer = { by?: string; author?: string };

/** The folder of the workspaces and what this writer's login opens at this moment. */
export function replyReader(root: string, ray: string, writer: Writer) {
  if (isPersonal(root)) {
    const mine = opens(ray);
    return {
      root: settings().root,
      mayRead: (name: string) => mine.includes(name),
    };
  }
  let mine: string[] | undefined;
  if (writer.author) {
    const account = new TeamAccounts(installDir())
      .all()
      .find((item) => authorIn(ray, item.id) === writer.author);
    mine =
      account && !account.projectId
        ? [account.workspace, ...(account.also ?? [])]
        : [];
  } else if (writer.by) mine = [ray];
  return { root, mayRead: (name: string) => !mine || mine.includes(name) };
}

const own = (board: string, page?: string) =>
  URL.canParse(board) &&
  [page, "http://localhost:" + settings().port].some(
    (at) => !!at && sameBoard(new URL(board), new URL(at)),
  );

/** The text as it is stored. `page` is the address a person wrote it at; only there a bare message link becomes a shown reply. */
export function settledText(
  root: string,
  ray: string,
  text: string,
  writer: Writer,
  page?: string,
) {
  if (!text.includes("#turn-")) return text;
  const reader = replyReader(root, ray, writer);
  return settleReplies(reader.root, text, {
    bare: page !== undefined,
    mayRead: reader.mayRead,
    own: (board) => own(board, page),
  });
}
