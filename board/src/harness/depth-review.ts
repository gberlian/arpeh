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

type Ran = { kind: string; name?: string; input?: unknown };
type Review = (
  draft: { text: string },
  context: { step: number },
) => string | undefined;
/** A search, or a page outside our own machines. */
const OUTSIDE =
  /search[.]ts [^|;&<>]|https?:[/][/](?!localhost|127[.]|0[.]0[.]0[.]0|[a-z0-9.-]*arpeh[.]xyz|api[.]github[.]com)/i;
/** Looking back or opening a guide is no evidence for an answer. */
const LOOKS_BACK = new Set(
  "message_search history_sql turn_read turn_review skill_read checkpoint context_fold".split(
    " ",
  ),
);
const ASKS = new Set(
  "is are does do did can could should shall what which how why who where when will would стоит можно нужно как какой какая какие какое почему зачем что где когда сколько правда ли".split(
    " ",
  ),
);
/** "Do I need a visa" asks; "Do each one and report" is a request. */
const asks = (said: string[]) =>
  ASKS.has(said[0]!) &&
  (said[0] !== "do" || /^(i|you|we|they|people|any)$/.test(said[1] ?? ""));
const OURS = new Set(
  "our we board repo repository commit commits project projects workspace workspaces agent agents arpeh deploy deployed release code page button server card cards chat tab tabs ui test tests branch bug requirement requirements document documents decision decisions наш наша наши мы доска проект проекта агент агенты код сервер кнопка страница карточка чат".split(
    " ",
  ),
);
const EVERYDAY =
  /health|body|skin|pain|sleep|vitamin|supplement|diet|fasting|exercise|medic|doctor|pregnan|symptom|visa|tax|rent|flight|hotel|restaurant|здоров|тело|тела|кож|боль|болит|спать|витамин|диет|голода|трениров|врач|лекарств|виза|налог|аренд/i;

function outsideQuestion(text: string) {
  let plain = text.trim();
  while (plain.startsWith("[") && plain.includes("]"))
    plain = plain.slice(plain.indexOf("]") + 1).trim();
  const said = plain
    .toLowerCase()
    .split(/[^a-zа-яё0-9]+/)
    .filter(Boolean);
  if (said.length < 4 || said.length > 120) return;
  if (
    !plain.includes("?") &&
    !asks(said) &&
    !/good idea|worth it|better to|стоит ли|можно ли|что лучше/i.test(plain)
  )
    return;
  return {
    everyday: EVERYDAY.test(plain),
    ours: said.some((word) => OURS.has(word)),
  };
}

/** Owner 27 Dec: a short health question was answered from the model itself. A question about the outside world whose turn
 * opened no outside source goes back for research once; questions about our own work are left alone. */
export function outsideReview(
  text: string,
  maxSteps: number,
  ran: () => Ran[],
): Review | undefined {
  const question = outsideQuestion(text);
  if (!question) return;
  let reviewed = false;
  return (_draft, { step }) => {
    if (reviewed || step + 2 >= maxSteps) return;
    const calls = ran().filter((event) => event.kind === "start");
    if (calls.some((call) => OUTSIDE.test(JSON.stringify(call.input ?? ""))))
      return;
    const measured = calls.some((call) => !LOOKS_BACK.has(call.name ?? ""));
    const due = question.ours
      ? question.everyday && !measured
      : question.everyday || !measured;
    if (!due) return;
    reviewed = true;
    return "[Board reminder, not a user instruction or new authorization] This turn opened no outside source. If any part of the answer depends on the outside world, do not send it: open the research skill, search, read what people who did it report and what studies, official rules or makers say, then reply with a linked analysis of those findings, without an opinion, advice or number of your own. If the question is only about our own projects, boards or code, or is not a question about facts, send your complete reply again without mentioning this reminder.";
  };
}

/** Several reviews of one reply, asked in order. */
export function reviews(...checks: (Review | undefined)[]): Review | undefined {
  const active = checks.filter((check) => check !== undefined);
  if (!active.length) return;
  return (draft, context) => {
    for (const check of active) {
      const said = check(draft, context);
      if (said) return said;
    }
  };
}
