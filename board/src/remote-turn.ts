/** Owner 25 Dec: a request sent to a workspace on a connected board opens its turn details here, without leaving the page.
 * Reads only: the link must name a board from remote-boards.json, and nothing but the page of steps asked for is passed on. */
import { remoteBoards, type RemoteBoard } from "./remote-boards.ts";
import { remoteJson, remoteWrite } from "./harness/workspace-messages.ts";

const index = (value: unknown) =>
  Number.isInteger(value) && (value as number) >= 0
    ? (value as number)
    : undefined;

export async function remoteTurn(
  input: Record<string, unknown> | null,
  boards: RemoteBoard[] = remoteBoards(),
): Promise<Response> {
  const link =
    typeof input?.link === "string" && URL.canParse(input.link)
      ? new URL(input.link)
      : null;
  const board =
    link && boards.find((item) => new URL(item.url).origin === link.origin);
  const workspace =
    link && /^\/board\/p\/([a-z0-9][a-z0-9-]{0,63})$/.exec(link.pathname)?.[1];
  const turn = link && /^#turn-([0-9a-f-]{36})$/.exec(link.hash)?.[1];
  if (!board || !workspace || !turn)
    return Response.json(
      { error: "This board cannot read that turn." },
      { status: 404 },
    );
  try {
    const chats = "/api/rays/" + workspace;
    if (input?.state === true) {
      const { state, route } = await remoteJson(
        board.url,
        chats + "/feed?turn=" + turn + "&state=1",
      );
      return Response.json({ state, route });
    }
    const { target } = await remoteJson(
      board.url,
      chats + "/feed?turn=" + turn,
    );
    if (!target?.chat || target.waiting)
      return Response.json({ target: target ?? null });
    // The chat may have moved to another workspace of that board with its project.
    const now = /^[a-z0-9][a-z0-9-]{0,63}$/.test(target.ray ?? "")
      ? (target.ray as string)
      : workspace;
    const details = await remoteWrite(
      board,
      now,
      "/api/rays/" +
        now +
        "/chats/" +
        encodeURIComponent(target.chat) +
        "/turns/" +
        turn,
      {
        from: index(input?.from),
        raw: index(input?.raw),
        revision:
          typeof input?.revision === "string" ? input.revision : undefined,
      },
    );
    // Pictures in the steps are served by the other board.
    const text = JSON.stringify(details).replaceAll(
      '"/api/rays/' + now + "/chat-images/",
      '"' + board.url + "/api/rays/" + now + "/chat-images/",
    );
    return Response.json({ target, details: JSON.parse(text) });
  } catch (error) {
    console.error("Remote turn:", error);
    return Response.json(
      { error: "The " + board.name + " board could not be reached." },
      { status: 502 },
    );
  }
}
