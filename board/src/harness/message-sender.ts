/** Owner 25 Dec: every message in a chat shows who really sent it. A person's message carries their name; another agent's
 * starts with the label its board wrote ("[from infra workspace agent]"), also when it came from another board. */
const LABEL =
  /^\s*(?:\(This request [^)]*\)\s*)?\[(?:from ([^\]\n]{1,60}'s personal agent)|(?:from ([a-z0-9][a-z0-9-]{0,63})(?: workspace,)? )?(workspace agent|[^\]\n]{1,80}project's agent))\]/i;
export function forwardedFrom(text: unknown): string | undefined {
  const found = LABEL.exec(String(text ?? ""));
  return found ? found.slice(1).filter(Boolean).join(" · ") : undefined;
}
/** The label itself, so that a changed request keeps its sender. */
export const agentLabel = (text: unknown) =>
  LABEL.exec(String(text ?? ""))?.[0].trim();
/** Until 25 Dec a decision answer was saved without who gave it. Such an answer is never passed off as the owner's. */
export const DECISION_ANSWER =
  /^The owner (?:answered your decision|changed the answer to your decision) /;
/** Nothing means the owner wrote it. */
export const messageSender = (m: {
  by?: string;
  byOwner?: boolean;
  source?: string;
  text?: unknown;
}): string | undefined =>
  m.source
    ? "Board"
    : m.by ||
      forwardedFrom(m.text) ||
      (!m.byOwner && DECISION_ANSWER.test(String(m.text ?? ""))
        ? "Decision answer · sender not recorded"
        : undefined);
