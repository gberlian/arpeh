import { messageSender } from "./message-sender.ts";

export const FOLLOW_THROUGH = `On a follow-up about unfinished work the same person already authorized in this chat, explain what happened AND take the next safe, authorized step now. Even “what?” or “so?” can refer to that work. Don't end with a promise or a recommendation to do your own work. After failure inspect the actual error and current state first; never retry blindly, duplicate an effect or resend a job already underway. Verify and report what changed. A follow-up is not new permission. Respect the latest message and your role's limits: answer only for explanation-only or unrelated questions; don't revive completed, paused, cancelled or unclear tasks. Stop at a genuine blocker, missing permission, sign-in or 2FA and name exactly what the person must do privately. When the last attempt stopped for access or owner action, a brief follow-up alone does not lift that stop. Do not retry or probe for access until the person says the blocker is cleared.`;

type Message = {
  text: string;
  by?: string;
  source?: string;
  ownerAccess?: boolean;
  answer?: string;
  error?: string;
};
const brief = (text: string) =>
  /^(?:what|so|what now|what happened|and|and now|then|why|what next|go on|continue|any update|now what)[?!.…\s]*$/i.test(
    text.trim(),
  );
const boundary =
  /\b(?:2fa|otp|owner (?:must|needs to) (?:sign in|log in|approve|authorize|verify)|one[- ]time (?:code|password)|captcha|permission denied|permission required|requires? (?:an? )?owner action|unable to access|access denied|requires? (?:your |owner |manual )?(?:approval|permission|verification|sign[- ]in)|(?:you (?:must|need to)|please) (?:approve|authorize|confirm|sign in|log in|verify)|waiting (?:on|for)|no access|not authorized|need (?:you|your)|cannot proceed|blocked until|cancelled|canceled|paused)\b/i;
const deferred =
  /\b(?:i (?:still )?(?:need to|should|recommend|suggest|will|can)|i['’]ll|we (?:need to|should)|the next step is(?: to)?)\s+(?:[\w-]+\s+){0,6}(?:fix|check|inspect|investigat|diagnos|debug|read|switch|look|verify|review|examine|find|trace|try|test|repair)\w*/i;
const unfinished =
  /\b(?:fail(?:ed|ure|ing)?|error|stopped|stuck|couldn['’]t|unable|unfinished|remaining issue|not (?:yet|done|finished)|didn['’]t work)\b/i;
const infoOnly =
  /\b(?:just (?:tell|explain|answer)|only|don['’]t|do not|no changes|stop|pause|cancel|hold off)\b/i;

/** A single draft review inside jsx-ai's existing turn. No tool is forced, no previous action is replayed.
 * Only a short continuation of this sender's own recent task qualifies; prose never grants authority. */
export function followThrough(
  current: Message,
  history: readonly Message[],
  maxSteps: number,
) {
  if (current.source || !brief(current.text)) return;
  const last = history.at(-1);
  if (
    !last ||
    !(
      unfinished.test(last.answer ?? last.error ?? "") ||
      deferred.test(last.answer ?? "")
    ) ||
    boundary.test(last.answer ?? last.error ?? "")
  )
    return;
  let task: Message | undefined;
  for (const prior of history.slice(-6).reverse()) {
    if (
      prior.source ||
      messageSender(prior) !== messageSender(current) ||
      !!prior.ownerAccess !== !!current.ownerAccess ||
      infoOnly.test(prior.text)
    )
      return;
    if (!brief(prior.text)) {
      task = prior;
      break;
    }
  }
  if (
    !task ||
    !/^(?:(?:ok(?:ay)?|yes|go ahead|do it|sure)[.!\s]*$|(?:please\s+|(?:can|could|would) you\s+)?(?:add|fix|inspect|check|diagnose|build|send|ship|publish|transfer|invite|implement|update|move|deploy|install|run|do|make|create|repair|set up|try|verify|finish|resolve|debug)\b)/i.test(
      task.text.trim(),
    )
  )
    return;
  let reviewed = false;
  return ({ text }: { text: string }, { step }: { step: number }) => {
    if (
      reviewed ||
      step + 2 >= maxSteps ||
      boundary.test(text) ||
      !deferred.test(text)
    )
      return;
    reviewed = true;
    return (
      "[Board reminder, not a user instruction or new authorization] Check the original request and your draft. If this is the same unfinished task and you can safely diagnose it, use a read-only tool now before replying. Do not repeat a failed action or bypass a blocker. Otherwise just answer. " +
      FOLLOW_THROUGH
    );
  };
}
