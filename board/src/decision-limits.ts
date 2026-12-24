/** Owner 23 Dec: an answer was cut at 500 characters without a word. One limit for the text of a whole decision answer,
 * used by the board, the shared page, the server and pickup; text over it stays in the field and is never cut. */
export const DECISION_ANSWER_MAX = 100_000;
export function overAnswerLimit(length: number): string {
  const over = length - DECISION_ANSWER_MAX;
  return over > 0 ? over.toLocaleString('en-US') + (over === 1 ? ' character' : ' characters') + ' over the ' + DECISION_ANSWER_MAX.toLocaleString('en-US') + ' limit. Shorten the text to send it.' : '';
}
