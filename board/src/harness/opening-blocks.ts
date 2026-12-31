/** Owner 31 Dec: an agent keeps its context with checkpoints and the history of its turns, and that keeps the cache.
 * The provider reuses a request only up to the first difference. So what changes between turns (the board as it is now,
 * the new message) stands after the context file, and the end of that file is marked for the cache. */
export const FACTS_HEADING = "The project now (from the board)";

/** The context file, followed by the live facts of the project. */
export const withFacts = (context: string, facts = "") =>
  facts.trim()
    ? context.trim() + "\n\n# " + FACTS_HEADING + "\n\n" + facts.trim()
    : context;

const CONTEXT_END =
  /\n\n# (?:The project now \(from the board\)|New message from the owner|New board event)\n\n/;

/** The opening message in blocks: the context file with one block per turn record, then the rest. A record added at the
 * end leaves the earlier blocks as they were, so the next turn finds them in the cache. */
export function openingBlocks(text: string) {
  const end = text.search(CONTEXT_END);
  return end < 0
    ? { context: [], rest: text }
    : {
        context: text.slice(0, end).split(/(?=\n\n## Turn \d+ · )/),
        rest: text.slice(end),
      };
}
