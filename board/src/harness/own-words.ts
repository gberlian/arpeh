import { archivedChat } from "../board-tasks.ts";
/** What one person wrote and decided themselves, in the workspaces they can open. Owner 27 Dec: the personal agent draws on
 * how this person arrived at a thought, so words of teammates, agents and the board are never passed off as theirs. */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import {
  DecisionService,
  type Decision,
  type DecisionAnswer,
} from "../decisions.ts";
import {
  DECISION_ANSWER,
  forwardedFrom,
  messageSender,
} from "./message-sender.ts";
import { traceText } from "./trace-privacy.ts";

export type OwnWord = {
  at: string;
  where: string;
  text: string;
  /** It was not recorded who wrote it. */
  unsure?: boolean;
};
type Message = {
  at?: string;
  text?: string;
  by?: string;
  author?: string;
  byOwner?: boolean;
  source?: string;
};

const seen = new Map<string, { sig: string; message: Message }>();
function message(file: string): Message {
  try {
    const { size, mtimeMs } = statSync(file),
      sig = size + ":" + mtimeMs,
      known = seen.get(file);
    if (known?.sig === sig) return known.message;
    const { at, text, by, author, byOwner, source } = JSON.parse(
      readFileSync(file, "utf8"),
    );
    const message = { at, text, by, author, byOwner, source };
    seen.set(file, { sig, message });
    return message;
  } catch {
    return {};
  }
}

/** An answer to a decision is read from the decision itself, where the question stands beside it. */
// person: "owner", a teammate's mark in that workspace (authorIn), or "anyone" in a private conversation.
const wrote = (person: string, m: Message) =>
  !!m.text?.trim() &&
  !m.source &&
  !DECISION_ANSWER.test(m.text) &&
  (person === "anyone" ||
    (person === "owner"
      ? !messageSender(m)
      : m.author === person && !forwardedFrom(m.text)));

/** The person's messages in every chat of one workspace folder, oldest first. */
export function ownMessages(
  folder: string,
  person: string,
  where = path.basename(folder),
): OwnWord[] {
  const chats = path.join(folder, ".board", "harness", "chats");
  if (!existsSync(chats)) return [];
  return readdirSync(chats)
    .flatMap((chat) => {
      const turns = path.join(chats, chat, "turns");
      if (!existsSync(turns) || archivedChat(folder, chat)) return [];
      return readdirSync(turns)
        .filter((file) => /^[a-f0-9-]{36}[.]json$/.test(file))
        .map((file) => message(path.join(turns, file)))
        .filter((m) => wrote(person, m))
        .map((m) => ({ at: String(m.at ?? ""), where, text: m.text!.trim() }));
    })
    .sort((a, b) => a.at.localeCompare(b.at));
}

/** The person's answers to decisions. Early answers do not say who gave them, and that is said. */
/** What was chosen, in the words of the options, one line for each question. */
export function answerWords(decision: Decision, answer: DecisionAnswer) {
  const label = (key?: string, options = decision.options) =>
    options?.find((option) => option.key === key)?.label ?? key ?? "";
  return answer.answers
    ? Object.entries(answer.answers).map(([key, given]) => {
        const asked = decision.questions?.find((q) => q.key === key);
        return (
          (asked?.question ?? key) +
          " -> " +
          [label(given.key, asked?.options), given.note]
            .filter(Boolean)
            .join("; ")
        );
      })
    : [[label(answer.key), answer.note].filter(Boolean).join("; ")];
}
export function ownDecisions(
  root: string,
  ray: string,
  person: string,
): OwnWord[] {
  return new DecisionService(root).list([ray]).flatMap((item) => {
    const { decision, answer } = item;
    if (!decision || !answer || answer.key === "dismissed") return [];
    const unknown = !answer.by && !answer.owner;
    if (person === "owner" ? !!answer.by : answer.author !== person) return [];
    const chosen = answerWords(decision, answer);
    return [
      {
        at: answer.at,
        where:
          ray +
          ", answer to a decision" +
          (unknown ? " (who answered was not recorded)" : ""),
        text: decision.title + ": " + chosen.join(" | "),
        unsure: unknown,
      },
    ];
  });
}

const wordsIn = (text: string) => [
  ...new Set(
    text
      .toLowerCase()
      .replaceAll("ё", "е")
      .match(/[\p{L}\p{N}]{4,}/gu) ?? [],
  ),
];
/** The same word with another ending, in Russian as in English. */
function sameWord(a: string, b: string) {
  let n = 0;
  while (n < a.length && a[n] === b[n]) n++;
  return n >= 4 && n >= Math.max(a.length, b.length) - 3;
}

/** Keys, passwords and private links stay on the board: no earlier word reaches a model with one. */
export const masked = (word: OwnWord): OwnWord => ({
  ...word,
  text: traceText(word.text)
    .replace(/\b\d{8,10}:[\w-]{30,}/g, "[redacted]")
    .replace(/https?:\/\/\S*\/join\/\S+/g, "[private link]"),
});

export const ownLine = (word: OwnWord, from = 0, length = 320) => {
  const start = Math.max(0, from - length / 3),
    part = word.text.slice(start, start + length).replace(/\s+/g, " ");
  return (
    "- " +
    word.at.slice(0, 10) +
    ", " +
    word.where +
    ": " +
    (start ? "…" : "") +
    part +
    (start + length < word.text.length ? "…" : "")
  );
};

/** The earlier passages that share the rarest words with what the person says now, oldest first.
 * A long message speaks of many things, so each stretch of it is weighed on its own. */
export function fitting(words: OwnWord[], now: string, most = 6): string[] {
  const asked = wordsIn(now).filter(
      (word, i, all) => all.findIndex((other) => sameWord(other, word)) === i,
    ),
    rows = words
      .filter((word) => !word.unsure)
      .map(masked)
      .map((word) => ({
        word,
        parts: [...word.text.matchAll(/[\s\S]{1,300}(?=\s|$)/g)].map((part) => {
          const has = wordsIn(part[0]);
          return {
            part,
            hits: asked.filter((a) => has.some((b) => sameWord(a, b))),
          };
        }),
      })),
    long = rows.length >= 50,
    // In a long history a word that stands in every twentieth message says nothing.
    weight = new Map(
      asked.map((a) => {
        const times = rows.filter((row) =>
          row.parts.some((part) => part.hits.includes(a)),
        ).length;
        return [
          a,
          long && times > rows.length / 20
            ? 0
            : Math.log(1 + rows.length / Math.max(1, times)),
        ] as const;
      }),
    );
  return rows
    .flatMap(({ word, parts }) => {
      const [best] = parts
        .map(({ part, hits }) => {
          const telling = hits.map((a) => weight.get(a)!).filter(Boolean);
          return {
            word,
            part,
            telling: telling.length,
            score: telling.reduce((sum, w) => sum + w, 0),
          };
        })
        .sort((a, b) => b.score - a.score);
      // One shared word is chance once there are many messages.
      return best && best.telling >= (long ? 2 : 1) ? [best] : [];
    })
    .sort((a, b) => b.score - a.score || b.word.at.localeCompare(a.word.at))
    .slice(0, most)
    .sort((a, b) => a.word.at.localeCompare(b.word.at))
    .map(({ word, part }) =>
      ownLine({
        ...word,
        text:
          (part.index ? "…" : "") +
          part[0].trim() +
          (part.index + part[0].length < word.text.length ? "…" : ""),
      }),
    );
}

const plain = (text: string) =>
  text
    .toLowerCase()
    .replaceAll("ё", "е")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
/** The quotes that the person never wrote; case and punctuation do not matter. */
export function notTheirs(quotes: string[], words: OwnWord[]) {
  const all = words.map((word) => " " + plain(word.text) + " ");
  return quotes.filter((quote) => {
    const wanted = plain(quote);
    return !wanted || !all.some((text) => text.includes(" " + wanted + " "));
  });
}
