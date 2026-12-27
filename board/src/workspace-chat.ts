import path from "node:path";
import { boardTasks } from "./board-tasks.ts";
import { checkWriterModel, withTimeout } from "./board-validator.ts";
import { boardProjects } from "./delivery-projects.ts";
import { modelCall } from "./harness/model-call.ts";
import {
  ChatError,
  ensureWorkspaceAgent,
  linkedChat,
  linkedStatus,
  listProjectChats,
  workspaceFeed,
} from "./harness/project-chats.ts";
import {
  callOptions,
  readConfig,
  usesChatGPTPlan,
  usesClaudeCode,
} from "./harness/provider.ts";

/** Owner 18 Dec: the workspace page's one chat. /feed: the messages sent from the workspace view and their replies (owner 19 Dec: separate from the project chats); /route: the project a message is about. */
export const WORKSPACE_CHAT_ROUTE =
  /^[/]api[/]rays[/]([a-z0-9-]+)[/](feed|route|agent)$/;
export type RouteCandidate = {
  id: string;
  title: string;
  purpose: string;
  expectations: string[];
  cards: string[];
  last: string;
};

const words = (s: string) => s.toLowerCase().match(/[a-z0-9а-яё]+/g) ?? [];
const STOP = new Set(
  "the and for with that this from into are was were have has had you your our not but can will what when where which who how its all any also then than just make lets let should would could need there their them they".split(
    " ",
  ),
);

export function routeCandidates(root: string, ray: string): RouteCandidate[] {
  const chats = listProjectChats(root, ray);
  return boardProjects(root, ray).map((p) => ({
    id: p.id,
    title: p.title,
    purpose: p.purpose ?? "",
    expectations: p.expectations ?? [],
    cards: boardTasks(root, ray, p.id)
      .slice(-12)
      .map((t) => String(t.text).slice(0, 200)),
    last:
      chats.find((c) => c.projectId === p.id && !c.topic)?.ended?.line ?? "",
  }));
}

/** The one project whose title the message names, or null when it names none or several. */
export function namedProject(text: string, list: RouteCandidate[]) {
  const said = " " + words(text).join(" ") + " ";
  const hits = list.filter((p) => {
    const title = words(p.title).join(" ");
    return !!title && said.includes(" " + title + " ");
  });
  return hits.length === 1 ? hits[0]! : null;
}

/** The project sharing the most words with the message: its title counts most, then its purpose and expectations, then its cards and last reply. */
export function scoreProjects(text: string, list: RouteCandidate[], last = "") {
  const want = new Set(words(text).filter((w) => w.length > 2 && !STOP.has(w)));
  let best = list[0]!,
    top = -1;
  for (const p of list) {
    const title = new Set(words(p.title)),
      main = new Set(words(p.purpose + " " + p.expectations.join(" "))),
      rest = new Set(words(p.cards.join(" ") + " " + p.last));
    let score = p.id === last ? 0.5 : 0;
    for (const w of want)
      score += title.has(w) ? 5 : main.has(w) ? 2 : rest.has(w) ? 1 : 0;
    if (score > top) {
      top = score;
      best = p;
    }
  }
  return best;
}

/** The workspace's own model picks the project from each one's title, purpose, expectations, newest cards and last reply. */
export async function modelRoute(
  root: string,
  ray: string,
  text: string,
  list: RouteCandidate[],
  last = "",
) {
  const cfg = readConfig(root, ray);
  if (!cfg) return null;
  const { jsx } = await import("jsx-ai/jsx-runtime");
  const instructions = [
    "You route one message from the owner of a workspace to the single project it is about.",
    "Output only a JSON object with two keys: project (the project id) and reason (at most 10 words).",
    "A short follow-up (yes, go on, continue, do it, why) belongs to the project the previous message went to.",
    "Never answer or carry out the message itself.",
  ].join(" ");
  const prompt = jsx("prompt", {
    children: [
      jsx("system", { children: instructions }),
      jsx("message", {
        role: "user",
        children: JSON.stringify({
          message: text,
          previous: last || undefined,
          projects: list,
        }),
      }),
    ],
  });
  const options = callOptions(cfg);
  const call = modelCall(cfg, ray);
  const response = await withTimeout(
    call(prompt, {
      ...options,
      model: checkWriterModel(cfg, String(options.model)),
      timeoutMs: 25_000,
      codex: {
        workingDirectory: path.join(root, ray, ".board"),
        sandboxMode: "read-only",
      },
    }),
    26_000,
    "Choosing the project took too long.",
  );
  const raw = response.text ?? "";
  const answer = JSON.parse(
    raw.slice(raw.indexOf("{"), raw.lastIndexOf("}") + 1),
  ) as { project?: unknown; reason?: unknown };
  const id = String(answer.project ?? "");
  const hit =
    list.find((p) => p.id === id) ??
    list.find((p) => p.title.toLowerCase() === id.toLowerCase());
  return hit
    ? { project: hit, reason: String(answer.reason ?? "").slice(0, 160) }
    : null;
}

export async function handleWorkspaceChat(
  url: URL,
  root: string,
  ray: string,
  kind: string,
): Promise<Response> {
  const headers = { "cache-control": "no-store" };
  // Owner 19 Dec: the workspace page talks to the workspace's own agent; this gives (and first makes) its chat.
  if (kind === "agent") {
    try {
      return Response.json(
        { id: (await ensureWorkspaceAgent(root, ray)).id },
        { headers },
      );
    } catch (error) {
      return Response.json(
        { error: (error as Error).message },
        { status: error instanceof ChatError ? error.status : 500, headers },
      );
    }
  }
  if (kind === "feed") {
    const turn = url.searchParams.get("turn");
    if (turn && url.searchParams.has("state"))
      return Response.json(await linkedStatus(root, ray, turn), { headers });
    if (turn) {
      const target = linkedChat(root, ray, turn);
      // The link may name the workspace the chat moved away from, so the answer says where it is.
      return Response.json(
        { target: target && { ...target, ray } },
        { headers },
      );
    }
    const titles = new Map(
      boardProjects(root, ray).map((p) => [p.id, p.title]),
    );
    const limit = Math.min(
      200,
      Math.max(1, Number(url.searchParams.get("limit")) || 60),
    );
    return Response.json(
      {
        turns: workspaceFeed(root, ray, limit).map((t) => ({
          ...t,
          title: titles.get(t.projectId) ?? "",
        })),
      },
      { headers },
    );
  }
  const text = (url.searchParams.get("text") ?? "").trim().slice(0, 4000);
  if (!text)
    return Response.json(
      { error: "Write a message first." },
      { status: 400, headers },
    );
  const list = routeCandidates(root, ray);
  if (!list.length)
    return Response.json(
      {
        error:
          "This workspace has no projects yet. Create one with New project.",
      },
      { status: 409, headers },
    );
  const last = url.searchParams.get("last") ?? "";
  const pick = (p: RouteCandidate, by: string, reason: string) =>
    Response.json(
      { project: { id: p.id, title: p.title }, by, reason },
      { headers },
    );
  if (list.length === 1) return pick(list[0]!, "only", "");
  const named = namedProject(text, list);
  if (named) return pick(named, "name", "names the project");
  try {
    const chosen = await modelRoute(root, ray, text, list, last);
    if (chosen) return pick(chosen.project, "model", chosen.reason);
  } catch (error) {
    console.error("Workspace chat route:", error);
  }
  return pick(scoreProjects(text, list, last), "words", "closest words");
}
