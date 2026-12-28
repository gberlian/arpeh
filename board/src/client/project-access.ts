import type { ChatQuote } from "../chat-quote-text.ts";
export type ProjectAccess = {
  api: string;
  account: string;
  projectId: string;
  title: string;
  name: string;
  staging: boolean;
  source: boolean;
  result?: string;
};

type Requirement = {
  plan?: string;
  proves?: string;
  name?: string;
  area?: string;
  id: string;
  text: string;
  detail?: string;
  status: string;
};
type Snapshot = {
  id: string;
  title: string;
  purpose?: string;
  expectations: string[];
  requirements: Requirement[];
  files: string[];
};
type Turn = {
  id: string;
  text: string;
  by?: string;
  reply?: string;
  error?: string;
  at?: string;
  endedAt?: string;
  release?: { revision: string };
  images?: { file: string; name: string }[];
};
type Upload = { name: string; mimeType: string; data: string };
const TOO_LARGE =
  "These files are too large to send. Attachments can total up to 32 MB.";
type Chat = {
  model?: string;
  effort?: string;
  provider?: string;
  busy: boolean;
  turns: Turn[];
};

/** Data adapter only. Project accounts use the workspace's board, cards, Result, chat and document renderer. */
export function projectAccess(grant: ProjectAccess) {
  const { account, api, projectId } = grant;
  const prefix = `repo:${projectId}/`;
  async function request<T>(
    route: string,
    message?: {
      resumeTurnId?: string;
      text?: string;
      images?: Upload[];
      quotes?: ChatQuote[];
      model?: string;
      effort?: string;
    },
  ): Promise<T> {
    const headers = new Headers({ "x-expected-account": account });
    if (message !== undefined) headers.set("content-type", "application/json");
    const response = await fetch(api + route, {
      cache: "no-store",
      headers,
      signal: AbortSignal.timeout(message?.images?.length ? 180000 : 12000),
      ...(message !== undefined
        ? { method: "POST", body: JSON.stringify(message) }
        : {}),
    });
    if (response.status === 403) {
      location.replace("/sign-in");
      throw Error("Sign in again.");
    }
    const data = await response.json().catch(() => ({}));
    if (!response.ok)
      throw Error(
        data.error ||
          (response.status === 413
            ? TOO_LARGE
            : message
              ? "Could not send this message (" + response.status + ")."
              : "Could not load this project."),
      );
    return data;
  }
  return {
    projectId,
    account,
    result: grant.result || api + "/result",
    async board() {
      const project = await request<Snapshot>("/board");
      const tasks = project.requirements.map(
        ({ id, name, area, plan, proves, text, detail, status }) => ({
          id,
          project: projectId,
          name,
          area,
          plan,
          proves,
          text,
          details: detail,
          status,
          lane:
            status === "not built yet"
              ? "unbuilt"
              : status === "not known"
                ? "unknown"
                : status,
        }),
      );
      return { projects: [{ ...project, tasks, artifacts: [] }] };
    },
    models: () => request("/model"),
    choose: (model: string, effort: string) =>
      request("/model", { model, effort }),
    async chat() {
      const { busy, turns, model, effort, provider } = await request<Chat>("");
      return {
        id: account,
        projectId,
        busy,
        model,
        effort,
        provider,
        turns: turns.map((turn) => ({
          ...turn,
          images: turn.images?.map((image) => ({
            ...image,
            url: api + "/files/" + encodeURIComponent(image.file),
          })),
          answer: turn.reply,
          by: turn.by,
          events: [],
          ms:
            turn.endedAt && turn.at
              ? Date.parse(turn.endedAt) - Date.parse(turn.at)
              : undefined,
        })),
      };
    },
    retry: (resumeTurnId: string) => request("", { resumeTurnId }),
    send: (message: string, images?: Upload[], quotes?: ChatQuote[]) =>
      request("", {
        text: message,
        ...(images?.length ? { images } : {}),
        ...(quotes?.length ? { quotes } : {}),
      }),
    async document(source: string) {
      if (!source.startsWith(prefix)) throw Error("Document not found.");
      const path = source.slice(prefix.length);
      const { text } = await request<{ text: string }>(
        "/document?" + new URLSearchParams({ path }),
      );
      return { text, title: path.split("/").at(-1) };
    },
  };
}
