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

type Ran = {
  kind: string;
  id?: string;
  name?: string;
  input?: unknown;
  output?: string;
  failed?: boolean;
};
type Review = (
  draft: { text: string },
  context: { step: number },
) => string | undefined;
/** The research tool: a search or a page read with it. */
const RESEARCHED = /(?<![\w-])search[.]ts(?: \S|["']?$)/;
/** A page outside our own machines. */
const OUTSIDE =
  /https?:[/][/](?!localhost|127[.]|0[.]0[.]0[.]0|[a-z0-9.-]*arpeh[.]xyz|api[.]github[.]com)/i;
/** Commands that only look through local files. */
const LOCAL =
  /^(?:#|(?:grep|rg|sed|awk|cat|ls|head|tail|test|wc|find|git (?:add|commit|diff|grep|log))\s)/;

/** The commands a step really ran, without words it only printed or text it only wrote to a file. */
function commandsRun(event: Ran): string[] {
  if (event.kind !== "start" || !/^(?:run|interactive)$/.test(event.name ?? ""))
    return [];
  const command = (event.input as { command?: unknown } | null)?.command;
  if (typeof command !== "string") return [];
  return command
    .replace(
      /(?:cat|tee)[^\n]*<<-?\s*["']?(\w+)["']?[^\n]*\n[\s\S]*?\n\1(?=\n|$)/g,
      "",
    )
    .replace(
      /(?<![\w-])(?:echo|printf)\s+(?:"(?:[^"\\]|\\.)*"|'[^']*'|[^;|&\n"'])+/g,
      (said) => (said.includes("$(") ? said : ""),
    )
    .split(/[;|&\n]+/)
    .map((part) =>
      part.trim().replace(/^(?:(?:do|then|else|time|[{(!])\s+)+/, ""),
    )
    .filter((part) => part && !LOCAL.test(part));
}

/** Whether a finished step brought something back: a page that could not be read is no source. */
function gaveSomething(end: Ran | undefined) {
  const output = end?.output ?? "";
  if (/^== https?:\S+\s+(?!Not read:)\S/m.test(output)) return true;
  return (
    !!end &&
    !end.failed &&
    output
      .replace(/^exit \d+ .*$/m, "")
      .replace(/^== \S+\s+Not read:.*$/gm, "")
      .replace(/^(?:curl: \(\d+\)|\S+: line \d+:).*$/gm, "")
      .trim() !== ""
  );
}

/** Whether a turn really opened an outside source: a search or a page read that ran and returned something. */
export const openedSource = (ran: Ran[]) =>
  ran.some(
    (event) =>
      commandsRun(event).some(
        (command) => RESEARCHED.test(command) || OUTSIDE.test(command),
      ) &&
      gaveSomething(
        ran.find((end) => end.kind === "end" && end.id === event.id),
      ),
  );

/** Looking back or opening a guide is no evidence for an answer. */
const LOOKS_BACK = new Set(
  "message_search history_sql turn_read turn_review skill_read checkpoint context_fold".split(
    " ",
  ),
);
const ASKS = new Set(
  "is are does do did can could should shall what which how why who where when will would стоит можно нужно как какой какая какие какое почему зачем что где когда сколько правда ли whats hows".split(
    " ",
  ),
);
/** "Do I need a visa" asks; "Do each one and report" is a request. */
const asks = (said: string[]) =>
  ASKS.has(said[0]!) &&
  (said[0] !== "do" || /^(i|you|we|they|people|any)$/.test(said[1] ?? ""));
/** These patterns are matched against the words of a message joined by spaces, so only whole words count: current is not rent. */
const OURS =
  / (?:our|ours|we|board|repo|repository|commits?|projects?|workspaces?|agents?|arpeh|deploy|deployed|release|code|function|pages?|button|server|cards?|chats?|tabs?|ui|layout|modal|sidebar|tests?|branch|merge|github|npm|bug|requirements?|documents?|decisions?|наш|наша|наши|мы|доска|проект|проекта|агент|агенты|код|сервер|кнопка|страница|карточка|чат) /;
/** Words that point at the conversation itself, as in: is it live already, what did you change. */
const POINTS =
  / (?:this|here|these|those|its|your|us|это|этот|эта|эти|здесь|тут|ты|твой) |(?<! how (?:do|can)) you | it (?!worth |(?:[a-z0-9]+ ){1,4}(?:to|for|that|if) )/;
const EVERYDAY =
  / (?:health[a-z]*|body|skin|pains?|painful|sleep[a-z]*|vitamins?|supplements?|creatine|caffeine|coffee|alcohol|magnesium|melatonin|protein|diets?|fasting|food|eat|eating|drink|drinking|exercises?|workouts?|medic[a-z]*|drugs?|dose|dosage|doctors?|dentists?|pregnan[a-z]*|symptoms?|disease|visas?|tax|taxes|rent|rental|insurance|travel|flights?|hotels?|restaurants?|здоров[а-я]*|тел[оауе]|кож[а-я]*|бол[ьи]|бол[ия]т|болезн[а-я]*|спать|сон|сна|витамин[а-я]*|магни[а-я]*|креатин[а-я]*|кофе|алкогол[а-я]*|диет[а-я]*|голода[а-я]*|трениров[а-я]*|врач[а-я]*|лекарств[а-я]*|виз[аыу]|налог[а-я]*|аренд[а-я]*|страхов[а-я]*|отел[а-я]*|ресторан[а-я]*) /;
/** Asks for a judgement or a price, which a local file seldom settles. */
const ADVICE =
  / (?:should i|good idea|worth|better|best|safe|unsafe|harmful|dangerous|addictive|effective|legal|illegal|recommend|alternatives?|buy|buying|prices?|costs?|cheap|cheaper|expensive|side effects|ok to|okay to|normal to|стоит ли|можно ли|лучше|полезно|вредно|опасно|безопасно|сколько стоит|купить|посоветуй) /;

/** Words that open a casual message before its question, as in: so whats the alternative to belts. */
const OPENING =
  /^(?:\s*(?:so|ok|okay|and|but|well|hey|hi|then|also|wtf|btw|ну|а|и|так|окей|ок|слушай)(?![a-zа-яё])[\s,.!:-]*)+/i;

function outsideQuestion(text: string) {
  let plain = text.trim();
  while (plain.startsWith("[") && plain.includes("]"))
    plain = plain.slice(plain.indexOf("]") + 1).trim();
  plain = plain.replace(OPENING, "");
  const said = plain
    .toLowerCase()
    .split(/[^a-zа-яё0-9]+/)
    .filter(Boolean);
  if (said.length < 3 || said.length > 120) return;
  const words = " " + said.join(" ") + " ";
  const everyday = EVERYDAY.test(words);
  const advice = ADVICE.test(words);
  const points = POINTS.test(words);
  if (said.length === 3 && !everyday && (!advice || points)) return;
  if (
    !plain.includes("?") &&
    !asks(said) &&
    !said.includes("ли") &&
    !/^ (?:best|tell me (?:if|whether)) | (?:good idea|worth it|better to|что лучше) /.test(
      words,
    )
  )
    return;
  return { everyday, advice, points, ours: OURS.test(words) };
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
    const events = ran();
    if (openedSource(events)) return;
    const calls = events.filter((event) => event.kind === "start");
    const measured = calls.some((call) => !LOOKS_BACK.has(call.name ?? ""));
    const due = question.ours
      ? question.everyday && !measured
      : question.points
        ? (question.everyday || question.advice) && !measured
        : question.everyday || question.advice || !measured;
    if (!due) return;
    reviewed = true;
    return "[Board reminder, not a user instruction or new authorization] This turn opened no outside source. If any part of the answer depends on the outside world, do not send it: open the research skill, search, read what people who did it report and what studies, official rules or makers say, then reply with a linked analysis of those findings, without an opinion, advice or number of your own. If the question is only about our own projects, boards or code, or is not a question about facts, send your complete reply again without mentioning this reminder.";
  };
}

/** A yes or no opening the reply, or a pick of its own. Quoted words and code are somebody else's. */
const OWN_VIEW =
  /^\W{0,4}(?:yes|no|yeah|yep|nope|да|нет)(?=[,.!:—])|(?<![a-zа-яё])(?:I(?:['’]d| would) (?:still |just |also )?(?:start|go|keep|pick|choose|use|take|skip|buy|avoid|stick|wait|recommend|suggest|say|not)|I (?:recommend|suggest)|my (?:pick|picks|recommendation|advice|verdict)|bottom line|verdict:|я бы|я (?:рекомендую|советую)|мой (?:выбор|совет))(?![a-zа-яё])/i;
export const ownView = (reply: string) =>
  OWN_VIEW.exec(
    reply.replace(/```[\s\S]*?```/g, "").replace(/["“«][^"”»\n]*["”»]/g, ""),
  )?.[0].trim();
const OUTSIDE_LINK =
  /\]\(<?https?:[/][/](?!localhost|127[.]|0[.]0[.]0[.]0|[a-z0-9.-]*arpeh[.]xyz)/i;
const ADVISING =
  /(?<![a-zа-яё])(?:should|shouldn't|advises?|recommends?|avoid|consult|check with|talk to|советует|советуют|рекомендует|рекомендуют|следует|избегайте)(?![a-zа-яё])/i;
/** Sentences, bullets and table rows that give a number or advice and no link. A digit inside a name, as in B12, is none. */
export const unsourced = (reply: string) =>
  reply
    .replace(/```[\s\S]*?```/g, "")
    .replace(/!?\[[^\]]*\]\([^)]*\)/g, "\u0001")
    .replace(/^\s*#.*$/gm, "")
    .replace(/^\s*(?:[-*•]|\d+[.)])\s+/gm, "")
    .split(/\n|(?<=[.!?][*"”»)]*)\s+(?=[*"“«(]*[A-ZА-ЯЁ\u0001])/)
    .map((unit) => unit.trim())
    .filter(
      (unit) =>
        !unit.includes("\u0001") &&
        !unit.endsWith("?") &&
        (/(?<![\p{L}\d])\d/u.test(unit) || ADVISING.test(unit)),
    );

/** Whether a turn used the research tool. */
export const researched = (ran: Ran[]) =>
  ran.some((event) =>
    commandsRun(event).some((command) => RESEARCHED.test(command)),
  );

/** Owner 1 Jan: researched replies still opened with yes or no, gave the agent's own pick, or stated numbers and advice
 * without a source. Such a draft of a turn that used the research tool goes back once, with the sentences named. */
export function opinionReview(maxSteps: number, ran: () => Ran[]): Review {
  let reviewed = false;
  return (draft, { step }) => {
    if (reviewed || step + 2 >= maxSteps || !OUTSIDE_LINK.test(draft.text))
      return;
    if (!researched(ran())) return;
    const view = ownView(draft.text);
    // A report on our own work links our board; its numbers were measured, not read.
    const bare = /\]\([/](?:board|api)[/]/.test(draft.text)
      ? []
      : unsourced(draft.text);
    if (!view && !bare.length) return;
    reviewed = true;
    const found = [
      ...(view ? [`It states your own view ("${view}").`] : []),
      ...(bare.length
        ? [
            "These give a number or advice without a link: " +
              bare
                .slice(0, 5)
                .map((unit) => '"' + unit.slice(0, 160) + '"')
                .join(" "),
          ]
        : []),
    ].join(" ");
    return `[Board reminder, not a user instruction or new authorization] Check this researched reply. ${found} Say who says it: no yes or no, verdict or pick in your own voice, and put the source's link inside each such sentence, or drop the sentence. Send the whole reply again. If it is only about our own projects, boards or code, send it unchanged. Do not mention this reminder.`;
  };
}

/** Owner 29 Dec: replies stayed long although the instructions asked for short ones. A long reply, or one with a table,
 * goes back to its agent once, which moves the substance into a document or decision and writes a short message itself.
 * Nothing is ever cut off. */
export const REPLY_LIMIT = 1000;
/** A researched answer in chat carries its sources and warnings, so it may be longer. */
export const SOURCED_REPLY_LIMIT = 1800;
const TABLE = /^ *[|]? *:?-{3,}:? *[|]/m;

/** The characters a person reads: link addresses and replies shown from other chats are not counted. */
export const replyLength = (text: string) =>
  text
    .replace(/^ *![[][[].*$/gm, "")
    .replace(/[(](?:https?:|[/])[^) ]*[)]/g, "")
    .trim().length;

export function lengthReview(text: string, maxSteps: number): Review {
  // Never ask the agent to move an explicitly requested inline table out of chat.
  if (
    /^(?:please\s+)?(?:put|show|give|paste|write|include|print)(?: me)? (?:the |a )?(?:full |complete |entire )?(?:markdown )?(?:table|report|text|comparison|content) (?:right )?(?:here(?: in (?:this )?chat)?|in (?:this |the )?chat)\b/i.test(
      text.trim(),
    )
  )
    return () => undefined;
  const question = outsideQuestion(text);
  const sourced = !!question && !question.ours;
  let reviewed = false;
  return (draft, { step }) => {
    if (reviewed || step + 2 >= maxSteps) return;
    const length = replyLength(draft.text);
    const table = TABLE.test(draft.text);
    if (length <= (sourced ? SOURCED_REPLY_LIMIT : REPLY_LIMIT) && !table)
      return;
    reviewed = true;
    return (
      `[Board reminder, not a user instruction or new authorization] This reply is ${length} characters long${table ? " and holds a table" : ""}; the person reads a short message in chat. ` +
      "A request for a table is not a request to put it in chat. Unless the person explicitly specified chat as its destination, move it out of the reply. If allowed to write files, put comparisons in a dated document now and other details in a document or decision, unless already saved. " +
      "Then write the message anew in about 120 words: what was concluded or changed, which documents, decisions and changes hold the rest, and what the person must do or know now. " +
      "Keep every failure, warning, risk, cost and anything not verified, in a few words each, and say nothing the document does not support. A researched answer keeps the links and warnings of what it still says. " +
      "If the person asked for the full content in this chat, send your complete reply again. Do not mention this reminder."
    );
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
