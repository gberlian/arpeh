/** Owner 2 Dec: a decision the agent asks shows as a small card right under its answer in the chat, answerable
 * there; the answer comes back as the owner's own "You chose X" line. This adds the decisions a chat page names. */
import type { Decision, DecisionAnswer, InboxItem } from "./decisions.ts";

export type ChatDecision = { id: string; state: "pending" | "answered"; title: string; question: string;
  options: Decision["options"]; allowNote: boolean; questions?: Decision["questions"]; createdAt: string;
  answer?: DecisionAnswer; chose?: string };

/** "You chose X" in plain words: the option's label plus the note, or the questionnaire's answers in order. */
export function choseText(d: Decision, a: DecisionAnswer): string {
  if (a.answers) {
    const parts = (d.questions ?? []).map((q) => { const v = a.answers![q.key]; if (!v) return "";
      return [q.options?.find((o) => o.key === v.key)?.label ?? v.key, v.note].filter(Boolean).join(", "); }).filter(Boolean);
    return "You answered: " + parts.join("; ");
  }
  if (a.key === "dismissed") return "You dismissed it";
  const label = d.options.find((o) => o.key === a.key)?.label;
  const noteOnly = d.options.length === 1 && d.allowNote && /note|reply/i.test(d.options[0]!.key + " " + d.options[0]!.label);
  if (noteOnly || !label) return a.note ? "You answered: " + a.note : "You chose " + (label ?? a.key);
  return "You chose " + label + (a.note ? ": " + a.note : "");
}

const idOf = (ref: unknown) => String(ref ?? "").replace(/\.answer\.json$/, "");
type Page = { turns: any[] } & Record<string, unknown>;

/** Adds `decisions` (every decision the page names, by id) and `waiting` (pending ones, oldest first) to a harness
 * chat page, and turns the "decision answered" news into the owner's "You chose X". */
export function withDecisions<T extends Page>(page: T, items: readonly InboxItem[]): T & { decisions: Record<string, ChatDecision>; waiting: string[] } {
  const byId = new Map(items.filter((x) => x.decision && x.state !== "error").map((x) => [x.id, x]));
  const decisions: Record<string, ChatDecision> = {};
  const add = (id: string) => {
    const x = byId.get(id); if (!x?.decision || decisions[id]) return x;
    const d = x.decision;
    decisions[id] = { id, state: x.answer ? "answered" : "pending", title: d.title, question: d.question, options: d.options,
      allowNote: d.allowNote, ...(d.questions ? { questions: d.questions } : {}), createdAt: d.createdAt,
      ...(x.answer ? { answer: x.answer, chose: choseText(d, x.answer) } : {}) };
    return x;
  };
  const turns = page.turns.map((t) => {
    for (const match of String(t.text ?? "").matchAll(/\b(?:d-\d{8}T\d{6}-[\w-]+|oa-[a-z0-9-]+-[0-9a-f]{10,})\b/g)) add(match[0]);
    for (const f of t.facts ?? []) if (f.kind === "decision" && f.ref) add(f.ref);
    if (t.events?.length) {
      const events = t.events.map((e: any) => {
        if (e.kind !== "decision") return e;
        const id = idOf(e.ref); add(id);
        return decisions[id]?.chose ? { ...e, label: decisions[id]!.chose } : e;
      });
      // A turn woken only by the owner's answer shows that answer as the owner's own message.
      if (t.role === "owner" && !String(t.text ?? "").trim()) {
        const chose = events.filter((e: any) => e.kind === "decision" && /^You /.test(e.label));
        if (chose.length) return { ...t, text: chose.map((e: any) => e.label).join("\n\n"), events: events.filter((e: any) => !chose.includes(e)) };
      }
      return { ...t, events };
    }
    // An answer still waiting for the next turn reads as the owner's own message.
    if (t.role === "peer" && t.from === "decision") {
      const id = /^(\S+) answered:/.exec(String(t.text ?? ""))?.[1] ?? ""; add(id);
      if (decisions[id]?.chose) return { ...t, role: "owner", from: undefined, text: decisions[id]!.chose, decisionRef: id };
    }
    return t;
  });
  // Every question of this project still open, oldest first: the ones asked in the chat scroll to their card, the
  // board's own (onboarding) open in the decision window.
  const waiting = items.filter((x) => x.state === "pending" && x.decision)
    .sort((a, b) => Date.parse(a.decision!.createdAt) - Date.parse(b.decision!.createdAt)).map((x) => x.id);
  return { ...page, turns, decisions, waiting };
}

function answerSaid(d: Decision, a: DecisionAnswer): string {
  // A decision of several questions lists each question with the option chosen (owner 8 Dec).
  return a.answers ? (d.questions ?? []).flatMap((q) => { const v = a.answers![q.key]; if (!v?.key && !v?.note) return [];
      return ["\n- " + q.question + " " + [q.options?.find((o) => o.key === v.key)?.label ?? v.key, v.note].filter(Boolean).join(", ")]; }).join("") :
    a.key === "dismissed" ? "dismissed" : [d.options.find((o) => o.key === a.key)?.label ?? a.key, a.note].filter(Boolean).join(", ");
}
/** The turn an answered decision starts in the chat that asked it (owner 7 Dec: answering did not wake the agent).
 * Owner 23 Dec: a changed answer arrives once, with the old one beside it. */
export function answerMessage(d: Decision, a: DecisionAnswer, previous?: DecisionAnswer): string {
  if (!previous) return `${a.by ?? "The owner"} answered your decision '${d.title}': ${answerSaid(d, a)}`;
  const old = answerSaid(d, previous);
  return `${a.by ?? "The owner"} changed the answer to your decision '${d.title}' (${d.id}). Act on the new answer, and say in your reply what you change in work already done on the old one.\n\nNew answer: ${answerSaid(d, a)}\n\nOld answer: ${old.length > 4000 ? `${old.slice(0, 4000)}… (shortened; decision_answer_read ${d.id} gives it in full)` : old}`;
}
