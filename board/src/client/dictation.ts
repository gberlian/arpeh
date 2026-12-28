/** The chat box and every decision answer share one microphone, so only one recording runs at a time.
 * Words come from the board’s speech service when it is ready, otherwise from the browser’s own recognition.
 * A pause, a lost connection or a recognition that ends by itself does not end the recording. */
import { openMicrophone, type Microphone } from "./microphone";

type Results = ArrayLike<ArrayLike<{ transcript: string }>>;
type Recognition = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  processLocally?: boolean;
  start(): void;
  stop(): void;
  abort(): void;
  onaudiostart: (() => void) | null;
  onend: (() => void) | null;
  onresult: ((event: { results: Results }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
};
type RecognitionClass = {
  new (): Recognition;
  available?(options: object): Promise<string>;
};
export type DictationTarget = {
  field: HTMLTextAreaElement;
  button: HTMLButtonElement;
  status: HTMLElement;
  /** The button's title while nothing is recorded, and the line shown when the text reaches the field's limit. */
  idle: string;
  full: string;
  owner?: unknown;
  current?: () => boolean;
  written?: () => void;
  /** A microphone that is already open, with what it heard just before. */
  open?: typeof openMicrophone;
  /** The recording is over, with the line that is shown. */
  ended?: (message: string) => void;
  /** A remark that stays beside "Listening". */
  aside?: () => string;
  /** The page is only covered, by the window to choose a file: the recording goes on. */
  covered?: () => boolean;
};
export type SpeechService = {
  state(): Promise<{ set: boolean; ready: boolean }>;
  post(
    query: string,
    audio: Uint8Array<ArrayBuffer>,
    signal: AbortSignal,
  ): Promise<Response>;
};
type Engine = {
  /** Takes the last words, then ends the session. */ stop(): void;
  /** Lets go of the microphone at once. */ abort(): void;
};
type Session = {
  target: DictationTarget;
  engine?: Engine;
  before: string;
  after: string;
  rendered: string;
  /** Words of earlier recognitions of this recording, and all its words so far. */
  kept: string;
  text: string;
  own: boolean;
  stopping: boolean;
  /** A conversation does not wait for the second reading of the whole recording. */
  quick?: boolean;
  note: string;
  hint?: ReturnType<typeof setTimeout>;
  quiet?: ReturnType<typeof setTimeout>;
  finished: Promise<boolean>;
  resolve(whole: boolean): void;
};

const ERRORS: Record<string, string> = {
  "not-allowed": "Allow microphone access in your browser and try again.",
  "service-not-allowed":
    "Speech recognition is unavailable. Try your keyboard’s dictation.",
  "audio-capture": "The browser could not access a microphone.",
  "language-not-supported":
    "This browser can’t dictate in the selected language. Try another language or your keyboard’s dictation.",
  aborted: "The browser stopped the dictation. Press the microphone to go on.",
};
const NOTHING =
  "No speech was transcribed. Check your microphone and try again.";
const LAST_WORDS =
  "The last words may be missing. Check the text before you send it.";
/** A recording without a new word ends after this long, so a forgotten microphone does not stay open. */
const QUIET = 10 * 60_000;
/** Bytes sent at once, and bytes kept while the board cannot be reached (about ten minutes). */
const MOST = 1_000_000,
  UNSENT = 20_000_000;

const join = (...parts: string[]) =>
  parts
    .map((part) => part.trim())
    .filter(Boolean)
    .join(" ");
const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

export function showDictation(status: HTMLElement, text: string) {
  status.textContent = text;
  status.hidden = !text;
}

export function createDictation(
  language: () => { locale: string; name: string },
  service?: SpeechService,
) {
  const speech = window as unknown as {
    SpeechRecognition?: RecognitionClass;
    webkitSpeechRecognition?: RecognitionClass;
  };
  const Recognizer = speech.SpeechRecognition || speech.webkitSpeechRecognition;
  const visited = new WeakSet<EventTarget>();
  let session: Session | undefined,
    onDevice: string | undefined,
    state = { set: false, ready: false };

  function refresh() {
    service
      ?.state()
      .then((now) => {
        state = { set: now.set === true, ready: now.ready === true };
      })
      .catch(() => {});
  }
  function languageChanged() {
    cancel();
    const { locale } = language();
    Recognizer?.available?.({
      langs: [locale],
      processLocally: true,
      quality: "dictation",
    })
      .then((status) => {
        if (language().locale === locale)
          onDevice = status === "available" ? locale : undefined;
      })
      .catch(() => {});
  }
  /** `whole`: every spoken word is in the field, so a waiting Send may go on. */
  function end(ended: Session, message = "", whole = false) {
    if (session !== ended) return;
    clearTimeout(ended.hint);
    clearTimeout(ended.quiet);
    session = undefined;
    try {
      ended.engine?.abort();
    } catch {}
    ended.target.button.setAttribute("aria-pressed", "false");
    ended.target.button.title = ended.target.idle;
    showDictation(ended.target.status, message || ended.note);
    ended.resolve(whole);
    ended.target.ended?.(message || ended.note);
    if (ended.own) refresh();
  }
  function cancel(message = "") {
    if (session) end(session, message);
  }
  /** Ends the recording with its last words. Resolves true when all of them are in the field. */
  function finish(note = "", quick = false): Promise<boolean> {
    const now = session;
    if (!now) return Promise.resolve(true);
    if (!now.stopping) {
      now.stopping = true;
      now.quick = quick;
      now.note = note;
      clearTimeout(now.hint);
      clearTimeout(now.quiet);
      showDictation(now.target.status, "Finishing dictation…");
      now.engine?.stop();
    }
    return now.finished;
  }
  function listening(now: Session) {
    if (session !== now || now.stopping) return;
    const aside = now.target.aside?.();
    showDictation(
      now.target.status,
      (now.own
        ? "Listening"
        : "Listening · " +
          language().name +
          (state.set
            ? " · browser recognition, the speech service is not available"
            : "")) + (aside ? " · " + aside : ""),
    );
  }
  function waitForWords(now: Session) {
    clearTimeout(now.quiet);
    now.quiet = setTimeout(() => {
      if (session === now)
        void finish("Dictation ended after 10 minutes without a new word.");
    }, QUIET);
  }
  /** Puts the words of the running recognition after the kept ones. False when the recording has ended. */
  function write(now: Session, words: string): boolean {
    if (session !== now) return false;
    const { target } = now,
      { field } = target;
    if (!field.isConnected || target.current?.() === false) {
      cancel();
      return false;
    }
    if (field.value !== now.rendered) {
      cancel("Dictation ended because the text was changed.");
      return false;
    }
    const transcript = join(now.kept, words);
    if (!transcript || transcript === now.text) return true;
    const prefix = now.before && now.before.trimEnd() === now.before ? " " : "";
    const suffix =
      now.after &&
      now.after.trimStart() === now.after &&
      !",.!?;:".includes(now.after.charAt(0))
        ? " "
        : "";
    const limit = field.maxLength < 0 ? Infinity : field.maxLength;
    const available =
      limit -
      now.before.length -
      now.after.length -
      prefix.length -
      suffix.length;
    const spoken = transcript.slice(0, Math.max(0, available)).trimEnd();
    if (spoken) {
      const left = now.before + prefix + spoken;
      if (!now.text) {
        clearTimeout(now.hint);
        listening(now);
      }
      now.rendered = left + suffix + now.after;
      now.text = transcript;
      field.value = now.rendered;
      field.setSelectionRange(left.length, left.length);
      if (!now.stopping) waitForWords(now);
      target.written?.();
      field.dispatchEvent(new Event("input", { bubbles: true }));
    }
    if (transcript.length > available) cancel(target.full);
    return session === now;
  }

  /** The browser’s recognition ends by itself after a pause or a fault; it is started again until the person stops it. */
  function browserEngine(now: Session): Engine {
    let recognition: Recognition | undefined,
      running = false,
      fails = 0;
    let again: ReturnType<typeof setTimeout> | undefined,
      patience: ReturnType<typeof setTimeout> | undefined;
    const begin = () => {
      const mine = new Recognizer!(),
        begun = Date.now();
      let heard = false,
        error = "";
      recognition = mine;
      mine.lang = language().locale;
      if ("processLocally" in mine && onDevice === mine.lang)
        mine.processLocally = true;
      mine.continuous = true;
      mine.interimResults = true;
      mine.onaudiostart = () => listening(now);
      mine.onresult = (event) => {
        if (session !== now || recognition !== mine) return;
        heard = true;
        fails = 0;
        write(
          now,
          join(
            ...Array.from(
              event.results,
              (result) => result[0]?.transcript || "",
            ),
          ),
        );
      };
      mine.onerror = (event) => {
        error = event.error;
        if (recognition === mine && ERRORS[error]) end(now, ERRORS[error]);
      };
      mine.onend = () => {
        if (session !== now || recognition !== mine) return;
        running = false;
        if (now.stopping) return end(now, now.text ? "" : NOTHING, true);
        now.kept = now.text;
        if (error === "network" || (!heard && Date.now() - begun < 1500))
          fails++;
        if (fails > 5)
          return end(
            now,
            "Dictation lost its connection. Your text is kept; press the microphone to go on.",
          );
        if (fails > 1)
          showDictation(now.target.status, "Reconnecting dictation…");
        again = setTimeout(begin, fails ? 250 * 2 ** fails : 0);
      };
      try {
        mine.start();
        running = true;
      } catch {
        end(now, "Could not start dictation. Try your keyboard’s dictation.");
      }
    };
    // Set before the first start, which may end the session at once.
    const engine: Engine = {
      stop() {
        clearTimeout(again);
        if (!running) return end(now, now.text ? "" : NOTHING, true);
        patience = setTimeout(
          () => end(now, now.text ? "" : NOTHING, true),
          3000,
        );
        try {
          recognition!.stop();
        } catch {
          end(now, "", true);
        }
      },
      abort() {
        clearTimeout(again);
        clearTimeout(patience);
        recognition?.abort();
      },
    };
    now.engine = engine;
    now.own = false;
    begin();
    return engine;
  }
  function useBrowser(now: Session) {
    now.kept = now.text;
    if (Recognizer) browserEngine(now);
    else
      end(
        now,
        "The speech service is not available. Your text is kept; go on with your keyboard’s dictation.",
      );
  }

  /** Sends the microphone to the board. What the board has not confirmed is sent again; after a board restart the unfinished phrase is too. */
  function serviceEngine(now: Session): Engine {
    let id = crypto.randomUUID(),
      rate = 16000,
      microphone: Microphone | undefined,
      closed = false,
      done = false;
    let pieces: Uint8Array[] = [],
      base = 0,
      size = 0,
      sent = 0,
      sealed = "",
      fails = 0,
      ending = false,
      deadline = 0;
    const cut = (from: number, to: number) => {
      const out = new Uint8Array(to - from);
      let at = base;
      for (const piece of pieces) {
        const a = Math.max(from, at),
          b = Math.min(to, at + piece.length);
        if (a < b) out.set(piece.subarray(a - at, b - at), a - from);
        at += piece.length;
      }
      return out;
    };
    const query = (more: Record<string, string> = {}) =>
      new URLSearchParams({
        id,
        at: String(sent),
        rate: String(rate),
        ...more,
      }).toString();
    const release = () => {
      closed = true;
      microphone?.close();
      microphone = undefined;
    };
    const run = async () => {
      while (session === now && !closed) {
        if (ending && !size) return end(now, now.text ? "" : NOTHING, true);
        // A quarter of a second at a time.
        if (!ending && size - sent < rate / 2) {
          await sleep(60);
          continue;
        }
        const to = Math.min(size, sent + MOST),
          last = ending && to === size;
        let answer: {
          state: string;
          text?: string;
          size?: number;
          sealed?: string;
          sealedAt?: number;
          draft?: string;
        };
        try {
          const response = await service!.post(
            query(
              last ? { end: "1", ...(now.quick ? { quick: "1" } : {}) } : {},
            ),
            cut(sent, to),
            AbortSignal.timeout(last ? 15_000 : 8000),
          );
          if (response.ok) answer = await response.json();
          else if (response.status >= 400 && response.status < 500)
            answer = { state: "off" };
          else throw Error(String(response.status));
        } catch {
          if (session !== now) return;
          fails++;
          if (ending && Date.now() > deadline) return end(now, LAST_WORDS);
          if (size - sent > UNSENT)
            return end(
              now,
              "The board could not be reached for ten minutes. " + LAST_WORDS,
            );
          if (fails === 2 && !now.stopping)
            showDictation(
              now.target.status,
              "Connection lost. Still recording; the words will follow.",
            );
          await sleep(Math.min(3000, 200 * 2 ** fails));
          continue;
        }
        if (session !== now) return;
        if (fails > 1) listening(now);
        fails = 0;
        if (answer.state === "gone") {
          // The board restarted. Finished phrases stay; the unfinished one is heard again from its start.
          now.kept = join(now.kept, sealed);
          sealed = "";
          id = crypto.randomUUID();
          size -= base;
          base = sent = 0;
        } else if (answer.state === "off") {
          if (answer.text && !write(now, answer.text)) return;
          release();
          state = { set: true, ready: false };
          return now.stopping ? end(now, LAST_WORDS) : useBrowser(now);
        } else if (answer.state === "done") {
          done = true;
          if (answer.text && !write(now, answer.text)) return;
          return end(now, now.text ? "" : NOTHING, true);
        } else {
          sent = answer.size ?? to;
          sealed = answer.sealed ?? "";
          while (
            pieces.length &&
            base + pieces[0]!.length <= Math.min(sent, answer.sealedAt ?? 0)
          )
            base += pieces.shift()!.length;
          const words = join(sealed, answer.draft ?? "");
          if (words && !write(now, words)) return;
        }
      }
    };
    (now.target.open ?? openMicrophone)(
      (pcm) => {
        if (!closed) {
          pieces.push(pcm);
          size += pcm.length;
        }
      },
      () => {
        if (session === now && !closed)
          void finish("The microphone was disconnected.");
      },
    ).then(
      (opened) => {
        if (session !== now || closed) return opened.close();
        microphone = opened;
        rate = opened.rate;
        listening(now);
        void run();
      },
      (error) => {
        if (session !== now) return;
        closed = true;
        if (error?.name === "NotAllowedError") end(now, ERRORS["not-allowed"]);
        else if (error?.name === "NotFoundError")
          end(now, ERRORS["audio-capture"]);
        else useBrowser(now);
      },
    );
    return {
      stop() {
        if (!microphone) return end(now, now.text ? "" : NOTHING, true);
        // The word being spoken when the button is pressed is still on its way from the microphone.
        setTimeout(() => {
          microphone?.close();
          deadline = Date.now() + 20_000;
          ending = true;
        }, 300);
      },
      abort() {
        const heard = size > 0 && !done && !closed;
        release();
        pieces = [];
        if (heard)
          service!
            .post(
              query({ drop: "1" }),
              new Uint8Array(0),
              AbortSignal.timeout(4000),
            )
            .catch(() => {});
      },
    };
  }

  const serviceUsable = () =>
    state.ready &&
    !!service &&
    window.isSecureContext &&
    !!navigator.mediaDevices?.getUserMedia &&
    typeof AudioWorkletNode === "function";

  function toggle(target: DictationTarget) {
    if (session?.target.button === target.button) {
      void finish();
      return;
    }
    cancel();
    const { field, button, status } = target;
    const own = serviceUsable();
    if (!own && (!Recognizer || !window.isSecureContext)) {
      field.focus();
      showDictation(status, "Use your keyboard’s dictation in this browser.");
      return;
    }
    // A restored draft that was never focused reports its cursor at the start; new words belong after it.
    const placed = visited.has(field),
      length = field.value.length;
    let resolve!: (whole: boolean) => void;
    const finished = new Promise<boolean>((done) => {
      resolve = done;
    });
    const now: Session = {
      target,
      rendered: field.value,
      kept: "",
      text: "",
      own,
      stopping: false,
      note: "",
      finished,
      resolve,
      before: field.value.slice(0, placed ? field.selectionStart : length),
      after: field.value.slice(placed ? field.selectionEnd : length),
    };
    session = now;
    button.setAttribute("aria-pressed", "true");
    button.title = "Stop dictation";
    showDictation(status, "Starting microphone…");
    now.hint = setTimeout(() => {
      if (session === now && !now.stopping)
        showDictation(status, "Nothing heard yet. Still listening.");
    }, 18_000);
    waitForWords(now);
    if (own) now.engine = serviceEngine(now);
    else browserEngine(now);
  }
  // Typing over the dictated text, or choosing an option that clears it, ends the recording.
  const edited = () => {
    if (session && session.target.field.value !== session.rendered)
      cancel("Dictation ended because the text was changed.");
  };
  document.addEventListener("focusin", (event) => {
    if (event.target) visited.add(event.target);
  });
  document.addEventListener("input", edited);
  document.addEventListener("change", edited);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) {
      if (!session) refresh();
    } else if (!session?.target.covered?.())
      void finish("Dictation ended when you left this page.");
  });
  window.addEventListener("pagehide", () => cancel());
  languageChanged();
  refresh();
  return {
    toggle,
    cancel,
    finish,
    languageChanged,
    refresh,
    own: () => session?.own === true,
    /** Whether speech can be recognised here, by the board's service or by the browser. */
    available: () =>
      serviceUsable() || (!!Recognizer && window.isSecureContext),
    target: () => session?.target,
  };
}
