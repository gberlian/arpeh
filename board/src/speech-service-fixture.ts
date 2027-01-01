/** A stand-in for the speech service: recognition of numbered words, the account's credit and a voice. */
import { decode, encode } from "@msgpack/msgpack";

export const KEY = "speech-key-not-for-the-page";
/** May speak, but not read the balance. */
export const NARROW_KEY = "speech-key-without-the-balance";

/** A tone as a WAV file: half a second loud, half a second almost silent, and so on. */
function tone(seconds: number) {
  const rate = 8000,
    wav = Buffer.alloc(44 + rate * seconds * 2);
  wav.write("RIFF", 0);
  wav.writeUInt32LE(wav.length - 8, 4);
  wav.write("WAVEfmt ", 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(rate, 24);
  wav.writeUInt32LE(rate * 2, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write("data", 36);
  wav.writeUInt32LE(wav.length - 44, 40);
  for (let i = 0; i < rate * seconds; i++)
    wav.writeInt16LE(
      Math.round((i % rate < rate / 2 ? 6000 : 60) * Math.sin(i / 4)),
      44 + i * 2,
    );
  return wav;
}

/** Hears numbered words: word n is a constant level of n/40 for 0.35 s, words are apart by silence, 0.6 s of silence ends
 * a phrase. A busy computer cuts short gaps into the simulated microphone, so silence under 0.08 s belongs to the word.
 * A click of one or two frames, as when the agent's voice is cut off, is no sound: the silence around it goes on.
 * A word that lasts too long was sent twice and is heard twice. */
function listener(rate: number, sealed: () => void, word: (n: number) => void) {
  const frame = Math.round(rate / 100);
  let sum = 0,
    count = 0,
    silent = 8,
    length = 0,
    told = 0,
    open = false;
  let levels = new Map<number, number>();
  /** Loud frames after a silence that may still be a click. */
  let fresh: number[] = [];
  return (pcm: Uint8Array) => {
    const view = new DataView(pcm.buffer, pcm.byteOffset, pcm.byteLength);
    for (let i = 0; i + 1 < pcm.length; i += 2) {
      sum += view.getInt16(i, true);
      if (++count < frame) continue;
      const level = Math.round((sum / count / 32768) * 40);
      sum = count = 0;
      if (level === 0) {
        silent += fresh.length + 1;
        fresh = [];
        if (silent >= 60 && open) {
          open = false;
          sealed();
        }
        continue;
      }
      fresh.push(level);
      if (silent && fresh.length < 3) continue;
      if (silent >= 8) {
        levels = new Map();
        length = told = 0;
      } else length += silent;
      silent = 0;
      for (const now of fresh) {
        length++;
        const heard = (levels.get(now) ?? 0) + 1;
        levels.set(now, heard);
        if ((!told && heard === 15) || (told === 1 && length > 43)) {
          told++;
          open = true;
          word(now);
        }
      }
      fresh = [];
    }
  };
}
export function speechService() {
  const control = {
    credit: "5",
    terms: [] as string[],
    spoken: [] as string[],
    /** The voice and model each sentence was asked with. */
    asked: [] as { voice?: string; model: string | null; speed?: number }[],
    /** Another status than 200 refuses to speak. */
    speaks: 200,
    /** The free model alone: another status refuses, 0 never answers. */
    free: 200,
    /** Refuses only these sentences, with status 503. */
    refuses: undefined as ((text: string) => boolean) | undefined,
    files: 0,
    /** The sound of a sentence; a tone when it gives none. */
    voice: undefined as ((text: string) => Buffer | undefined) | undefined,
    sockets: new Set<any>(),
  };
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(req, server) {
      const narrow =
        req.headers.get("authorization") === "Bearer " + NARROW_KEY;
      if (!narrow && req.headers.get("authorization") !== "Bearer " + KEY)
        return new Response(null, { status: 401 });
      const p = new URL(req.url).pathname;
      if (p === "/v1/asr/realtime")
        return server.upgrade(req, { data: {} as any })
          ? undefined
          : new Response(null, { status: 400 });
      if (p === "/v1/tts") {
        const { text, reference_id, prosody } = (await req
          .json()
          .catch(() => ({}))) as any;
        if (control.refuses?.(text)) return new Response(null, { status: 503 });
        if (control.speaks !== 200)
          return new Response(null, { status: control.speaks });
        if (
          req.headers.get("model") === "s3-pro-free" &&
          control.free !== 200
        ) {
          if (!control.free) await Bun.sleep(9000);
          return new Response(null, { status: control.free || 504 });
        }
        control.asked.push({
          voice: reference_id,
          model: req.headers.get("model"),
          speed: prosody?.speed,
        });
        control.spoken.push(text);
        return new Response(new Uint8Array(control.voice?.(text) ?? tone(3)), {
          headers: { "content-type": "audio/mpeg" },
        });
      }
      if (p === "/wallet/self/api-credit" && narrow)
        return Response.json(
          { code: "api_key_scope_forbidden" },
          { status: 403 },
        );
      if (p === "/wallet/self/api-credit")
        return Response.json({ credit: control.credit });
      if (p === "/v1/asr") {
        const form = await req.formData(),
          words: string[] = [];
        const wav = new Uint8Array(
          await (form.get("audio") as Blob).arrayBuffer(),
        );
        control.files++;
        control.terms = form.getAll("keyterms").map(String);
        listener(
          new DataView(wav.buffer).getUint32(24, true),
          () => {},
          (n) => words.push("W" + n),
        )(wav.subarray(44));
        return Response.json({ text: words.join(" ") });
      }
      return new Response(null, { status: 404 });
    },
    websocket: {
      open(ws: any) {
        control.sockets.add(ws);
      },
      close(ws: any) {
        control.sockets.delete(ws);
      },
      message(ws: any, raw: any) {
        const m: any = decode(new Uint8Array(raw)),
          say = (x: object) => ws.send(encode(x));
        if (m.type === "config") {
          let words: string[] = [];
          ws.data.hear = listener(
            m.audio.sample_rate,
            () => {
              say({ type: "committed", text: words.join(" ") });
              words = [];
            },
            (n) => {
              words.push("w" + n);
              say({ type: "draft", text: words.join(" ") });
            },
          );
          say({ type: "session_started" });
        } else if (m.type === "audio") ws.data.hear(m.data);
      },
    },
  });
  return {
    control,
    url: "http://127.0.0.1:" + server.port,
    stop: () => server.stop(true),
  };
}
