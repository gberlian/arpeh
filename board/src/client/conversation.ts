/** A spoken conversation in the personal agent's chat: one press, then listening, answering and listening again until the
 * next press. Words are recognised by the shared dictation; speaking while the agent talks stops it. */
import {
  showDictation,
  type createDictation,
  type DictationTarget,
} from "./dictation";
import { openMicrophone, type Microphone } from "./microphone";
import { loudness, type VoiceLevels, type VoiceMode } from "./voice-shape";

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

/** Words held back by an interruption are sent after this long, also when nothing more was said. */
const HELD = 2500;
const join = (...parts: string[]) => parts.filter(Boolean).join(" ");
const UNHEARD =
  "This browser cannot recognise speech, so the conversation goes on in text.";

/** How loud a voiced sentence is at each fiftieth of a second. Read from the sound itself, so playing it stays untouched. */
async function loudnessOf(audio: string) {
  const bytes = Uint8Array.from(atob(audio), (c) => c.charCodeAt(0)),
    sound = await new OfflineAudioContext(1, 1, 24000).decodeAudioData(
      bytes.buffer,
    ),
    wave = sound.getChannelData(0),
    step = Math.round(sound.sampleRate / 50),
    loud = new Float32Array(Math.ceil(wave.length / step));
  for (let i = 0; i < loud.length; i++) {
    const piece = wave.subarray(i * step, (i + 1) * step);
    loud[i] = Math.sqrt(
      piece.reduce((sum, x) => sum + x * x, 0) / piece.length,
    );
  }
  return (seconds: number) => loud[Math.floor(seconds * 50)] ?? 0;
}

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
  /** The microphone the words are heard with, and one that only measures loudness beside the browser's own recognition. */
  let ear: Microphone | undefined, gauge: Microphone | undefined;
  let talking = false,
    agentLevel = () => 0,
    caption = { agent: false, text: "" };
  /** The question being answered; whether its answer was heard; whether it was held back once and nothing was added, so a
   * noise does not hold it back again; whether the person went on while their last words were still being recognised. */
  let asked: { text: string; started: Promise<{ id: string }> } | undefined,
    spoke = false,
    deaf = false,
    early = false;
  /** A question the person went on with before it was answered. It is sent together with what follows. */
  let held: Promise<string> | undefined;
  let home: DictationTarget | undefined;

  const fill = (text: string) => {
    const { field } = o.target();
    field.value = text;
    field.dispatchEvent(new Event("input", { bubbles: true }));
  };
  const show = (text: string) => showDictation(o.target().status, text);
  /** Puts words back in front of the draft of the chat the conversation belongs to, also after another chat was opened. */
  function putBack(words: string) {
    if (!words || !home) return;
    if (o.target().owner === home.owner)
      return fill(join(words, o.target().field.value));
    const owner = home.owner as { text?: string } | undefined;
    if (owner) owner.text = join(words, owner.text ?? "");
  }
  /** The answer is written to the end; only its voice stops. */
  const silence = (id: string) =>
    void o.post({ id, stop: true }).then(
      () => o.saved(),
      () => {},
    );
  function unmeasure() {
    gauge?.close();
    gauge = undefined;
  }
  /** Only desktop Chromium lets a page measure the microphone while its own recognition listens. */
  async function measure(mine: number) {
    const agent = (navigator as { userAgentData?: { mobile: boolean } })
      .userAgentData;
    if (agent?.mobile !== false) return;
    const opened = await openMicrophone(
      () => {},
      () => {},
    ).catch(() => undefined);
    if (mine !== run || !on) return opened?.close();
    gauge = opened;
  }
  function quiet() {
    run++;
    abort?.abort();
    player.pause();
    window.speechSynthesis?.cancel();
    lineOver?.();
    talking = false;
    unmeasure();
    guard?.close();
    guard = undefined;
    if (current) silence(current);
    current = "";
    asked = undefined;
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
    const typed = draft;
    draft = "";
    if (held) void held.then((words) => putBack(join(typed, words)));
    else putBack(typed);
    held = undefined;
    o.saved();
  }
  function listen(taken?: Guard) {
    if (!on || o.dictating()) return taken?.close();
    run++;
    clearTimeout(pause);
    if (held) pause = setTimeout(() => void answer(), HELD);
    unmeasure();
    let used = false;
    const mine = run,
      target = o.target();
    o.dictation.toggle({
      ...target,
      open: async (heard, lost) => {
        used = true;
        return (ear = await (taken?.handOver ?? openMicrophone)(heard, lost));
      },
      written() {
        target.written?.();
        caption = { agent: false, text: target.field.value };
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
    if (!on) return;
    if (!o.dictating()) return stop(UNHEARD);
    if (!used) void measure(mine);
  }
  function take() {
    const taken = guard;
    guard = undefined;
    return taken;
  }
  /** Hears the person while the agent thinks or talks. The browser removes the agent's own voice from this microphone. */
  async function watch(mine: number) {
    let loud = 0,
      keep = false,
      forward: ((pcm: Uint8Array) => void) | undefined,
      gone = () => {};
    const last: Uint8Array[] = [];
    const opened = await openMicrophone(
      (pcm) => {
        if (forward) return forward(pcm);
        last.push(pcm);
        if (!keep && last.length > 8) last.shift();
        const view = new DataView(pcm.buffer, pcm.byteOffset, pcm.byteLength);
        let sum = 0;
        for (let i = 0; i + 1 < pcm.length; i += 2)
          sum += (view.getInt16(i, true) / 32768) ** 2;
        loud = Math.sqrt(sum / (pcm.length / 2)) > LOUD ? loud + 1 : 0;
        if (loud !== PIECES || mine !== run) return;
        if (closing) early = keep = true;
        else if (spoke || !deaf) interrupt();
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
    const taken = take();
    if (asked && !spoke) {
      // Nothing was answered yet, so the question belongs to what the person is saying now.
      const { text, started } = asked;
      held = started
        .then(({ id }) => o.post({ id, stop: true, drop: true }))
        .then(
          (r) => {
            if (r.dropped) return text;
            o.saved();
            return "";
          },
          () => text,
        );
      current = "";
    }
    quiet();
    listen(taken);
  }
  const play = (line: Line) =>
    new Promise<void>((done) => {
      lineOver = done;
      agentLevel = () => 0;
      if (line.audio) {
        void loudnessOf(line.audio).then(
          (at) => {
            if (lineOver === done) agentLevel = () => at(player.currentTime);
          },
          () => {},
        );
        player.onended = player.onerror = () => done();
        player.src = "data:" + line.mime + ";base64," + line.audio;
        player.play().catch(() => done());
      } else if (window.speechSynthesis) {
        const words = new SpeechSynthesisUtterance(line.text);
        if (/[\u0400-\u04ff]/.test(line.text ?? "")) words.lang = "ru-RU";
        // The browser's voice gives no sound to measure, only the moment each word begins.
        let word = -1e9;
        words.onboundary = () => (word = performance.now());
        agentLevel = () => 0.1 * Math.exp((word - performance.now()) / 150);
        words.onend = words.onerror = () => done();
        window.speechSynthesis.speak(words);
      } else done();
    });
  /** The person has finished: their words go to the agent and its sentences are played one after another. */
  async function answer() {
    clearTimeout(pause);
    if (!on || closing || !o.dictating()) return;
    closing = true;
    early = false;
    const mine = ++run,
      own = o.dictation.own();
    // The browser's own recognition needs the microphone for itself until it is done.
    if (own) void watch(mine);
    await o.dictation.finish("", true);
    if (mine === run) unmeasure();
    const before = held ? await held : "";
    closing = false;
    if (mine !== run) return;
    held = undefined;
    const words = o.target().field.value.trim(),
      text = join(before, words);
    if (!text) return listen(take());
    fill("");
    if (early && words) {
      held = Promise.resolve(text);
      return listen(take());
    }
    if (!own) void watch(mine);
    spoke = false;
    deaf = !words;
    const signal = (abort = new AbortController()).signal,
      started: Promise<{ id: string }> = o.post({ text });
    asked = { text, started };
    caption = { agent: false, text };
    show("Thinking…");
    try {
      const { id } = await started;
      if (mine !== run) {
        if (!on) silence(id);
        return;
      }
      current = id;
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
        spoke = talking = true;
        caption = { agent: true, text: line.text ?? "" };
        show("Speaking · talk to interrupt");
        await play(line);
        if (mine !== run) return;
        talking = false;
        show("Thinking…");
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
    caption = { agent: false, text: "" };
    home = o.target();
    draft = home.field.value;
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
  const mode = (): VoiceMode =>
    !on
      ? "off"
      : talking
        ? "speaking"
        : o.dictating() && !closing
          ? "listening"
          : "thinking";
  function levels(): VoiceLevels {
    if (!on) return { you: 0, agent: 0 };
    const you = Math.max(...[ear, gauge, guard].map((m) => m?.level() ?? 0));
    return {
      // What is left of the agent's own voice in the microphone is not the person.
      you: talking && you <= LOUD ? 0 : loudness(you),
      agent: talking ? loudness(agentLevel()) : 0,
    };
  }
  return {
    toggle,
    stop,
    answer,
    on: () => on,
    mode,
    levels,
    caption: () => caption,
    /** Stops the agent's voice and listens. */
    interrupt() {
      if (talking) interrupt();
    },
  };
}
