/** The voice of Fish Audio: S3 Pro, free while the free version answers and paid when it does not. A sentence is handed on
 * only when all its sound is here, so moving it to the paid model neither loses nor repeats a word. */
import { FishError, fishVoice } from "voice-jsx-ai/fish";
import type { Credit, Speech } from "./dictation-routes.ts";

// A misspelled name is served and billed as s3-pro.
export const FREE_VOICE = "s3-pro-free";
export const PAID_VOICE = "s3-pro";
/** Dollars for one UTF-8 byte of text. A refused request is not billed. */
const PRICE = 15 / 1_000_000;
/** The free model has this long to begin, and a whole sentence this long to arrive, ms. */
const BEGIN = 2500,
  WHOLE = 8000;
/** After a failure the free model is left alone this long, ms. */
const REST = 10 * 60_000;

/** 0: the free model answers. Otherwise when it may be tried again. */
let resting = 0;
let probing = false;

async function sound(
  own: Speech,
  model: string,
  text: string,
  signal: AbortSignal,
  begin: number,
  billed: (dollars: number) => void = () => {},
) {
  const wait = new AbortController(),
    late = setTimeout(() => wait.abort(), begin);
  try {
    const { mime, chunks } = await fishVoice({
      apiKey: own.key,
      baseUrl: own.url,
      voice: own.voice,
      model,
      speed: model === PAID_VOICE ? own.speed : undefined,
    }).stream!(
      text,
      AbortSignal.any([signal, wait.signal, AbortSignal.timeout(WHOLE)]),
    );
    if (model === PAID_VOICE) billed(Buffer.byteLength(text) * PRICE);
    const parts: Uint8Array[] = [];
    for await (const part of chunks) {
      clearTimeout(late);
      parts.push(part);
    }
    if (!parts.length) throw new FishError(0, "Fish Audio sent no sound");
    return { bytes: Buffer.concat(parts), mime, model };
  } finally {
    clearTimeout(late);
  }
}

/** Asks the free model for one word while the paid one speaks, so nobody waits to learn that it is still down. */
async function probe(own: Speech) {
  if (probing) return;
  probing = true;
  try {
    await sound(own, FREE_VOICE, "Да.", AbortSignal.timeout(WHOLE), BEGIN);
    resting = 0;
  } catch {
    resting = Date.now() + REST;
  } finally {
    probing = false;
  }
}

/** `billed` is told what a sentence costs as soon as the paid model accepts it, even when its sound is not used. */
export async function speakFish(
  own: Speech,
  text: string,
  signal: AbortSignal,
  credit: () => Promise<Credit>,
  billed: (dollars: number) => void,
) {
  const balance = credit(),
    // The free model refuses any other speed.
    plain = !own.speed || own.speed === 1;
  if (plain && (!resting || (await balance) === "low")) {
    try {
      const spoken = await sound(own, FREE_VOICE, text, signal, BEGIN);
      resting = 0;
      return spoken;
    } catch (error) {
      if (
        signal.aborted ||
        (error instanceof FishError && error.status === 401)
      )
        throw error;
      resting = Date.now() + REST;
    }
  } else if (plain && Date.now() > resting) void probe(own);
  if ((await balance) === "low")
    throw new FishError(402, "Fish Audio is low on credit");
  return sound(own, PAID_VOICE, text, signal, WHOLE, billed);
}
