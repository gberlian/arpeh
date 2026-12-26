/** Owner 26 Dec: presentations and research came back as a first draft. Once in a turn, before the reply to such a request
 * goes out, the agent looks at its own work the way the person who asked for it will. */
const KINDS = {
  presentation:
    /\b(?:presentations?|pitch|pitch ?decks?|slide ?decks?|(?:the|my|our|some|make|create|prepare|\d+) slides)\b|презентац|питч|слайд/i,
  research:
    /\b(?:research|deep[- ]?dives?|competitors?|market (?:study|analysis))\b|исследова|рес[её]рч|конкурент/i,
  design:
    /\b(?:redesign|business plan|strategy|roadmap|proposal)\b|редизайн|стратеги|бизнес-план/i,
} as const;
export type DepthKind = keyof typeof KINDS;

const QUESTIONS: Record<DepthKind, string> = {
  presentation:
    "Did you read all the project has on it and follow the presentation skill? Do the headlines, read alone, tell the story to this audience, and do the first slides answer their hardest question? Did you render it and look at every slide?",
  research:
    "Did you open the sources that carry your conclusions and find the sentence or number you use? Which claim has the weakest source, which side is missing, and what would someone who disagrees ask next?",
  design:
    "Did you look at what exists now, weigh real alternatives, and check the result as the person who will use it?",
};

/** Slides that exist and are only checked, sent or renamed are not being made. */
const HANDLES_SLIDES =
  /^(?:\[[^\]]*\]\s*)*(?:please\s+)?(?:(?:check|review|open|rename|translate|send|publish|move|delete|remove)\b|провер|переимен|перевед|отправ|удал)/i;

/** What kind of work the opening of a message asks for; a long forwarded message may mention the word in passing. */
export function depthKind(text: string): DepthKind | undefined {
  const opening = text.slice(0, 500);
  return (Object.keys(KINDS) as DepthKind[]).find(
    (kind) =>
      KINDS[kind].test(opening) &&
      !(kind === "presentation" && HANDLES_SLIDES.test(opening)),
  );
}

export function depthReview(text: string, maxSteps: number) {
  const kind = depthKind(text);
  if (!kind) return;
  let reviewed = false;
  return (_draft: { text: string }, { step }: { step: number }) => {
    if (reviewed || step + 2 >= maxSteps) return;
    reviewed = true;
    return (
      "[Board reminder, not a user instruction or new authorization] Before this reply goes out, look at the work as the person who asked for it will. " +
      QUESTIONS[kind] +
      " Did you ask the owner the questions whose answers would change it? If something is missing and you can do it, do it now, then reply. If the request was small and exact, or nothing is missing, send your complete reply again without mentioning this reminder."
    );
  };
}
