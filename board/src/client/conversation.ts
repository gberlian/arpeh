/** A spoken conversation in the personal agent's chat: one press, then listening, answering and listening again until the
 * next press. Words are recognised by the shared dictation. A voiced answer stops when the person speaks over it; the
 * browser's own voice reaches the microphone like a person's, so only a press stops that one. */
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
/** A loud sound holds the agent's voice. After this many pieces its own echo is gone; a sound that is still loud in two of the
 * following ones is the person, anything else was the echo or a short noise and the answer goes on. */
const ECHO_GONE = 3,
  DECIDE = 5;
/** So many holds without a person, and the rest of the answer is stopped by a press only. */
const HOLDS = 2;
/** An answer stopped by a sound goes on after this long without a sound or a word, and at the latest after the second one. */
const NO_WORD = 3000,
  NO_WORD_MOST = 15_000;
/** Why the voice of an answer ended. The board keeps it without any words. */
export type Ending =
  "finished" | "spoke" | "press" | "noise" | "error" | "left";
/** An answer being spoken: the sentence to go on from, and what was heard of it. */
type Telling = {
  id: string;
  n: number;
  from: number;
  before: number;
  length: number;
  part(): number;
  voices: Set<string>;
  holds: number;
  error: string;
  began: number;
  told: boolean;
};
type Doubt = {
  pieces: number;
  loud: number;
  over: Promise<void>;
  end(): void;
  settle(person: boolean): void;
};
/** The microphone that listens while the agent talks. It keeps its last second, so an interruption loses no word. */
type Guard = Microphone & { handOver: typeof openMicrophone };
type Line = {
  text?: string;
  audio?: string;
  mime?: string;
  /** Why Fish Audio gave no sound. */
  service?: string;
  over?: boolean;
  wait?: boolean;
};

/** Words held back by an interruption are sent after this long, also when nothing more was said. */
const HELD = 2500;
const join = (...parts: string[]) => parts.filter(Boolean).join(" ");
/** Why the browser reads a sentence, in words. */
const whyBrowser = (service?: string) =>
  !service
    ? ""
    : service === "no key"
      ? "this board has no Fish Audio key"
      : service === "not Russian"
        ? "Fish Audio speaks only Russian here"
        : service === "no answer"
          ? "Fish Audio did not answer"
          : "Fish Audio refused, " + service;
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
  /** Files that wait to go with the next words; `sent` takes them off the screen once the board has them. */
  files?(): { images: Promise<object[]>; sent(): void } | undefined;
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
  /** The answer being spoken, and one that a sound stopped before any word was recognised. */
  let telling: Telling | undefined, waiting: Telling | undefined;
  /** The last answer in which Fish Audio failed, and why. It is named until the next answer. */
  let failed: { voices: Set<string>; why: string } | undefined;
  const aside = () =>
    failed
      ? (failed.voices.has("speech service")
          ? "Part of the last answer"
          : "The last answer") +
        " used the browser's voice: " +
        failed.why
      : "";
  /** The voice is held to find out who is loud; how loud its own echo was; no microphone beside the browser's own voice. */
  let doubt: Doubt | undefined,
    echo = 0,
    earless = false;
  /** Browsers may drop an utterance nobody refers to, and its end is then never told. */
  let utterance: SpeechSynthesisUtterance | undefined;

  /** The window to choose files is open. On a phone it covers the page, which is not leaving it, and what was said waits
   * for the file. Not every browser tells that it was closed, so a return to the page ends it too, a little later. */
  let picking = false,
    picked: ReturnType<typeof setTimeout> | undefined;
  const sendSoon = (wait: number) => {
    clearTimeout(pause);
    pause = setTimeout(() => {
      if (!picking) void answer();
    }, wait);
  };
  function choosing(open: boolean) {
    clearTimeout(picked);
    if (open) {
      picking = on;
      return;
    }
    if (!picking) return;
    picking = false;
    if (on && o.dictating() && (held || o.target().field.value.trim()))
      sendSoon(PAUSE);
  }
  const returned = () => {
    if (!picking) return;
    clearTimeout(picked);
    picked = setTimeout(() => choosing(false), 3000);
  };
  window.addEventListener("focus", returned);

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
  function report(t: Telling, why: Ending) {
    if (t.told || !t.voices.size) return;
    t.told = true;
    void o
      .post({
        id: t.id,
        heard: {
          played: Math.round(t.before + t.part() * t.length),
          why,
          voice: [...t.voices].join(" + "),
          holds: t.holds,
          error: t.error,
          ms: Math.round(performance.now() - t.began),
        },
      })
      .catch(() => {});
  }
  function quiet(why: Ending = "press") {
    const told = telling,
      held = doubt;
    telling = doubt = undefined;
    if (told) report(told, why);
    held?.end();
    run++;
    abort?.abort();
    player.pause();
    lineOver?.();
    if (utterance) window.speechSynthesis?.cancel();
    utterance = undefined;
    talking = false;
    unmeasure();
    guard?.close();
    guard = undefined;
    if (current) silence(current);
    current = "";
    asked = undefined;
  }
  function stop(message = "", why: Ending = "left") {
    if (!on) return;
    on = false;
    clearTimeout(pause);
    if (waiting) {
      report(waiting, "noise");
      silence(waiting.id);
      waiting = undefined;
    }
    quiet(why);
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
    if (held) sendSoon(HELD);
    else if (waiting) awaitWords();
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
        if (waiting) {
          report(waiting, "spoke");
          silence(waiting.id);
          waiting = undefined;
        }
        caption = { agent: false, text: target.field.value };
        sendSoon(PAUSE);
      },
      covered: () => picking,
      aside,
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
  /** A sound stopped the answer. When no word follows it was a noise, and the answer goes on where it was. */
  function awaitWords() {
    const began = performance.now();
    let sound = began;
    const look = () => {
      const now = performance.now();
      if (Math.max(ear?.level() ?? 0, gauge?.level() ?? 0) > LOUD) sound = now;
      if (now - sound > NO_WORD || now - began > NO_WORD_MOST) goOn();
      else pause = setTimeout(look, 100);
    };
    pause = setTimeout(look, 100);
  }
  function goOn() {
    const t = waiting;
    if (!t || !on || closing) return;
    waiting = undefined;
    closing = true;
    o.dictation.cancel();
    closing = false;
    unmeasure();
    const mine = ++run;
    // The noise may still be there: from here on only a press stops this answer.
    t.holds = HOLDS;
    current = t.id;
    telling = t;
    spoke = true;
    tell(t, mine).catch((error) => {
      if (mine !== run) return;
      current = "";
      stop((error as Error).message, "error");
    });
  }
  function take() {
    const taken = guard;
    guard = undefined;
    return taken;
  }
  function sound(t: Telling) {
    player.play().catch((error) => {
      // Held or replaced before it began.
      if (error?.name === "AbortError") return;
      t.error = error?.name || "audio";
      lineOver?.();
    });
  }
  /** Something is loud while the agent talks: its voice waits until it is clear whether that is a person. */
  function hold(peak: number) {
    let end = () => {};
    const over = new Promise<void>((done) => (end = done)),
      t = telling;
    player.pause();
    const mine: Doubt = {
      pieces: 0,
      loud: 0,
      over,
      end,
      settle(person) {
        if (doubt !== mine) return;
        doubt = undefined;
        clearTimeout(late);
        if (person) interrupt("spoke");
        else {
          echo = Math.min(0.3, Math.max(echo, peak * 1.5));
          if (t) t.holds++;
          if (t && talking && t === telling) {
            show("Speaking · press to interrupt");
            player.currentTime = Math.max(0, player.currentTime - 0.4);
            sound(t);
          }
        }
        end();
      },
    };
    // A microphone that went silent for good must not hold the answer.
    const late = setTimeout(() => mine.settle(false), 2500);
    doubt = mine;
  }
  /** Hears the person while the agent thinks or a voiced answer plays. */
  async function watch(mine: number) {
    let loud = 0,
      peak = 0,
      keep = false,
      forward: ((pcm: Uint8Array) => void) | undefined,
      gone = () => {};
    const last: Uint8Array[] = [],
      recent: boolean[] = [];
    const opened = await openMicrophone(
      (pcm) => {
        if (forward) return forward(pcm);
        last.push(pcm);
        while (!keep && !doubt && last.length > 8) last.shift();
        const view = new DataView(pcm.buffer, pcm.byteOffset, pcm.byteLength);
        let sum = 0;
        for (let i = 0; i + 1 < pcm.length; i += 2)
          sum += (view.getInt16(i, true) / 32768) ** 2;
        if (mine !== run || earless) return;
        const level = Math.sqrt(sum / (pcm.length / 2));
        if (doubt) {
          loud = peak = recent.length = 0;
          if (++doubt.pieces > ECHO_GONE && level > LOUD) doubt.loud++;
          if (doubt.loud > 1) doubt.settle(true);
          else if (doubt.pieces >= ECHO_GONE + DECIDE) doubt.settle(false);
          return;
        }
        if (spoke) {
          // Words have short gaps, so three loud pieces among five are enough here.
          recent.push(level > Math.max(LOUD, echo));
          if (recent.length > 5) recent.shift();
          loud = recent.filter(Boolean).length;
        } else loud = level > LOUD ? loud + 1 : 0;
        peak = loud ? Math.max(peak, level) : 0;
        if (loud !== PIECES) return;
        if (closing) early = keep = true;
        else if (!spoke) {
          if (!deaf) interrupt("spoke");
        } else if (telling && telling.holds < HOLDS) {
          // Where its own voice comes back, only what was louder than that echo is kept: it is the person's first word.
          last.splice(
            0,
            last.length -
              (echo > LOUD
                ? recent.length - recent.indexOf(true) + 1
                : PIECES + 2),
          );
          hold(peak);
        }
      },
      () => gone(),
    ).catch(() => undefined);
    if (!opened) return;
    if (mine !== run || guard || earless) return opened.close();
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
  function interrupt(why: "spoke" | "press") {
    const taken = take(),
      t = telling;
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
    if (t && spoke && why === "spoke") {
      // Kept until a word shows that it was a person and not a noise.
      const part = t.part();
      t.part = () => part;
      t.from = talking ? Math.max(0, player.currentTime - 0.4) : 0;
      waiting = t;
      telling = undefined;
      current = "";
    }
    quiet(why);
    if (why === "spoke") return listen(taken);
    // Never feed a press's preceding second of speaker audio to recognition.
    taken?.close();
    const after = run;
    setTimeout(() => {
      if (after === run && on) listen();
    }, 300);
  }
  /** The browser's own voice. It is tried twice, and an end that is never told does not hold the conversation. */
  function read(text: string, t: Telling, done: () => void) {
    const russian = /[Ѐ-ӿ]/.test(text),
      voices = window.speechSynthesis.getVoices(),
      voice = russian
        ? voices.find((v) => v.lang.toLowerCase().startsWith("ru"))
        : undefined;
    if (russian && voices.length && !voice) t.error = "no Russian voice";
    let over = false,
      started = 0,
      at = 0,
      word = -1e9;
    const finish = () => {
      if (over) return;
      over = true;
      clearTimeout(late);
      done();
    };
    lineOver = finish;
    // This voice gives no sound to measure, only the moment each word begins, and some voices not even that.
    agentLevel = () => 0.1 * Math.exp((word - performance.now()) / 150);
    const guess = () =>
      started
        ? Math.min(0.95, (performance.now() - started) / (text.length * 70))
        : 0;
    t.part = () => (at ? at / text.length : guess());
    const late = setTimeout(
      () => {
        t.error = "the voice never ended";
        const part = t.part();
        t.part = () => part;
        finish();
        window.speechSynthesis.cancel();
      },
      8000 + text.length * 200,
    );
    const say = (again: boolean) => {
      const words = (utterance = new SpeechSynthesisUtterance(text));
      if (russian) words.lang = "ru-RU";
      if (voice) words.voice = voice;
      words.onstart = () => (started = performance.now());
      words.onboundary = (event) => {
        word = performance.now();
        at = event.charIndex;
      };
      const failed = (reason: string) => {
        if (over || words !== utterance) return;
        if (again && !at) {
          utterance = undefined;
          setTimeout(() => {
            if (!over) {
              started = 0;
              say(false);
            }
          }, 250);
          return;
        }
        const part = t.part();
        t.part = () => part;
        t.error = reason;
        finish();
      };
      words.onend = (event) => {
        if (over || words !== utterance) return;
        // Some engines return zero for charIndex even on success. Do not infer an early end from zero alone.
        if (
          event.charIndex > 0 &&
          text.slice(event.charIndex).trim().split(/\s+/).length >= 3 &&
          started &&
          performance.now() - started < text.trim().split(/\s+/).length * 80
        ) {
          at = event.charIndex;
          return failed("early end");
        }
        t.part = () => 1;
        utterance = undefined;
        finish();
      };
      words.onerror = (event) => failed(event.error || "voice");
      window.speechSynthesis.speak(words);
    };
    say(true);
  }
  const play = (line: Line, t: Telling) =>
    new Promise<void>((done) => {
      lineOver = done;
      agentLevel = () => 0;
      t.length = line.text?.length ?? 0;
      t.part = () => 0;
      if (line.audio) {
        t.voices.add("speech service");
        void loudnessOf(line.audio).then(
          (at) => {
            if (lineOver === done) agentLevel = () => at(player.currentTime);
          },
          () => {},
        );
        t.part = () =>
          player.duration ? player.currentTime / player.duration : 0;
        player.onended = () => {
          t.part = () => 1;
          done();
        };
        player.onerror = () => {
          t.error = "audio";
          done();
        };
        player.src = "data:" + line.mime + ";base64," + line.audio;
        if (t.from) player.currentTime = t.from;
        sound(t);
      } else if (window.speechSynthesis) {
        t.voices.add("browser");
        read(line.text ?? "", t, done);
      } else {
        t.voices.add("none");
        t.error = "this browser has no voice";
        done();
      }
    });
  /** Plays the sentences of an answer one after another, from the one it was stopped at. */
  async function tell(t: Telling, mine: number) {
    const signal = (abort = new AbortController()).signal,
      get = async (n: number): Promise<Line> => {
        for (;;) {
          const line: Line = await o.post({ id: t.id, n }, signal);
          if (!line.wait) return line;
        }
      };
    let next = get(t.n);
    for (;;) {
      const line = await next;
      if (doubt && mine === run) await doubt.over;
      if (mine !== run) return;
      if (line.over) break;
      next = get(t.n + 1);
      next.catch(() => {});
      spoke = talking = true;
      caption = { agent: true, text: line.text ?? "" };
      if (!line.audio) {
        // A board without a key, or with a Russian voice only, chose the browser; anything else is a failure.
        if (line.service && !["no key", "not Russian"].includes(line.service))
          failed = { voices: t.voices, why: whyBrowser(line.service) };
        earless = true;
        take()?.close();
      }
      show(
        line.audio && !earless && t.holds < HOLDS && echo <= LOUD
          ? "Speaking · talk to interrupt"
          : line.audio
            ? "Speaking · press to interrupt"
            : [
                "Speaking · browser voice · press to interrupt",
                whyBrowser(line.service),
              ]
                .filter(Boolean)
                .join(" · "),
      );
      await play(line, t);
      if (mine !== run) return;
      talking = false;
      t.before += t.part() * t.length;
      t.length = t.from = 0;
      t.n++;
      show("Thinking…");
    }
    report(t, t.error ? "error" : "finished");
    telling = undefined;
    current = "";
    // Let the last word leave the room before restarting recognition.
    take()?.close();
    earless = true;
    await new Promise((r) => setTimeout(r, 300));
    if (mine !== run) return;
    quiet();
    o.saved();
    listen();
  }
  /** The person has finished: their words go to the agent and its sentences are played one after another. */
  async function answer() {
    clearTimeout(pause);
    if (!on || closing || !o.dictating()) return;
    closing = true;
    early = earless = false;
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
    const files = o.files?.(),
      started: Promise<{ id: string }> = files
        ? files.images.then((images) => o.post({ text, images }))
        : o.post({ text });
    asked = { text, started };
    caption = { agent: false, text };
    show("Thinking…");
    try {
      const { id } = await started;
      files?.sent();
      if (mine !== run) {
        if (!on) silence(id);
        return;
      }
      current = id;
      failed = undefined;
      telling = {
        id,
        n: 0,
        from: 0,
        before: 0,
        length: 0,
        part: () => 0,
        voices: new Set(),
        holds: 0,
        error: "",
        began: performance.now(),
        told: false,
      };
      await tell(telling, mine);
    } catch (error) {
      if (mine !== run) return;
      current = "";
      if (!o.target().field.value) fill(text);
      stop((error as Error).message, "error");
    }
  }
  function toggle() {
    if (on) return stop("", "press");
    if (o.dictating()) o.dictation.cancel();
    on = true;
    failed = undefined;
    caption = { agent: false, text: "" };
    home = o.target();
    draft = home.field.value;
    if (draft) fill("");
    // Sound is allowed from this press on.
    player.src = SILENCE;
    player.play().catch(() => {});
    if (
      window.speechSynthesis &&
      typeof SpeechSynthesisUtterance === "function"
    ) {
      const first = new SpeechSynthesisUtterance(" ");
      first.volume = 0;
      window.speechSynthesis.speak(first);
    }
    echo = 0;
    o.button.setAttribute("aria-pressed", "true");
    o.button.textContent = "End talk";
    listen();
  }
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) returned();
    else if (!picking) stop("The conversation ended when you left this page.");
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
      you: talking && you <= Math.max(LOUD, echo) ? 0 : loudness(you),
      agent: talking ? loudness(agentLevel()) : 0,
    };
  }
  return {
    toggle,
    stop,
    answer,
    /** The person opens the window to choose files, or it has closed. */
    choosing,
    on: () => on,
    mode,
    levels,
    caption: () => caption,
    /** Why the last answer was not spoken by the chosen voice. */
    aside,
    /** Stops the agent's voice and listens. */
    interrupt() {
      if (talking) interrupt("press");
    },
  };
}
