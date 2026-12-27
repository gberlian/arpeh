/** A spoken conversation in the personal agent's chat: one press, then listening, answering and listening again until the
 * next press. Words are recognised by the shared dictation; speaking while the agent talks stops it. */
import {
  showDictation,
  type createDictation,
  type DictationTarget,
} from "./dictation";
import { openMicrophone, type Microphone } from "./microphone";

const SILENCE =
  "data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQAAAAA=";
/** This long without a new word ends what the person says. */
const PAUSE = 1400;
/** Loudness, and pieces of an eighth of a second in a row, that count as the person speaking over the agent. */
const LOUD = 0.04,
  PIECES = 3;
/** The microphone that listens while the agent talks. It keeps its last second, so an interruption loses no word. */
type Guard = Microphone & { handOver: typeof openMicrophone };
type Line = {
  text?: string;
  audio?: string;
  mime?: string;
  over?: boolean;
  wait?: boolean;
};

export function createConversation(o: {
  dictation: ReturnType<typeof createDictation>;
  target(): DictationTarget;
  dictating(): boolean;
  button: HTMLButtonElement;
  post(body: object, signal?: AbortSignal): Promise<any>;
  /** The chat has a new message. */
  saved(): void;
}) {
  const player = new Audio();
  let on = false,
    closing = false,
    run = 0,
    current = "",
    draft = "";
  let pause: ReturnType<typeof setTimeout> | undefined,
    abort: AbortController | undefined;
  let guard: Guard | undefined, lineOver: (() => void) | undefined;

  const fill = (text: string) => {
    const { field } = o.target();
    field.value = text;
    field.dispatchEvent(new Event("input", { bubbles: true }));
  };
  const show = (text: string) => showDictation(o.target().status, text);
  function quiet() {
    run++;
    abort?.abort();
    player.pause();
    window.speechSynthesis?.cancel();
    lineOver?.();
    guard?.close();
    guard = undefined;
    if (current) o.post({ id: current, stop: true }).catch(() => {});
    current = "";
  }
  function stop(message = "") {
    if (!on) return;
    on = false;
    clearTimeout(pause);
    quiet();
    o.button.setAttribute("aria-pressed", "false");
    o.button.textContent = "Talk";
    if (o.dictating()) o.dictation.cancel(message);
    else show(message);
    if (draft && !o.target().field.value) fill(draft);
    draft = "";
    o.saved();
  }
  function listen(taken?: Guard) {
    if (!on || o.dictating()) return taken?.close();
    let used = false;
    const target = o.target();
    o.dictation.toggle({
      ...target,
      open:
        taken &&
        ((heard, lost) => {
          used = true;
          return taken.handOver(heard, lost);
        }),
      written() {
        target.written?.();
        clearTimeout(pause);
        pause = setTimeout(() => void answer(), PAUSE);
      },
      // Ended by itself: typed over, left alone, or without a microphone.
      ended(message) {
        if (!closing) stop(message);
      },
    });
    // The browser's own recognition opens the microphone itself.
    if (!used) taken?.close();
  }
  /** Speaking over the agent stops it. The browser removes the agent's own voice from this microphone. */
  async function watch(mine: number) {
    if (guard) return;
    let loud = 0,
      forward: ((pcm: Uint8Array) => void) | undefined,
      gone = () => {};
    const last: Uint8Array[] = [];
    const opened = await openMicrophone(
      (pcm) => {
        if (forward) return forward(pcm);
        last.push(pcm);
        if (last.length > 8) last.shift();
        const view = new DataView(pcm.buffer, pcm.byteOffset, pcm.byteLength);
        let sum = 0;
        for (let i = 0; i + 1 < pcm.length; i += 2)
          sum += (view.getInt16(i, true) / 32768) ** 2;
        loud = Math.sqrt(sum / (pcm.length / 2)) > LOUD ? loud + 1 : 0;
        if (loud === PIECES && mine === run) interrupt();
      },
      () => gone(),
    ).catch(() => undefined);
    if (!opened) return;
    if (mine !== run || guard) return opened.close();
    guard = {
      ...opened,
      handOver: async (heard, lost) => {
        last.forEach(heard);
        forward = heard;
        gone = lost;
        return opened;
      },
    };
  }
  function interrupt() {
    const taken = guard;
    guard = undefined;
    quiet();
    o.saved();
    listen(taken);
  }
  const play = (line: Line) =>
    new Promise<void>((done) => {
      lineOver = done;
      if (line.audio) {
        player.onended = player.onerror = () => done();
        player.src = "data:" + line.mime + ";base64," + line.audio;
        player.play().catch(() => done());
      } else if (window.speechSynthesis) {
        const words = new SpeechSynthesisUtterance(line.text);
        if (/[\u0400-\u04ff]/.test(line.text ?? "")) words.lang = "ru-RU";
        words.onend = words.onerror = () => done();
        window.speechSynthesis.speak(words);
      } else done();
    });
  /** The person has finished: their words go to the agent and its sentences are played one after another. */
  async function answer() {
    clearTimeout(pause);
    if (!on || closing || !o.dictating()) return;
    closing = true;
    await o.dictation.finish("", true);
    closing = false;
    if (!on) return;
    const text = o.target().field.value.trim();
    if (!text) return listen();
    fill("");
    const mine = ++run,
      signal = (abort = new AbortController()).signal;
    show("Thinking…");
    try {
      const id = (current = (await o.post({ text }, signal)).id);
      const get = async (n: number): Promise<Line> => {
        for (;;) {
          const line: Line = await o.post({ id, n }, signal);
          if (!line.wait) return line;
        }
      };
      let next = get(0);
      for (let n = 1; ; n++) {
        const line = await next;
        if (mine !== run) return;
        if (line.over) break;
        next = get(n);
        next.catch(() => {});
        show("Speaking · talk to interrupt");
        void watch(mine);
        await play(line);
        if (mine !== run) return;
      }
      current = "";
      quiet();
      o.saved();
      listen();
    } catch (error) {
      if (mine !== run) return;
      current = "";
      if (!o.target().field.value) fill(text);
      stop((error as Error).message);
    }
  }
  function toggle() {
    if (on) return stop();
    if (o.dictating()) o.dictation.cancel();
    on = true;
    draft = o.target().field.value;
    if (draft) fill("");
    // Sound is allowed from this press on.
    player.src = SILENCE;
    player.play().catch(() => {});
    o.button.setAttribute("aria-pressed", "true");
    o.button.textContent = "End talk";
    listen();
  }
  document.addEventListener("visibilitychange", () => {
    if (document.hidden)
      stop("The conversation ended when you left this page.");
  });
  return { toggle, stop, answer, on: () => on };
}
