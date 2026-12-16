/** Types for the exports of md-embed.js (the embed parser vendored from md-aio) that the board's server uses. */
export const MAX_EMBED_DEPTH: 3;
/** What an embed reference points at: a whole file, or one part of it. */
export type RefTarget = { width: number; height: number; alias: string; path: string } & (
  | { kind: "file" }
  | { kind: "lines"; start: number; end: number }
  | { kind: "block"; block: string }
  | { kind: "page"; page: number }
  | { kind: "phrase"; phrase: string }
  | { kind: "heading"; heading: string });
export type ParsedRef = { error: string } | RefTarget;
/** The quoted text with its first and last line in the source. */
export type Span = { text: string; start: number; end: number; label: string };
export type Embed = { ref: string; line: number; [key: string]: unknown };
export function findEmbeds(text: string): Embed[];
export function parseRef(ref: string): ParsedRef;
export function extract(text: string, parsed: object, markdown?: boolean): Span | { error: string };
export function firstSourceHeading(text: string): string;
export function languageOf(path: string): string;
export function staticEmbed(node: { ref: string; error: string } | { ref: string; path: string; label?: string; kind: string; text: string; lang?: string }): string;
export function isImagePath(path: unknown): boolean;
export function isMarkdownPath(path: string): boolean;
export function hasExtension(path: unknown): boolean;
