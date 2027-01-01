import { UPLOADER_HEADER } from "./harness/file-uploads.ts";
import { refreshSubscriptionModels } from "./harness/chat-models.ts";
import { answeringSubscriptions } from "./harness/answering.ts";
import { memberName } from "./people.ts";
import { RELAY } from "./harness/provider.ts";
import { customNotes } from "./harness/custom-url-call.ts";
/** Routes for projects that run on the built-in harness (.board/harness.json): chat, pause, model and the requests
 * behind a turn. A project without harness.json falls through to the board's note-based chat. */
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { chatModels, chatConnection } from "./harness/chat-models.ts";
import {
  catalogFile,
  catalogNotes,
  modelCatalog,
  providerOfModel,
  workspaceModel,
  type CatalogModel,
} from "./harness/model-catalog.ts";
export { workspaceModel } from "./harness/model-catalog.ts";
import {
  CODEX_DEFAULT,
  CLAUDE_DEFAULT,
  isThinkingEffort,
  readConfig,
} from "./harness/provider.ts";
import { hasDeliveryProjects } from "./delivery-projects.ts";
import {
  ChatImageError,
  discardChatImages,
  parseChatImages,
  saveChatImages,
} from "./harness/chat-images.ts";

const ROUTE =
  /^\/api\/(?:rays|board\/project)\/([a-z0-9][a-z0-9-]{0,63})\/(chat|wake|model|requests|harness-context)$/;
const json = (data: unknown, status = 200) =>
  Response.json(data, { status, headers: { "cache-control": "no-store" } });
export const harnessFile = (root: string, ray: string) =>
  path.join(root, ray, ".board", "harness.json");
export const isHarnessProject = (root: string, ray: string) =>
  existsSync(harnessFile(root, ray));

/** Models for the active workspace connection, read once a day and
 * kept in the workspace's .board; `refresh` reads the providers now. */
export async function projectModelOptions(
  provider: string,
  saved: unknown,
  root?: string,
  ray?: string,
  refresh = false,
) {
  const cfg = root && ray ? readConfig(root, ray) : null;
  if (root && ray && cfg) return chatModels(root, ray, cfg, refresh);
  return modelCatalog(
    cfg ?? { provider: provider === "codex" ? "codex" : "claude" },
    saved,
    undefined,
    { file: root && ray ? catalogFile(root, ray) : undefined, refresh },
  );
}
export function modelChoice(
  input: { model?: unknown; effort?: unknown },
  defaultModel: string,
  options: CatalogModel[],
) {
  const model = input.model ?? "default",
    selected = options.find(
      (x) => x.id === (model === "default" ? defaultModel : model),
    );
  if (typeof model !== "string" || (model !== "default" && !selected))
    return { error: "Unknown model." } as const;
  if (input.effort == null || input.effort === "")
    return { model, effort: undefined } as const;
  if (
    !isThinkingEffort(input.effort) ||
    !selected?.efforts?.includes(input.effort)
  ) {
    return { error: "That model does not offer this thinking level." } as const;
  }
  return { model, effort: input.effort } as const;
}
/** Owner 22 Dec: a model and thinking level for one request ({ once:true, model, effort }); never saved as the chat's own. */
export async function onceModel(
  input: {
    once?: unknown;
    keepModel?: unknown;
    model?: unknown;
    effort?: unknown;
  },
  root: string,
  ray: string,
) {
  if (input.once !== true || (!input.model && !input.effort))
    return {
      error: undefined as string | undefined,
      pick: {} as { model?: string; effort?: any },
      echo: {} as { ran?: { model: string; effort: any } },
    };
  const cfg = readConfig(root, ray);
  if (!cfg)
    return {
      error: "Connect an AI account for " + ray + " first.",
      pick: {} as { model?: string; effort?: any },
      echo: {} as { ran?: { model: string; effort: any } },
    };
  if (!input.model)
    return {
      error: "Name the model together with the thinking level.",
      pick: {} as { model?: string; effort?: any },
      echo: {} as { ran?: { model: string; effort: any } },
    };
  const options = await projectModelOptions(cfg.provider, cfg.model, root, ray);
  const c = modelChoice(input, workspaceModel(cfg), options);
  if (c.error !== undefined)
    return {
      error:
        c.error +
        " " +
        ray +
        " can use: " +
        options
          .map(
            (o) =>
              o.id +
              (o.efforts?.length ? " (" + o.efforts.join("/") + ")" : ""),
          )
          .join(", ") +
        ".",
      pick: {} as { model?: string; effort?: any },
      echo: {} as { ran?: { model: string; effort: any } },
    };
  const model = c.model === "default" ? workspaceModel(cfg) : c.model;
  return {
    error: undefined as string | undefined,
    pick: {
      model,
      effort: c.effort,
      ...(input.keepModel === true ? { keepModel: true } : {}),
    },
    echo: { ran: { model, effort: c.effort ?? null } } as {
      ran?: { model: string; effort: any };
    },
  };
}
function turns(root: string, ray: string): any[] {
  try {
    return readFileSync(
      path.join(root, ray, ".board", "harness", "turns.jsonl"),
      "utf8",
    )
      .split(/\r?\n/)
      .flatMap((l) => {
        try {
          return [JSON.parse(l)];
        } catch {
          return [];
        }
      });
  } catch {
    return [];
  }
}

/** `trusted` is true when a POST came from a page this board served with a valid page token. */
export async function handleHarnessRoutes(
  req: Request,
  root: string,
  names: string[],
  trusted: boolean,
  decisions?: { list(rays?: string[]): any[] },
): Promise<Response | null> {
  const url = new URL(req.url),
    m = ROUTE.exec(url.pathname);
  if (!m) return null;
  const ray = m[1]!,
    route = m[2]!;
  if (!names.includes(ray)) return json({ error: "not found" }, 404);
  const harness = isHarnessProject(root, ray);
  if (req.method === "POST" && !trusted && (harness || route !== "chat"))
    return json({ error: "Forbidden" }, 403);
  if (route === "wake") {
    if (req.method !== "POST") return json({ error: "POST required" }, 405);
    const body = await req.json().catch(() => null);
    if (typeof body?.paused !== "boolean")
      return json({ error: "paused must be true or false" }, 400);
    const flag = harness
      ? path.join(root, ray, ".board", "harness-paused")
      : path.join(root, ray, ".no-wake");
    try {
      if (body.paused)
        writeFileSync(
          flag,
          "paused from the board " + new Date().toISOString() + "\n",
        );
      else rmSync(flag, { force: true });
    } catch {
      return json({ error: "could not save" }, 500);
    }
    return json({ paused: body.paused });
  }
  if (route === "model") {
    if (!harness)
      return req.method === "GET"
        ? json({ live: null, saved: "default", models: [] })
        : json({ error: "This project has no harness" }, 409);
    let cfg = readConfig(root, ray);
    if (!cfg) return json({ error: "This workspace has no provider." }, 409);
    if (req.method === "GET" && url.searchParams.has("delegation")) {
      const { modelChoices } = await import("./harness/delegation-choice.ts");
      return modelChoices(root, ray, !memberName(req)).then(
        (choices) => json({ choices, at: Date.now() }),
        () => json({ error: "Could not read the available models." }, 503),
      );
    }
    const body =
      req.method === "POST" ? await req.json().catch(() => null) : null;
    // Settings > Refresh models: { refresh: true } reads the providers' lists now instead of waiting a day.
    const lists =
      body?.refresh === true
        ? await refreshSubscriptionModels(root, ray, !!memberName(req))
        : undefined;
    const list = await projectModelOptions(
      cfg.provider === "codex" ? "codex" : "claude",
      cfg.model,
      root,
      ray,
      !!lists && (cfg.auth === "apikey" || (cfg.auth === "relay" && !!RELAY)),
    ).catch((error: Error) => error);
    if (list instanceof Error) return json({ error: list.message }, 502);
    const defaultModel =
      cfg.provider === "codex"
        ? cfg.auth === "chatgpt-plan"
          ? workspaceModel(cfg)
          : CODEX_DEFAULT
        : CLAUDE_DEFAULT;
    // Owner 22 Dec: a refresh names what it could not read.
    const notes = lists
      ? [...catalogNotes(catalogFile(root, ray)), ...customNotes.values()]
      : [];
    if (req.method === "POST" && body?.refresh !== true) {
      if (!body || typeof body !== "object")
        return json({ error: "Choose a model." }, 400);
      const choice = modelChoice(body, defaultModel, list);
      if ("error" in choice) return json({ error: choice.error }, 400);
      const latest = readConfig(root, ray);
      if (
        !latest ||
        latest.provider !== cfg.provider ||
        latest.auth !== cfg.auth
      )
        return json(
          {
            error: "The workspace connection changed. Reload the model picker.",
          },
          409,
        );
      cfg = chatConnection(latest, choice.model, ray);
      cfg.model = choice.model === "default" ? defaultModel : choice.model;
      cfg.effort = choice.effort;
      try {
        writeFileSync(
          harnessFile(root, ray),
          JSON.stringify(cfg, null, 2) + "\n",
        );
      } catch {
        return json({ error: "could not save" }, 500);
      }
    }
    const last =
      turns(root, ray)
        .reverse()
        .find(
          (t) =>
            typeof t.model === "string" &&
            t.model &&
            providerOfModel(t.model) === cfg.provider,
        )?.model ?? null;
    const saved = workspaceModel(cfg),
      subscriptions = await answeringSubscriptions(
        ray,
        cfg,
        !!memberName(req),
      ).catch(() => []);
    return json({
      subscriptions,
      live: last,
      defaultModel,
      saved,
      effort: cfg.model === saved ? cfg.effort : undefined,
      models: list,
      grouped: true,
      harness: true,
      provider: cfg.provider,
      auth: cfg.auth,
      ...(lists ? { lists } : {}),
      ...(notes.length ? { notes } : {}),
    });
  }
  if (route === "harness-context") {
    // Exactly what the project's model reads on its next turn, section by section.
    if (req.method !== "GET") return json({ error: "GET required" }, 405);
    if (!harness) return json({ error: "not a harness project" }, 404);
    const { INSTRUCTION } = await import("./harness/runner.tsx");
    const { boardContext } = await import("./harness/context.ts");
    const { pending, combine } = await import("./harness/inbox.ts");
    const { HarnessTools } = await import("./harness/tools.tsx");
    const tools = (
      HarnessTools() as unknown as {
        children: Array<{ props: { name: string; description: string } }>;
      }
    ).children;
    const sections = [
      { title: "Instructions", text: INSTRUCTION },
      {
        title: "Planner tools",
        text: tools
          .map(({ props }) => props.name + " — " + props.description)
          .join("\n"),
      },
    ];
    for (const part of boardContext(root, ray).split(
      /^## (?=Workspace overview$|README\.md$|GOALS\.md$|Newest resume note|Resume note$|Decisions waiting|Worker tasks$|Roles$|Task planning$|Checks, port and services$|Skills |Status )/m,
    )) {
      if (!part.trim()) continue;
      const nl = part.indexOf("\n");
      sections.push(
        nl < 0
          ? { title: part.trim(), text: "" }
          : {
              title: part.slice(0, nl).trim(),
              text: part.slice(nl + 1).trim(),
            },
      );
    }
    const next = pending(root, ray);
    sections.push({
      title: "Next message",
      text: next.length
        ? combine(next)
        : "(nothing waiting; your next chat message goes here)",
    });
    return json({
      ray,
      chars: sections.reduce((a, x) => a + x.title.length + x.text.length, 0),
      sections,
    });
  }
  if (route === "requests") {
    if (req.method === "POST") {
      if (!harness) return json({ error: "No harness trace" }, 404);
      const body = await req.json().catch(() => null);
      const turn = turns(root, ray).find((t) => t.at === body?.turnId);
      if (!turn) return json({ error: "Turn unavailable" }, 404);
      const { inspectTurn } = await import("./harness/turn-trace.ts");
      return json({ turn: inspectTurn(root, ray, turn) });
    }
    if (req.method !== "GET") return json({ error: "GET required" }, 405);
    if (!harness) return json({ requests: [] });
    const from = url.searchParams.get("from") ?? "",
      to = url.searchParams.get("to");
    if (
      !Number.isFinite(Date.parse(from)) ||
      (to && !Number.isFinite(Date.parse(to)))
    )
      return json({ error: "from and to must be times" }, 400);
    const { requestPrice } = await import("./chat-requests.ts");
    const a = Date.parse(from),
      b = to ? Date.parse(to) : Infinity,
      requests: any[] = [];
    for (const t of turns(root, ray)) {
      const s = Date.parse(t.at),
        e = s + (t.ms ?? 0);
      if (!((a >= s - 1000 && a <= e + 1000) || (s >= a && s < b))) continue;
      const u = t.usage ?? {},
        cacheRead = u.cacheReadTokens ?? 0,
        cacheWrite = u.cacheWriteTokens ?? 0,
        output =
          (u.outputTokens ?? 0) +
          (t.provider === "codex" ? 0 : (u.thinkingTokens ?? 0));
      const input =
        t.provider === "codex"
          ? Math.max(0, (u.inputTokens ?? 0) - cacheRead - cacheWrite)
          : (u.inputTokens ?? 0);
      requests.push({
        id: t.at,
        at: new Date(e).toISOString(),
        model: t.model ?? null,
        input,
        cacheRead,
        cacheWrite,
        output,
        total: input + cacheRead + cacheWrite,
        tools: (t.steps ?? []).flatMap((x: any) =>
          (x.tools ?? []).map((y: any) => y.name),
        ),
        text: !!t.answer,
        reply: String(t.answer ?? "").slice(0, 600),
        ...requestPrice(
          t.model ?? null,
          input,
          cacheRead,
          cacheWrite,
          output,
          {},
        ),
        toolInputs: (t.steps ?? []).flatMap((x: any) =>
          (x.tools ?? []).map((y: any) => ({
            name: y.name,
            summary: String(y.args ?? "").slice(0, 160),
          })),
        ),
      });
    }
    return json({ requests, harness: true });
  }
  // chat
  if (!harness || url.searchParams.get("legacy") === "1") return null;
  if (req.method === "GET") {
    const { harnessChat } = await import("./harness/chat-view.ts");
    const { withDecisions } = await import("./chat-decisions.ts");
    return json(
      withDecisions(harnessChat(root, ray), decisions?.list([ray]) ?? []),
    );
  }
  if (req.method !== "POST") return json({ error: "method not allowed" }, 405);
  if (
    readConfig(root, ray)?.workflow === "delivery" ||
    hasDeliveryProjects(root, ray)
  )
    return json(
      { error: "Open a project agent's chat to send a message." },
      409,
    );
  const input = await req.json().catch(() => null),
    text = input?.text;
  let uploads;
  try {
    uploads = parseChatImages(
      input?.images,
      req.headers.get(UPLOADER_HEADER) ?? "",
    );
  } catch (error) {
    if (error instanceof ChatImageError)
      return json({ error: error.message }, error.status);
    throw error;
  }
  if (
    typeof text !== "string" ||
    (!text.trim() && !uploads.length) ||
    text.length > 16000 ||
    text.includes("\0")
  )
    return json({ error: "Invalid message." }, 400);
  // scripts/verify-chat.ts sends a probe through the real page. It travels the whole send path but is recorded in
  // probes.jsonl instead of the inbox, so it never starts an agent turn.
  if (
    !uploads.length &&
    /^verify-chat probe \S+ [0-9a-f]{6}$/.test(text.trim())
  ) {
    const { harnessDir } = await import("./harness/inbox.ts");
    const { appendFileSync, mkdirSync } = await import("node:fs");
    mkdirSync(harnessDir(root, ray), { recursive: true });
    appendFileSync(
      path.join(harnessDir(root, ray), "probes.jsonl"),
      JSON.stringify({ at: new Date().toISOString(), text: text.trim() }) +
        "\n",
    );
    return json(
      { ok: true, mode: "harness", message: "Sent · probe recorded" },
      202,
    );
  }
  const { enqueue, pending, queued, inflight } =
    await import("./harness/inbox.ts");
  const messageId =
    typeof input.id === "string" && /^[a-f0-9-]{36}$/.test(input.id)
      ? input.id
      : undefined;
  if (
    messageId &&
    ([...queued(root, ray), ...inflight(root, ray)].some(
      (item) => item.messageId === messageId,
    ) ||
      turns(root, ray).some((turn) => turn.messageIds?.includes(messageId)))
  ) {
    return json({ ok: true, mode: "harness", message: "Sent" }, 202);
  }
  const images = saveChatImages(root, ray, uploads);
  try {
    enqueue(root, ray, {
      at: new Date().toISOString(),
      kind: "owner",
      text: text.trim() ? text : "Look at the attached image.",
      ...(messageId ? { messageId } : {}),
      ...(images.length ? { images } : {}),
    });
  } catch (error) {
    discardChatImages(root, ray, images);
    throw error;
  }
  let busy = false;
  try {
    const { runTurn, isRunning } = await import("./harness/runner.tsx");
    busy = isRunning(ray);
    if (!busy) void runTurn(root, ray);
  } catch {
    return json(
      {
        ok: true,
        mode: "harness",
        message: "Queued · the harness needs Bun to run",
      },
      202,
    );
  }
  return json(
    {
      ok: true,
      mode: "harness",
      message: busy
        ? `Queued · joins the next turn (${pending(root, ray).length} waiting)`
        : "Sent · the harness is working on it",
    },
    202,
  );
}
