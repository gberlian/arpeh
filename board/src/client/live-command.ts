export const silent = "No output yet. This command has printed nothing so far.";
function duration(seconds: number) {
  const m = Math.floor(seconds / 60),
    s = seconds % 60;
  return m ? `${m} min${s ? ` ${s} s` : ""}` : `${s} s`;
}
export function clock(
  start: number,
  input: { timeout_seconds?: number; timeout_ms?: number },
) {
  const limit = Number(
      input?.timeout_seconds ??
        (input?.timeout_ms ? input.timeout_ms / 1000 : 60),
    ),
    ran = Math.max(0, Math.floor((Date.now() - start) / 1000));
  // The limit counts only time awake, so a command still running well past it slept with the computer.
  return ran > limit + 10
    ? `Running ${duration(ran)} including time asleep, stops after ${duration(limit)} awake`
    : `Running ${duration(ran)}, stops at ${duration(limit)}`;
}
export function showOutput(pre: HTMLElement, text: string) {
  const follow = pre.scrollHeight - pre.scrollTop - pre.clientHeight < 5;
  if (pre.textContent !== text) pre.textContent = text;
  if (follow) pre.scrollTop = pre.scrollHeight;
}
type Snapshot = {
  startedAt: string;
  input: Parameters<typeof clock>[1];
  runningCommand: boolean;
  liveOutput?: string;
  ok: boolean | null;
  result?: string;
};
export function watchCommand(
  url: string,
  initial: Snapshot,
  status: HTMLElement,
  pre: HTMLElement,
  active: () => boolean,
) {
  let pending = false;
  const poll = async () => {
    if (!active() || !pre.isConnected) {
      clearInterval(timer);
      return;
    }
    status.textContent = clock(Date.parse(initial.startedAt), initial.input);
    if (pending || document.hidden) return;
    pending = true;
    try {
      const r = await fetch(url, {
        cache: "no-store",
        signal: AbortSignal.timeout(10000),
      });
      if (!r.ok) throw Error();
      const next: Snapshot = await r.json();
      if (!active() || !pre.isConnected) return;
      if (!next.runningCommand) {
        clearInterval(timer);
        status.textContent =
          next.ok === null ? "Stopped" : next.ok ? "Completed" : "Failed";
        showOutput(pre, next.result ?? "No output recorded");
      } else showOutput(pre, next.liveOutput || silent);
    } catch {
      if (active()) status.textContent += " · Reconnecting…";
    } finally {
      pending = false;
    }
  };
  const timer = setInterval(poll, 1000);
  pre.scrollTop = pre.scrollHeight;
}
