/** The private conversation with a person's personal agent. Its folder comes from who is signed in, never from the address. */
import {
  ensurePersonalAgent,
  personalRoot,
  personFolder,
} from "./harness/personal-agent.ts";
import { serveChatImage } from "./harness/chat-images.ts";
import { handleTalk } from "./harness/personal-talk.ts";
import { handleProjectChats } from "./project-chat-routes.ts";

export const PERSONAL_CHAT_ROUTE =
  /^\/api\/personal(?:\/talk|\/chat-images\/[a-z0-9.-]+|\/chats(?:\/[a-z0-9-]+){0,3})?$/;

export async function handlePersonalChats(
  req: Request,
  person: string,
  trusted: boolean,
) {
  const url = new URL(req.url),
    folder = personFolder(person);
  if (url.pathname === "/api/personal/talk")
    return handleTalk(req, folder, trusted);
  // The folder comes from the login, so nobody can ask for a file of someone else's conversation.
  const file = url.pathname.split("/api/personal/chat-images/")[1];
  if (file) {
    if (req.method !== "GET")
      return new Response(null, { status: 405, headers: { Allow: "GET" } });
    const saved = serveChatImage(
      personalRoot(),
      folder,
      file,
      req.headers.get("range"),
    );
    saved.headers.set("cache-control", "private, no-store");
    return saved;
  }
  if (url.pathname === "/api/personal") {
    if (req.method !== "POST")
      return new Response(null, { status: 405, headers: { Allow: "POST" } });
    if (!trusted) return Response.json({ error: "Forbidden" }, { status: 403 });
    try {
      return Response.json({ id: (await ensurePersonalAgent(folder)).id });
    } catch (error) {
      return Response.json(
        { error: (error as Error).message },
        { status: 409 },
      );
    }
  }
  url.pathname = url.pathname.replace("/api/personal", "/api/rays/" + folder);
  return handleProjectChats(
    new Request(url, req),
    personalRoot(),
    [folder],
    trusted,
    false,
    true,
  );
}
