/** Dictation through the speech service VelenieBot uses. The page sends its microphone here in small pieces and gets the
 * text so far with every answer, so a dropped connection only delays words: what was not received is sent again.
 * The key stays in speech.json of this installation and never reaches the page. */
import { readFileSync } from "node:fs";
import path from "node:path";
import { steadyEar, type EarSession } from "voice-jsx-ai";
import { fishEar, fishTranscribe } from "voice-jsx-ai/fish";
import { installDir } from "./config.ts";

export const DICTATION_ROUTE = "/api/board/dictation";
/** Dollars left for the bots that use the same speech account. */
const RESERVE = 0.25;
/** A recording nobody continues is dropped after this long, ms. */
const IDLE = 60_000;
/** Seconds of one recording, and seconds up to which the whole recording is read once more at the end. */
const LONGEST = 2 * 3600,
  CORRECTED = 300;
const PER_PERSON = 3;
const TERMS = ["GitHub", "Arpeh", "Claude", "ChatGPT"];

type Speech = { key: string; url?: string; reserve?: number };
type Recording = {
  person: string;
  rate: number;
  size: number;
  audio: Uint8Array[] | null;
  sealed: string[];
  sealedAt: number;
  draft: string;
  off: boolean;
  ear?: EarSession;
  timer?: ReturnType<typeof setTimeout>;
  done?: Promise<string>;
};
const recordings = new Map<string, Recording>();

function speech(): Speech | null {
  try {
    const own = JSON.parse(
      readFileSync(path.join(installDir(), "speech.json"), "utf8"),
    );
    return typeof own?.key === "string" && own.key ? own : null;
  } catch {
    return null;
  }
}

type Credit = "ready" | "low" | "unknown";
let credit: { key: string; at: number; state: Promise<Credit> } | undefined;
/** Whether the account has more than the reserve, asked at most once a minute. */
function creditOf(own: Speech): Promise<Credit> {
  if (credit?.key !== own.key || Date.now() - credit.at > 60_000)
    credit = {
      key: own.key,
      at: Date.now(),
      state: fetch(
        (own.url ?? "https://api.fish.audio") + "/wallet/self/api-credit",
        {
          headers: { Authorization: "Bearer " + own.key },
          signal: AbortSignal.timeout(5000),
        },
      )
        .then(async (r): Promise<Credit> => {
          if (r.status === 401 || r.status === 402) return "low";
          const left = Number(((await r.json()) as { credit?: string }).credit);
          if (!r.ok || !Number.isFinite(left)) return "unknown";
          return left > (own.reserve ?? RESERVE) ? "ready" : "low";
        })
        .catch((): Credit => "unknown"),
    };
  return credit.state;
}

const join = (...parts: string[]) => parts.filter(Boolean).join(" ");
const textOf = (r: Recording) => join(...r.sealed, r.draft);

function wav(audio: Uint8Array[], rate: number) {
  const size = audio.reduce((n, b) => n + b.length, 0),
    head = Buffer.alloc(44);
  head.write("RIFF", 0);
  head.writeUInt32LE(36 + size, 4);
  head.write("WAVEfmt ", 8);
  head.writeUInt32LE(16, 16);
  head.writeUInt16LE(1, 20);
  head.writeUInt16LE(1, 22);
  head.writeUInt32LE(rate, 24);
  head.writeUInt32LE(rate * 2, 28);
  head.writeUInt16LE(2, 32);
  head.writeUInt16LE(16, 34);
  head.write("data", 36);
  head.writeUInt32LE(size, 40);
  return new Blob([head, ...audio] as BlobPart[], { type: "audio/wav" });
}

function close(id: string) {
  const r = recordings.get(id);
  if (!r) return;
  clearTimeout(r.timer);
  recordings.delete(id);
  r.audio = null;
  r.ear?.close();
}

function begin(id: string, person: string, rate: number, own: Speech) {
  const r: Recording = {
    person,
    rate,
    size: 0,
    audio: [],
    sealed: [],
    sealedAt: 0,
    draft: "",
    off: false,
  };
  recordings.set(id, r);
  r.ear = steadyEar(fishEar({ apiKey: own.key, baseUrl: own.url })).open({
    rate,
    on: (e) => {
      if (e.type === "draft" || e.type === "end") r.draft = e.text;
      else if (e.type === "final") {
        if (e.text) r.sealed.push(e.text);
        r.draft = "";
        // Half a second back: the next phrase may have begun before this one was sealed.
        r.sealedAt = Math.max(r.sealedAt, r.size - (rate >> 1) * 2);
      } else if (e.type === "closed") r.off = true;
    },
  });
  return r;
}

/** The whole recording is read once more, which spells mixed languages better. Without that answer the live text stays. */
async function finish(r: Recording, own: Speech) {
  if (!r.size) return "";
  const ended = Date.now(),
    phrases = r.sealed.length,
    pause = new Uint8Array(Math.round(r.rate / 10) * 2);
  // A pause makes live recognition seal the last phrase.
  for (let i = 0; i < 25; i++) r.ear?.audio(pause);
  const audio = r.audio;
  r.audio = null;
  const read = audio
    ? await fishTranscribe(wav(audio, r.rate), {
        apiKey: own.key,
        baseUrl: own.url,
        fetch: ((url: string, init: RequestInit) => {
          for (const term of TERMS)
            (init.body as FormData).append("keyterms", term);
          return fetch(url, { ...init, signal: AbortSignal.timeout(9000) });
        }) as typeof fetch,
      }).catch(() => "")
    : "";
  while (
    !read &&
    !r.off &&
    r.sealed.length === phrases &&
    Date.now() - ended < 3000
  )
    await Bun.sleep(100);
  const live = textOf(r);
  r.ear?.close();
  r.ear = undefined;
  return read.length >= live.length * 0.6 ? read : live;
}

/** GET: is the service there. POST ?id&at&rate[&end=1] with 16-bit mono PCM: the text so far. `person` comes from the sign-in. */
export async function handleDictation(
  req: Request,
  person: string,
  trusted: boolean,
): Promise<Response> {
  const own = speech();
  if (req.method === "GET")
    return Response.json({
      set: !!own,
      ready: !!own && (await creditOf(own)) === "ready",
    });
  if (req.method !== "POST")
    return new Response(null, { status: 405, headers: { Allow: "GET, POST" } });
  if (!trusted) return Response.json({ error: "Forbidden" }, { status: 403 });
  const query = new URL(req.url).searchParams,
    id = query.get("id") ?? "",
    at = Number(query.get("at")),
    rate = Number(query.get("rate"));
  let audio = new Uint8Array(await req.arrayBuffer());
  if (
    !/^[a-f0-9-]{36}$/.test(id) ||
    !Number.isSafeInteger(at) ||
    at < 0 ||
    at % 2 ||
    audio.length % 2 ||
    !Number.isInteger(rate) ||
    rate < 8000 ||
    rate > 96_000
  )
    return Response.json({ error: "Not a recording." }, { status: 400 });
  const state = own ? await creditOf(own) : "low";
  let r = recordings.get(id);
  if (r && r.person !== person)
    return Response.json({ error: "Forbidden" }, { status: 403 });
  if (query.get("drop") === "1") {
    close(id);
    return Response.json({ state: "gone" });
  }
  if (!r) {
    if (at > 0) return Response.json({ state: "gone" });
    const others = [...recordings.values()].filter(
      (x) => x.person === person && !x.done,
    );
    if (!own || state !== "ready" || others.length >= PER_PERSON)
      return Response.json({ state: "off" });
    r = begin(id, person, rate, own);
  }
  clearTimeout(r.timer);
  r.timer = setTimeout(() => close(id), IDLE);
  if (!r.done && at <= r.size) {
    // A piece sent again after a lost answer is not heard twice.
    audio = audio.subarray(Math.min(audio.length, r.size - at));
    if (audio.length) {
      r.size += audio.length;
      if (r.size > CORRECTED * r.rate * 2) r.audio = null;
      r.audio?.push(audio);
      r.ear?.audio(audio);
    }
    if (!own || r.off || state === "low" || r.size > LONGEST * r.rate * 2) {
      const text = textOf(r);
      close(id);
      return Response.json({ state: "off", text });
    }
    if (query.get("end") === "1") r.done = finish(r, own);
  }
  if (r.done) return Response.json({ state: "done", text: await r.done });
  return Response.json({
    state: "live",
    size: r.size,
    sealed: join(...r.sealed),
    sealedAt: r.sealedAt,
    draft: r.draft,
  });
}
