/** How each spoken answer of a personal agent was heard: how much was played, by which voice and why it ended. It never holds
 * a word of the conversation, so the owner can read it for every person. */
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { installDir } from "./config.ts";
import { loginOf } from "./harness/personal-login.ts";

const REASONS = [
  "finished",
  "spoke",
  "press",
  "noise",
  "error",
  "left",
] as const;
/** What the page tells when the voice ended. */
export type Heard = {
  played: number;
  why: string;
  voice: string;
  holds: number;
  error: string;
  ms: number;
};
export type VoiceAnswer = {
  at: string;
  person: string;
  device: string;
  sentences: number;
  /** Part of the answer that was played, 0 to 1. Missing when the page closed before it could tell. */
  share?: number;
  voice: string;
  /** Told by the board, not the page: the service's voice, and why the service gave no sound. */
  used?: string;
  service?: string;
  /** The voice models that spoke, and dollars paid for the whole answer. */
  model?: string;
  cost?: number;
  why: (typeof REASONS)[number] | "unknown";
  /** How often a sound made the voice wait and it went on. */
  holds: number;
  error: string;
  seconds: number;
};
const MOST = 500;
const NL = String.fromCharCode(10);
const file = () => path.join(installDir(), "voice-answers.jsonl");
const number = (value: unknown, most: number) =>
  Math.min(most, Math.max(0, Number(value) || 0));
// The page is untrusted. No transcript, voice name or free-form exception may enter the log.
const ERRORS = new Set([
  "audio",
  "voice",
  "no Russian voice",
  "the voice never ended",
  "early end",
  "this browser has no voice",
  "NotAllowedError",
  "NotSupportedError",
  "audio-busy",
  "audio-hardware",
  "network",
  "interrupted",
  "canceled",
  "synthesis-unavailable",
  "synthesis-failed",
  "language-unavailable",
  "voice-unavailable",
  "text-too-long",
  "invalid-argument",
  "not-allowed",
]);
const VOICES = ["speech service", "browser", "none"];

export function voiceAnswers(): VoiceAnswer[] {
  if (!existsSync(file())) return [];
  return readFileSync(file(), "utf8")
    .split(NL)
    .flatMap((row) => {
      try {
        return row ? [JSON.parse(row) as VoiceAnswer] : [];
      } catch {
        return [];
      }
    });
}
export const voicePerson = (folder: string) =>
  folder === "owner" ? "Owner" : (loginOf(folder)?.name ?? "Removed login");

/** The browser and system of a request, in words. */
export function deviceOf(agent: string) {
  const browser = /Edg/.test(agent)
      ? "Edge"
      : /YaBrowser/.test(agent)
        ? "Yandex"
        : /OPR\//.test(agent)
          ? "Opera"
          : /Firefox|FxiOS/.test(agent)
            ? "Firefox"
            : /Chrome|CriOS/.test(agent)
              ? "Chrome"
              : /Safari/.test(agent)
                ? "Safari"
                : "Unknown browser",
    system = /iPhone|iPad/.test(agent)
      ? "iPhone or iPad"
      : /Android/.test(agent)
        ? "Android"
        : /Windows/.test(agent)
          ? "Windows"
          : /Mac OS X/.test(agent)
            ? "Mac"
            : /Linux/.test(agent)
              ? "Linux"
              : "unknown system";
  return browser + " on " + system;
}

export function keepVoiceAnswer(o: {
  person: string;
  device: string;
  sentences: number;
  length: number;
  used?: string;
  service?: string;
  model?: string;
  cost?: number;
  heard?: Heard;
}) {
  const h = o.heard,
    why = REASONS.find((reason) => reason === h?.why) ?? "unknown",
    voices = String(h?.voice ?? "")
      .split(" + ")
      .filter((voice) => VOICES.includes(voice));
  const row: VoiceAnswer = {
    at: new Date().toISOString(),
    person: o.person,
    device: o.device,
    sentences: o.sentences,
    ...(h && o.length
      ? { share: +number(h.played / o.length, 1).toFixed(2) }
      : {}),
    voice: [...new Set(voices)].join(" + ") || "unknown",
    ...(o.used ? { used: o.used } : {}),
    ...(o.service ? { service: o.service } : {}),
    ...(o.model ? { model: o.model } : {}),
    ...(o.cost ? { cost: +o.cost.toFixed(6) } : {}),
    why,
    holds: number(h?.holds, 99),
    // A code of the browser, never free text of a conversation.
    error: h?.error ? (ERRORS.has(h.error) ? h.error : "voice") : "",
    seconds: +(number(h?.ms, 3_600_000) / 1000).toFixed(1),
  };
  const rows = [...voiceAnswers(), row].slice(-MOST),
    temp = file() + "." + process.pid + ".tmp";
  writeFileSync(temp, rows.map((r) => JSON.stringify(r)).join(NL) + NL, {
    mode: 0o600,
  });
  renameSync(temp, file());
  return row;
}
