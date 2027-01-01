/** The spoken side of the personal agent. A quick model answers from the live state and every sentence is voiced as soon as
 * it is complete. What needs a tool goes to the regular agent of the same chat, and its reply is voiced when it is there.
 * Both appear as text in that chat. */
import { pageNote, seenPage, type SeenPage } from "./page-seen.ts";
import { parseChatImages, type ChatImageUpload } from "./chat-images.ts";
import { UPLOADER_HEADER } from "./file-uploads.ts";
import { withoutReplies } from "../reply-embed-ref.ts";
import { randomUUID } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { jsx } from "jsx-ai/jsx-runtime";
import { FishError } from "voice-jsx-ai/fish";
import { settings } from "../config.ts";
import { creditOf, speech } from "../dictation-routes.ts";
import { speakFish } from "../fish-speech.ts";
import { languageOf } from "./reply-language.ts";
import { profiles } from "./chat-models.ts";
import { createChatGPTPlanCall } from "./chatgpt-responses.ts";
import { modelCall } from "./model-call.ts";
import { CONVERSATION } from "./conversation-rules.ts";
import {
  earlierWords,
  languageLine,
  ensurePersonalAgent,
  liveState,
  rulesFor,
  opens,
  personalRoot,
  WHOLE_PICTURE,
  signedBy,
} from "./personal-agent.ts";
import {
  foldChatTurn,
  projectChatFolder,
  queueProjectChat,
  readChatMemory,
} from "./project-chats.ts";
import { readConfig } from "./provider.ts";
import { deviceOf, keepVoiceAnswer, type Heard } from "../voice-answers.ts";

const QUICK = "gpt-6.2-sol",
  WITHOUT_GPT = "claude-haiku-5-5";
const NL = String.fromCharCode(10);
const ROLE = [
  "You are the person's personal agent in a live spoken conversation. You see the work of all their workspaces and do none of it yourself.",
  "Your answer is heard, not read: one to four short plain sentences, the first one short and already saying something of its own, in the language of the person's last words even when the conversation was in another one before. No lists, markup, IDs or file names. Words were recognised from speech, so read past small mistakes.",
  "Say what is happening only from the live state below. Say plainly when it does not tell.",
  WHOLE_PICTURE,
  CONVERSATION,
  "You have no tools here. When the person gives an order to start, change, send, remember or look up something, answers what another person asks them in the live state, decides an open decision, writes to a teammate, gives or finishes a task, or asks what is going on, which replies are new or unread, what was concluded about something, what stands in a file they attached, or what the live state cannot answer, including any question about the outside world, begin with the word PASS and then say in one short sentence that you are looking at it. Changing a page, a text or a feature is ordinary work. Only when something would be deleted for good, sent to people outside the board or paid for, say instead that you check first what it would touch, never that you will do it; once they have said yes to exactly that, say only that you are passing it on. The regular agent then does it with its tools. PASS even when the request comes at the end of thinking aloud, or they ask whether it was done. A thought alone stays here. Never claim that something is done.",
].join(NL + NL);

/** `service`: why the voice service gave no sound. `used`: the voice it was asked for. */
type Voiced = {
  audio?: string;
  mime?: string;
  service?: string;
  used?: string;
  model?: string;
};
type Line = { text: string; voice: Promise<Voiced> };
type Talk = {
  person: string;
  /** Whether the last sentence was Russian; before the first one, whether the question was. */
  russian: boolean;
  lines: Line[];
  over: boolean;
  /** The question was handed to the regular agent. */
  passed?: boolean;
  error: string;
  stop: AbortController;
  /** A sentence was given to the page to be spoken; the page told how that went. */
  given?: boolean;
  heard?: boolean;
  service?: string;
  used?: string;
  /** The voice models that spoke, and dollars paid for them. */
  models: Set<string>;
  cost: number;
  device: string;
};
const talks = new Map<string, Talk>();

/** Splits off the finished sentences of a growing text. */
export function sentences(text: string, ended: boolean) {
  const done: string[] = [];
  let rest = text;
  for (
    let m;
    (m = /^\s*(.{12,}?[.!?…])\s+/s.exec(rest));
    rest = rest.slice(m[0].length)
  )
    done.push(m[1]!);
  if (ended && rest.trim()) {
    done.push(rest.trim());
    rest = "";
  }
  return { done, rest };
}

/** Speaks with S3 Pro, the free version first. Without a key or an answer of the voice
 * service the page reads the sentence with the browser's voice, and `service` says why. */
async function voiced(
  text: string,
  russian: boolean,
  signal: AbortSignal,
  billed: (dollars: number) => void,
): Promise<Voiced> {
  const own = speech();
  if (!own) return { service: "no key" };
  if (own.russianOnly && !russian) return { service: "not Russian" };
  try {
    const made = await speakFish(
      own,
      text,
      signal,
      () => creditOf(own),
      billed,
    );
    return {
      audio: made.bytes.toString("base64"),
      mime: made.mime,
      used: own.voice ?? "default",
      model: made.model,
    };
  } catch (error) {
    return {
      service:
        error instanceof FishError && error.status
          ? "HTTP " + error.status
          : "no answer",
    };
  }
}
function speak(talk: Talk, text: string) {
  if (!text || talk.stop.signal.aborted) return;
  // A sentence too short to tell its language, such as a name, keeps the voice of the one before it.
  if (/\p{Script=Cyrillic}/u.test(text)) talk.russian = true;
  else if (languageOf(text)) talk.russian = false;
  talk.lines.push({
    text,
    voice: voiced(text, talk.russian, talk.stop.signal, (dollars) => {
      talk.cost += dollars;
    }),
  });
}

/** The answer's text as it is written. Resolves with the model that wrote it. */
async function ask(
  folder: string,
  system: string,
  text: string,
  signal: AbortSignal,
  heard: (piece: string) => void,
) {
  const root = settings().root,
    prompt = jsx("prompt", {
      children: [
        jsx("system", { children: system }),
        jsx("message", { role: "user", children: text }),
      ],
    });
  const rays = opens(folder).filter((ray) => !!readConfig(root, ray));
  let some = false;
  for (const ray of rays) {
    const [profile] = await profiles(
      ray,
      { provider: "codex", auth: "chatgpt", model: QUICK } as any,
      true,
    ).catch(() => []);
    if (!profile) continue;
    let reading: Promise<void> = Promise.resolve();
    const fetcher = (async (url: string, init: RequestInit) => {
      const response = await fetch(url, init);
      if (!response.ok || !response.body) return response;
      const [mine, theirs] = response.body.tee();
      reading = (async () => {
        let buffer = "";
        const decoder = new TextDecoder();
        for await (const chunk of mine as unknown as AsyncIterable<Uint8Array>) {
          buffer += decoder.decode(chunk, { stream: true });
          const rows = buffer.split(NL);
          buffer = rows.pop() ?? "";
          for (const row of rows)
            if (row.startsWith("data:") && row.includes("output_text.delta")) {
              const piece = JSON.parse(row.slice(5)).delta;
              if (piece) {
                some = true;
                heard(piece);
              }
            }
        }
      })().catch(() => {});
      return new Response(theirs, {
        status: response.status,
        headers: response.headers,
      });
    }) as typeof fetch;
    try {
      const answer = await createChatGPTPlanCall({
        account: profile.id,
        fetcher,
        waits: [],
      })(prompt, {
        model: QUICK,
        codex: { modelReasoningEffort: "low" },
        timeoutMs: 15_000,
        signal,
      } as any);
      await reading;
      if (!some) heard(answer.text ?? "");
      return QUICK;
    } catch (error) {
      // Half an answer is not begun again by another model.
      if (signal.aborted || some) throw error;
      break;
    }
  }
  for (const ray of rays) {
    const cfg = readConfig(root, ray);
    if (cfg?.provider !== "claude") continue;
    const answer = await modelCall(cfg, ray)(prompt, {
      model: WITHOUT_GPT,
      codex: { modelReasoningEffort: "low" },
      signal,
    } as any);
    heard(answer.text ?? "");
    return WITHOUT_GPT;
  }
  throw Error(
    "No AI subscription could answer now. Your words are back in the message box.",
  );
}

function recent(dir: string) {
  const turns = path.join(dir, "turns");
  if (!existsSync(turns)) return "";
  return readdirSync(turns)
    .filter((file) => /^[a-f0-9-]{36}[.]json$/.test(file))
    .flatMap((file) => {
      try {
        return [JSON.parse(readFileSync(path.join(turns, file), "utf8"))];
      } catch {
        return [];
      }
    })
    .filter((turn) => turn.answer)
    .sort((a, b) => a.at.localeCompare(b.at))
    .slice(-6)
    .map(
      (turn) =>
        "Person: " +
        turn.text.slice(0, 600) +
        (turn.images?.length
          ? " (attached: " +
            turn.images.map((file: { name: string }) => file.name).join(", ") +
            ")"
          : "") +
        NL +
        "You: " +
        turn.answer.slice(0, 600),
    )
    .join(NL);
}

async function answer(
  talk: Talk,
  id: string,
  folder: string,
  text: string,
  uploads: ChatImageUpload[],
  seen?: SeenPage,
) {
  const at = new Date().toISOString(),
    root = personalRoot(),
    chat = await ensurePersonalAgent(folder),
    dir = projectChatFolder(root, folder, chat.id),
    file = path.join(dir, "turns", id + ".json");
  let rest = "",
    first = true,
    // Only the regular agent can open files.
    passed = uploads.length > 0;
  const take = (ended: boolean) => {
    const cut = sentences(rest, ended);
    rest = cut.rest;
    for (let line of cut.done) {
      if (first && /^PASS\b/.test(line)) {
        passed = true;
        line = line
          .replace(/^PASS\b[\s.:,—-]*/, "")
          .replace(/^./u, (c) => c.toUpperCase());
      }
      first = false;
      speak(talk, line);
    }
  };
  const system = async () =>
    [
      ROLE,
      "# What you remember" +
        NL +
        readChatMemory(root, folder, chat.id).slice(0, 6000),
      "# The conversation so far" + NL + recent(dir),
      earlierWords(folder, text),
      "# Live state of the boards" + NL + (await liveState(folder)),
      pageNote(folder, seen),
      rulesFor(folder),
      languageLine(folder, text),
    ]
      .filter(Boolean)
      .join(NL + NL);
  let model = QUICK;
  if (!passed) {
    model = await ask(
      folder,
      await system(),
      text,
      talk.stop.signal,
      (piece) => {
        rest += piece;
        take(false);
      },
    );
    talk.stop.signal.throwIfAborted();
    take(true);
  }
  if (passed) {
    talk.passed = true;
    queueProjectChat(root, folder, chat.id, {
      id,
      text,
      uploads,
      seen,
      queue: true,
      ...signedBy(folder),
    });
    // The reply is written also when nobody listens any more.
    for (
      const began = Date.now();
      Date.now() - began < 170_000 && !talk.stop.signal.aborted;
      await Bun.sleep(300)
    ) {
      if (!existsSync(file)) continue;
      const turn = JSON.parse(readFileSync(file, "utf8"));
      if (turn.error) throw Error(turn.error);
      if (!turn.answer) continue;
      for (const line of sentences(
        withoutReplies(turn.answer).replace(/[*_`#>|]/g, ""),
        true,
      ).done)
        speak(talk, line);
      break;
    }
    return;
  }
  const said = talk.lines.map((line) => line.text).join(" ");
  if (!said)
    throw Error(
      "The agent gave no answer. Your words are back in the message box.",
    );
  const turn = {
    id,
    at,
    text,
    answer: said,
    model,
    effort: "low" as const,
    provider: model === QUICK ? ("codex" as const) : ("claude" as const),
    ...signedBy(folder),
    endedAt: new Date().toISOString(),
  };
  foldChatTurn(dir, turn as any, []);
  mkdirSync(path.dirname(file), { recursive: true });
  const temp = file + "." + randomUUID() + ".tmp";
  writeFileSync(temp, JSON.stringify(turn), { mode: 0o600 });
  renameSync(temp, file);
}

/** Keeps how an answer was heard, without its words. `heard` is missing when the page closed before it could tell. */
async function keepHeard(talk: Talk, heard?: Heard) {
  if (talk.heard) return;
  talk.heard = true;
  for (const began = Date.now(); !talk.over && Date.now() - began < 20_000;)
    await Bun.sleep(100);
  await Promise.all(talk.lines.map((line) => line.voice));
  keepVoiceAnswer({
    person: talk.person,
    device: talk.device,
    sentences: talk.lines.length,
    length: talk.lines.reduce((sum, line) => sum + line.text.length, 0),
    service: talk.service,
    used: talk.used,
    model: [...talk.models].join(" + "),
    cost: talk.cost,
    heard,
  });
}

/** POST {id, heard}: how much of it was played and why it ended. POST {text}: starts an answer. POST {id, n}: its sentence n once it can be heard. POST {id, stop}: the person spoke over it. */
export async function handleTalk(
  req: Request,
  folder: string,
  trusted: boolean,
): Promise<Response> {
  if (req.method !== "POST")
    return new Response(null, { status: 405, headers: { Allow: "POST" } });
  if (!trusted) return Response.json({ error: "Forbidden" }, { status: 403 });
  const body = (await req.json().catch(() => ({}))) as {
    text?: unknown;
    id?: unknown;
    n?: unknown;
    stop?: unknown;
    drop?: unknown;
    heard?: unknown;
    images?: unknown;
    seen?: unknown;
  };
  if (typeof body.text === "string") {
    const text = body.text.trim();
    if (!text || text.length > 16_000 || text.includes(String.fromCharCode(0)))
      return Response.json(
        { error: "Say up to 16,000 characters." },
        { status: 400 },
      );
    let uploads: ChatImageUpload[];
    try {
      uploads = parseChatImages(
        body.images,
        req.headers.get(UPLOADER_HEADER) ?? "",
      );
    } catch (error) {
      return Response.json(
        { error: (error as Error).message },
        { status: 400 },
      );
    }
    const id = randomUUID(),
      talk: Talk = {
        person: folder,
        russian: languageOf(text) === "ru",
        // From here the files are the regular agent's: words added later never take them back.
        passed: uploads.length > 0,
        lines: [],
        over: false,
        error: "",
        stop: new AbortController(),
        models: new Set(),
        cost: 0,
        device: deviceOf(req.headers.get("user-agent") ?? ""),
      };
    talks.set(id, talk);
    void answer(talk, id, folder, text, uploads, seenPage(body.seen))
      .catch((error) => {
        if (!talk.stop.signal.aborted)
          talk.error =
            (error as Error).message || "The agent could not answer.";
      })
      .finally(() => {
        talk.over = true;
        setTimeout(() => {
          talks.delete(id);
          if (talk.given) void keepHeard(talk).catch(() => {});
        }, 300_000);
      });
    return Response.json({ id });
  }
  const talk = talks.get(String(body.id)),
    n = Number(body.n);
  if (!talk || talk.person !== folder)
    return Response.json({ error: "This answer is gone." }, { status: 404 });
  if (body.heard && typeof body.heard === "object") {
    void keepHeard(talk, body.heard as Heard).catch((error) =>
      console.error("voice record not kept: " + (error as Error).message),
    );
    return Response.json({ kept: true });
  }
  if (body.stop) {
    // The person went on before they heard anything: the question comes again with the rest of their words.
    if (body.drop) {
      const dropped = !talk.over && !talk.passed;
      talk.stop.abort();
      return Response.json({ dropped });
    }
    // The answer is written to its end; only its voice stops.
    for (
      const began = Date.now();
      !talk.over && !talk.passed && Date.now() - began < 15_000;
      await Bun.sleep(50)
    );
    if (talk.over || talk.passed) talk.stop.abort();
    return Response.json({ over: true });
  }
  if (!Number.isSafeInteger(n) || n < 0)
    return Response.json({ error: "No such sentence." }, { status: 400 });
  for (
    const began = Date.now();
    !talk.lines[n] && !talk.over;
    await Bun.sleep(25)
  )
    if (Date.now() - began > 20_000) return Response.json({ wait: true });
  const line = talk.lines[n];
  if (line) talk.given = true;
  if (line) {
    const { used, model, ...voice } = await line.voice;
    if (model) talk.models.add(model);
    if (used) talk.used = used;
    else if (!talk.stop.signal.aborted) talk.service = voice.service;
    return Response.json({ text: line.text, ...voice });
  }
  return talk.error
    ? Response.json({ error: talk.error }, { status: 502 })
    : Response.json({ over: true });
}
