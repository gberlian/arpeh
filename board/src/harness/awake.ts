/** Time the computer spent awake (owner 26 Dec).
 *
 * Six replies were stopped as silent within seconds of the Mac waking. Timers and Date.now() go on while a Mac sleeps,
 * so its sleep counted as the silence of the model, as working time and as the time of a command. performance.now()
 * stands still during sleep on macOS and Linux, so every limit is measured on it. On Windows it goes on, and limits
 * there count sleep as before. */
import { setTimeout as pause } from "node:timers/promises";

/** What the owner calls this computer. */
export const COMPUTER = process.platform === "darwin" ? "Mac" : "computer";

/** Both clocks and their waits in one place, so a test can put the computer to sleep. */
export const clock = {
  awake: () => performance.now(),
  wall: () => Date.now(),
  tickMs: 1000,
  /** How long the computer stays awake before a lost step is asked again. A closed Mac wakes for about a minute every
   * 15 minutes: asking then would lose the answer again and spend quota on it. */
  settledMs: 90_000,
  /** When the computer last woke, on the awake clock. Kept here so a test that simulates sleep puts it back too. */
  wokeAt: -Infinity,
};
/** A smaller difference between the clocks is a clock correction, not sleep. */
const NAP = 5_000;
const offset = () => clock.wall() - clock.awake();

/** The moment to measure sleep from; pass it to sleptSince. */
export const sleepMark = offset;
export function sleptSince(mark: number) {
  const ms = offset() - mark;
  return ms >= NAP ? ms : 0;
}

/** setTimeout that counts only time awake: one that comes due during sleep waits for what was left. Returns its cancel. */
export function awakeTimeout(run: () => void, ms: number, unref = false) {
  const end = clock.awake() + ms;
  let timer: ReturnType<typeof setTimeout>;
  const arm = () => {
    timer = setTimeout(
      () => (end - clock.awake() > 1 ? arm() : run()),
      Math.max(1, end - clock.awake()),
    );
    if (unref) timer.unref();
  };
  arm();
  return () => clearTimeout(timer);
}

const listeners = new Set<(ms: number) => void>();
let seen = 0,
  ticking: ReturnType<typeof setInterval> | undefined;
function look() {
  const now = offset(),
    ms = now - seen;
  seen = now;
  if (ms < NAP) return;
  clock.wokeAt = clock.awake();
  for (const tell of [...listeners]) tell(ms);
}
/** Notices sleep until the returned function is called, and tells how long each one was. */
export function watchSleep(onSleep: (ms: number) => void = () => {}) {
  if (!listeners.size) {
    seen = offset();
    ticking = setInterval(look, clock.tickMs);
    ticking.unref();
  }
  const tell = (ms: number) => onSleep(ms);
  listeners.add(tell);
  return () => {
    listeners.delete(tell);
    if (!listeners.size) clearInterval(ticking);
  };
}
/** When the computer last woke, on the awake clock. */
function lastWake() {
  if (listeners.size) look();
  return clock.wokeAt;
}
/** Waits until the computer has stayed awake long enough to ask a model again; at once when it did not just sleep. */
export async function settled(signal?: AbortSignal, waiting?: () => void) {
  for (;;) {
    const left = clock.settledMs - (clock.awake() - lastWake());
    if (left <= 0) return;
    waiting?.();
    await pause(Math.min(left, clock.tickMs), undefined, { signal });
  }
}

/** The model sent nothing after the computer woke: the connection did not survive the sleep. */
export class LostInSleep extends Error {
  constructor() {
    super(
      "The connection to the AI model was lost while the " +
        COMPUTER +
        " was asleep.",
    );
  }
}
/** Stops a model answer that sent nothing for limitMs awake. After sleep a connection that stays quiet is given up sooner. */
export function silence(
  limitMs: number,
  stop: (error: Error) => void,
  silent: () => Error,
) {
  let heard = clock.awake();
  const unwatch = watchSleep();
  const timer = setInterval(
    () => {
      const now = clock.awake(),
        woke = lastWake();
      if (woke > heard) {
        if (now - woke >= clock.settledMs) stop(new LostInSleep());
      } else if (now - heard >= limitMs)
        stop(Object.assign(silent(), { awake: true }));
    },
    Math.max(1, Math.min(clock.tickMs, limitMs / 4)),
  );
  return {
    heard: () => {
      // Notice a sleep first, so what arrives right after waking counts as heard after it.
      lastWake();
      heard = clock.awake();
    },
    end: () => {
      clearInterval(timer);
      unwatch();
    },
  };
}

/** Asks one model step again when sleep took its connection. Its request already holds every finished tool result and
 * its own tool calls run only after the whole answer, so no action runs twice. An error that is not from sleep, or one
 * the caller handles itself (known), goes on unchanged. */
export async function acrossSleep<T>(
  ask: () => Promise<T>,
  opts: {
    signal?: AbortSignal;
    known?: (error: unknown) => boolean;
    again?: () => void;
  } = {},
): Promise<T> {
  const unwatch = watchSleep();
  try {
    for (;;) {
      const from = clock.awake();
      try {
        return await ask();
      } catch (error) {
        opts.signal?.throwIfAborted();
        // The network can still be away just after waking, so a step asked right then counts too.
        // A model that said nothing for the whole limit while the computer was awake is not excused by an earlier sleep.
        if (
          (error as { awake?: boolean } | null)?.awake ||
          lastWake() <= from - clock.settledMs ||
          opts.known?.(error)
        )
          throw error;
        opts.again?.();
        await settled(opts.signal);
      }
    }
  } finally {
    unwatch();
  }
}
