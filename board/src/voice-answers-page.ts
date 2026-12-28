/** The owner's view of how spoken answers were heard, on the Stats page. It holds no word of any conversation. */
import {
  voiceAnswers,
  voicePerson,
  type VoiceAnswer,
} from "./voice-answers.ts";

const esc = (v: unknown) =>
  String(v ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ]!,
  );
const WHY: Record<VoiceAnswer["why"], string> = {
  finished: "Playback finished",
  spoke: "The person spoke over it",
  press: "The person pressed",
  noise: "A noise stopped it",
  error: "The voice failed",
  left: "The person left the page",
  unknown: "Not known: the page closed or lost its connection",
};
/** The newest first, with the person's name in place of their folder. */
export const voiceRecords = () =>
  voiceAnswers()
    .slice(-100)
    .reverse()
    .map((row) => ({ ...row, person: voicePerson(row.person) }));

const MODELS: Record<string, string> = {
  "s3-pro-free": "S3 Pro Free",
  "s3-pro": "S3 Pro",
};
/** The voice that spoke, the start of its Fish Audio ID, its model with the price paid, and why Fish Audio did not speak. */
const voiceName = (r: VoiceAnswer) =>
  r.voice.replace(
    "speech service",
    "Fish Audio" +
      (r.used ? " " + r.used.slice(0, 8) : "") +
      (r.model
        ? ", " +
          r.model
            .split(" + ")
            .map((model) => MODELS[model] ?? model)
            .join(" + ")
        : "") +
      (r.cost ? ", $" + r.cost.toFixed(4) : ""),
  ) +
  (r.service
    ? r.service === "no key"
      ? " (no Fish Audio key)"
      : r.service === "not Russian"
        ? " (Fish Audio speaks only Russian here)"
        : " (Fish Audio: " + r.service + ")"
    : "");

export function voiceSection() {
  const rows = voiceRecords()
    .map(
      (r) =>
        `<tr><td><time datetime="${esc(r.at)}">${esc(r.at.slice(0, 19).replace("T", " "))} UTC</time></td><td>${esc(r.person)}</td><td>${r.share === undefined ? "—" : Math.round(r.share * 100) + "%"}</td><td>${esc(WHY[r.why] ?? r.why)}${r.error ? " (" + esc(r.error) + ")" : ""}</td><td>${esc(voiceName(r))}</td><td>${r.holds}</td><td>${esc(r.device)}</td></tr>`,
    )
    .join("");
  return `<section id="voice-answers"><header class="line"><h2>Spoken answers of personal agents</h2><small>Last 100 · Played is estimated from playback progress, not microphone sound.</small></header><div class="scroll" tabindex="0" role="region" aria-label="Spoken answers"><table><thead><tr><th>When</th><th>Person</th><th>Played</th><th>Why it ended</th><th>Voice</th><th>Paused by a sound</th><th>Device</th></tr></thead><tbody>${rows || '<tr><td colspan="7" class="empty">No spoken answer recorded yet</td></tr>'}</tbody></table></div><script>for(const t of document.querySelectorAll("#voice-answers time"))t.textContent=new Date(t.dateTime).toLocaleString()</script></section>`;
}
