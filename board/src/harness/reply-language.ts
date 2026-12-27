export const REPLY_LANGUAGES = {
  en: "English",
  ru: "Русский",
  es: "Español",
  fr: "Français",
  de: "Deutsch",
  id: "Bahasa Indonesia",
  it: "Italiano",
  pt: "Português",
  nl: "Nederlands",
  pl: "Polski",
  uk: "Українська",
  tr: "Türkçe",
  ar: "العربية",
  hi: "हिन्दी",
  zh: "中文",
  ja: "日本語",
  ko: "한국어",
  vi: "Tiếng Việt",
} as const;

export type ReplyLanguage = keyof typeof REPLY_LANGUAGES;

export function isReplyLanguage(value: unknown): value is ReplyLanguage {
  return typeof value === "string" && Object.hasOwn(REPLY_LANGUAGES, value);
}

export function replyInstruction(value: unknown): string {
  return isReplyLanguage(value)
    ? "\n\nWrite owner-facing replies, decision questions and choices, and progress summaries in " +
        REPLY_LANGUAGES[value] +
        ". Preserve code, tool output, and names in their original language."
    : "";
}

/** Everyday words that tell languages with Latin letters apart. */
const COMMON: Partial<Record<ReplyLanguage, string>> = {
  en: "the and is are was you it that this to of for with not have what please on my do don't i'm it's i they there then them these those about until but if be at when who which how why where would could should can just people because from your our their his her has had been i've i'd that's",
  es: "el la los las es que de y en un una por para con no se mi lo está qué",
  fr: "le la les est et que de des un une pour avec pas je tu vous il dans mon ce c'est",
  de: "der die das und ist nicht ich du sie es ein eine mit für auf zu den wie mein bitte",
  id: "yang dan di ini itu saya aku tidak untuk dengan ada ke dari bisa mau apa tolong",
  it: "il lo gli è e che di un una per con non mi sono questo della come mio",
  pt: "o os as é e que de um uma para com não eu meu isso está em você",
  nl: "de het een en is niet ik je dat van op voor met mijn zijn wat te",
  pl: "i w na nie to jest że się z do jak mój dla proszę co",
  tr: "ve bir bu için değil ne ben çok var ile da de mi lütfen",
  vi: "và là của không tôi có cho một này được những với",
};
const SCRIPTS: [RegExp, ReplyLanguage][] = [
  [/[\u3040-\u30ff]/, "ja"],
  [/[\uac00-\ud7af]/, "ko"],
  [/[\u4e00-\u9fff]/, "zh"],
  [/[\u0600-\u06ff]/, "ar"],
  [/[\u0900-\u097f]/, "hi"],
];
/** The language a person wrote in, or nothing when a short text does not tell. */
export function languageOf(text: string): ReplyLanguage | undefined {
  const cyrillic = text.match(/\p{Script=Cyrillic}/gu)?.length ?? 0,
    latin = text.match(/\p{Script=Latin}/gu)?.length ?? 0;
  // Russian speech is full of English terms, so a third of the letters is enough.
  if (cyrillic && cyrillic * 2 >= latin)
    return /[іїєґ]/i.test(text) ? "uk" : "ru";
  const script = SCRIPTS.find(([letters]) => letters.test(text));
  if (script) return script[1];
  const words =
    text
      .toLowerCase()
      .replaceAll("’", "'")
      .match(/[\p{L}']+/gu) ?? [];
  const [best, next] = Object.entries(COMMON)
    .map(([language, common]) => {
      const known = new Set(common.split(" "));
      return { language, hits: words.filter((word) => known.has(word)).length };
    })
    .sort((a, b) => b.hits - a.hits);
  return best!.hits > next!.hits
    ? (best!.language as ReplyLanguage)
    : undefined;
}
/** Names the language to answer in, from the newest text that tells it. */
export function answerIn(newestFirst: string[]) {
  for (const text of newestFirst) {
    const language = languageOf(text);
    if (language)
      return (
        "Write your reply in " +
        new Intl.DisplayNames(["en"], { type: "language" }).of(language) +
        ", the language the person wrote in."
      );
  }
  return "Answer in the language of the person's newest message.";
}
