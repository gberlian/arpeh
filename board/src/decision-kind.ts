type AskedOption = { label?: string; detail?: string };
/** What tells a question from a choice: the title and the options, as the decision stores them. */
export type AskedDecision = {
  title?: string;
  options?: AskedOption[];
  questions?: { options?: AskedOption[] }[];
};

const took = (option: AskedOption) =>
  /[(]taken\b|\bI took\b|^\W*taken\b/i.test(option.label ?? "") ||
  /^\W*taken\b|\bI took (this|it)\b/i.test(option.detail ?? "");
const asked = (decision: AskedDecision) =>
  decision.questions?.length
    ? decision.questions
    : [{ options: decision.options }];

/** A choice the agent already took and left for review blocks nothing. A decision with one open question in it still needs an answer. */
export function choiceTaken(decision?: AskedDecision | null) {
  if (!decision) return false;
  if (/\bI took\b/i.test(decision.title ?? "")) return true;
  return asked(decision).every((question) => !!question.options?.some(took));
}

/** What was taken, one label per question, without the words that mark it. */
export function takenLabels(decision?: AskedDecision | null) {
  return asked(decision ?? {}).flatMap((question) => {
    const label = question.options?.find(took)?.label ?? "";
    const plain = label
      .replace(/^\W*taken\b:?\s*/i, "")
      .replace(/\s*[(][^)]*\b(taken|I took)\b[^)]*[)]/i, "")
      .trim();
    return plain ? [plain] : [];
  });
}
