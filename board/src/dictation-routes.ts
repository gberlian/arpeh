/** Dictation through the speech service VelenieBot uses. The page sends its microphone here in small pieces and gets the
 * text so far with every answer, so a dropped connection only delays words: what was not received is sent again.
 * The key stays in speech.json of this installation and never reaches the page. */
import { readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { steadyEar, type EarSession } from "voice-jsx-ai";
import { FishError, fishEar, fishTranscribe } from "voice-jsx-ai/fish";
import { installDir } from "./config.ts";
import { speakFish } from "./fish-speech.ts";
import { customKey } from "./harness/custom-urls.ts";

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

/** `voice`: the Fish Audio voice the personal agent speaks with. `russianOnly`: answers in another language are left to the
 * browser's voice. `dictation: false`: the key only speaks, and dictation, which costs credit, stays with the browser.
 * `speed`: another pace than 1, which only the paid model speaks. */
export type Speech = {
  key: string;
  url?: string;
  reserve?: number;
  voice?: string;
  russianOnly?: boolean;
  speed?: number;
  dictation?: boolean;
};
type Recording = {
  person: string;
  rate: number;
  size: number;
  audio: Uint8Array[] | null;
  sealed: string[];
  sealedAt: number;
  /** Bytes up to the last sound that was not silence. */
  soundAt: number;
  draft: string;
  off: boolean;
  ear?: EarSession;
  timer?: ReturnType<typeof setTimeout>;
  done?: Promise<string>;
};
const recordings = new Map<string, Recording>();

export function speech(): Speech | null {
  try {
    const own = JSON.parse(
      readFileSync(path.join(installDir(), "speech.json"), "utf8"),
    );
    return typeof own?.key === "string" && own.key ? own : null;
  } catch {
    return null;
  }
}

/** `unreadable`: the key is valid but has no permission to read the balance. */
export type Credit = "ready" | "low" | "refused" | "unreadable" | "unknown";
/** A valid key without the permission for this one request; a wrong key is answered with 401. */
const lacksScope = async (r: Response) =>
  r.status === 403 &&
  (await r.clone().text()).includes("api_key_scope_forbidden");
let credit: { key: string; at: number; state: Promise<Credit> } | undefined;
/** Whether the account has more than the reserve, asked at most once a minute. */
export function creditOf(own: Speech): Promise<Credit> {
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
          if (await lacksScope(r)) return "unreadable";
          if (r.status === 401 || r.status === 403) return "refused";
          if (r.status === 402) return "low";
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

/** Root mean square above which a fiftieth of a second is not silence. */
const SILENT = 0.005;
/** Bytes up to the end of the last sound in this piece; 0 when all of it is silent. */
function lastSound(pcm: Uint8Array, rate: number) {
  const view = new DataView(pcm.buffer, pcm.byteOffset, pcm.byteLength),
    step = Math.round(rate / 50) * 2;
  for (let end = pcm.length; end > 0; end -= step) {
    const from = Math.max(0, end - step);
    let sum = 0;
    for (let i = from; i < end; i += 2)
      sum += (view.getInt16(i, true) / 32768) ** 2;
    if (Math.sqrt(sum / ((end - from) / 2)) > SILENT) return end;
  }
  return 0;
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
    soundAt: 0,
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
async function finish(r: Recording, own: Speech, quick = false) {
  if (!r.size) return "";
  const ended = Date.now(),
    phrases = r.sealed.length,
    // Nothing is on its way when the last phrase is sealed and only silence followed it.
    unfinished = !!r.draft || r.soundAt > r.sealedAt,
    pause = new Uint8Array(Math.round(r.rate / 10) * 2);
  // A pause makes live recognition seal the last phrase.
  for (let i = 0; i < 25; i++) r.ear?.audio(pause);
  const audio = quick ? null : r.audio;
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
    unfinished &&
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
      ready:
        !!own && own.dictation !== false && (await creditOf(own)) === "ready",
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
  const state = own && own.dictation !== false ? await creditOf(own) : "low";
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
      const sound = lastSound(audio, r.rate);
      if (sound) r.soundAt = r.size + sound;
      r.size += audio.length;
      if (r.size > CORRECTED * r.rate * 2) r.audio = null;
      r.audio?.push(audio);
      r.ear?.audio(audio);
    }
    if (
      !own ||
      r.off ||
      state === "low" ||
      state === "refused" ||
      state === "unreadable" ||
      r.size > LONGEST * r.rate * 2
    ) {
      const text = textOf(r);
      close(id);
      return Response.json({ state: "off", text });
    }
    if (query.get("end") === "1")
      r.done = finish(r, own, query.get("quick") === "1");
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

export const SPEECH_SERVICE_ROUTE = "/api/board/speech-service";

/** The owner's Settings. GET: whether a key is saved and usable. POST {key}: saved only after the service accepts it; an
 * empty key removes it. No answer contains the key. */
export async function handleSpeechService(
  req: Request,
  trusted: boolean,
): Promise<Response> {
  const status = async () => {
    const own = speech(),
      state = own ? await creditOf(own) : "unknown";
    return Response.json({
      set: !!own,
      state:
        own?.dictation === false && state !== "refused" ? "voice only" : state,
    });
  };
  if (req.method === "GET") return status();
  if (req.method !== "POST")
    return new Response(null, { status: 405, headers: { Allow: "GET, POST" } });
  if (!trusted) return Response.json({ error: "Forbidden" }, { status: 403 });
  const file = path.join(installDir(), "speech.json"),
    old = speech();
  try {
    const body = (await req.json().catch(() => ({}))) as {
      key?: unknown;
      voice?: unknown;
    };
    if (body.key === "") {
      rmSync(file, { force: true });
      return status();
    }
    const next: Speech = { ...old, key: customKey(body.key) };
    if (typeof body.voice === "string" && /^[a-f0-9]{32}$/.test(body.voice))
      next.voice = body.voice;
    const answer = await fetch(
      (next.url ?? "https://api.fish.audio") + "/wallet/self/api-credit",
      {
        headers: { Authorization: "Bearer " + next.key },
        signal: AbortSignal.timeout(8000),
      },
    ).catch(() => null);
    const unreadable = !!answer && (await lacksScope(answer));
    if (!unreadable && (answer?.status === 401 || answer?.status === 403))
      throw Error("Fish Audio did not accept this key. Nothing was saved.");
    if (unreadable) {
      // The balance says nothing about this key, so it has to speak one word, which costs nothing or a hundredth of a cent.
      try {
        await speakFish(
          next,
          "Hello.",
          AbortSignal.timeout(12_000),
          async () => "unreadable",
          () => {},
        );
      } catch (error) {
        throw Error(
          error instanceof FishError &&
            [400, 401, 403, 404].includes(error.status)
            ? "Fish Audio does not let this key speak with the saved voice. Nothing was saved."
            : "Fish Audio did not answer. Nothing was saved; try again.",
        );
      }
    } else if (!answer || (!answer.ok && answer.status !== 402))
      throw Error("Fish Audio did not answer. Nothing was saved; try again.");
    const temp = file + "." + crypto.randomUUID();
    writeFileSync(temp, JSON.stringify(next) + "\n", { mode: 0o600 });
    renameSync(temp, file);
    credit = undefined;
    return status();
  } catch (error) {
    return Response.json({ error: (error as Error).message }, { status: 400 });
  }
}
