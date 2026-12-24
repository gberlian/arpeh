/** Owner 23 Dec: the chat box and every decision answer share one microphone, so only one recording runs at a time. */
type Recognition = {
  lang: string; continuous: boolean; interimResults: boolean; processLocally?: boolean;
  start(): void; stop(): void; abort(): void;
  onaudiostart: (() => void) | null; onend: (() => void) | null;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
};
type RecognitionClass = { new(): Recognition; available?(options: object): Promise<string> };
export type DictationTarget = {
  field: HTMLTextAreaElement; button: HTMLButtonElement; status: HTMLElement;
  /** The button's title while nothing is recorded, and the line shown when the text reaches the field's limit. */
  idle: string; full: string;
  owner?: unknown; current?: () => boolean; written?: () => void;
};
type Session = { target: DictationTarget; recognition: Recognition; before: string; after: string; rendered: string;
  timer?: ReturnType<typeof setTimeout>; stopping?: boolean; transcribed?: boolean };

const ERRORS: Record<string, string> = {
  'not-allowed': 'Allow microphone access in your browser and try again.',
  'service-not-allowed': 'Speech recognition is unavailable. Try your keyboard’s dictation.',
  'audio-capture': 'The browser could not access a microphone.',
  'no-speech': 'No speech detected. Check your microphone and try again.',
  'language-not-supported': 'This browser can’t dictate in the selected language. Try another language or your keyboard’s dictation.',
  network: 'Dictation lost its connection. Try again.',
  aborted: '',
};

export function showDictation(status: HTMLElement, text: string) {
  status.textContent = text;
  status.hidden = !text;
}

export function createDictation(language: () => { locale: string; name: string }) {
  const speech = window as unknown as { SpeechRecognition?: RecognitionClass; webkitSpeechRecognition?: RecognitionClass };
  const Recognizer = speech.SpeechRecognition || speech.webkitSpeechRecognition;
  const visited = new WeakSet<EventTarget>();
  let session: Session | undefined, onDevice: string | undefined;

  function languageChanged() {
    cancel();
    const { locale } = language();
    Recognizer?.available?.({ langs: [locale], processLocally: true, quality: 'dictation' }).then(status => {
      if (language().locale === locale) onDevice = status === 'available' ? locale : undefined;
    }).catch(() => {});
  }
  function end(ended: Session, message = '') {
    if (session !== ended) return;
    clearTimeout(ended.timer);
    session = undefined;
    ended.target.button.setAttribute('aria-pressed', 'false');
    ended.target.button.title = ended.target.idle;
    showDictation(ended.target.status, message);
  }
  function cancel(message = '') {
    const ended = session;
    if (!ended) return;
    end(ended, message);
    try { ended.recognition.abort(); } catch {}
  }
  function write(now: Session, results: ArrayLike<ArrayLike<{ transcript: string }>>) {
    const { target } = now, { field } = target;
    if (!field.isConnected || target.current?.() === false || field.value !== now.rendered) { cancel(); return; }
    const transcript = Array.from(results, result => result[0]?.transcript.trim() || '').filter(Boolean).join(' ');
    if (!transcript) return;
    const prefix = now.before && now.before.trimEnd() === now.before ? ' ' : '';
    const suffix = now.after && now.after.trimStart() === now.after && !',.!?;:'.includes(now.after.charAt(0)) ? ' ' : '';
    const limit = field.maxLength < 0 ? Infinity : field.maxLength;
    const available = limit - now.before.length - now.after.length - prefix.length - suffix.length;
    const spoken = transcript.slice(0, Math.max(0, available)).trimEnd();
    if (spoken) {
      const left = now.before + prefix + spoken;
      now.rendered = left + suffix + now.after;
      field.value = now.rendered;
      field.setSelectionRange(left.length, left.length);
      now.transcribed = true;
      if (!now.stopping) clearTimeout(now.timer);
      target.written?.();
      field.dispatchEvent(new Event('input', { bubbles: true }));
    }
    if (transcript.length > available) cancel(target.full);
  }
  function toggle(target: DictationTarget) {
    if (session?.target.button === target.button) {
      const now = session;
      if (now.stopping) return;
      now.stopping = true;
      showDictation(target.status, 'Finishing dictation…');
      clearTimeout(now.timer);
      now.timer = setTimeout(() => cancel(), 3000);
      try { now.recognition.stop(); } catch { cancel(); }
      return;
    }
    cancel();
    const { field, button, status } = target;
    if (!Recognizer || !window.isSecureContext) {
      field.focus();
      showDictation(status, 'Use your keyboard’s dictation in this browser.');
      return;
    }
    const recognition = new Recognizer();
    recognition.lang = language().locale;
    if ('processLocally' in recognition && onDevice === recognition.lang) recognition.processLocally = true;
    recognition.continuous = true;
    recognition.interimResults = true;
    // A restored draft that was never focused reports its cursor at the start; new words belong after it.
    const placed = visited.has(field), length = field.value.length;
    const now: Session = { target, recognition, rendered: field.value,
      before: field.value.slice(0, placed ? field.selectionStart : length), after: field.value.slice(placed ? field.selectionEnd : length) };
    session = now;
    button.setAttribute('aria-pressed', 'true');
    button.title = 'Stop dictation';
    showDictation(status, 'Starting microphone…');
    now.timer = setTimeout(() => { if (session === now) cancel('The browser didn’t return any text. Try your keyboard’s dictation.'); }, 18_000);
    recognition.onaudiostart = () => { if (session === now && !now.stopping) showDictation(status, 'Listening · ' + language().name); };
    recognition.onresult = event => { if (session === now) write(now, event.results); };
    recognition.onerror = event => end(now, ERRORS[event.error] ?? 'Dictation stopped. Try again.');
    recognition.onend = () => end(now, now.transcribed || now.stopping ? '' : 'No speech was transcribed. Check your microphone and try again.');
    try { recognition.start(); }
    catch { end(now, 'Could not start dictation. Try your keyboard’s dictation.'); }
  }
  // Typing over the dictated text, or choosing an option that clears it, ends the recording.
  const edited = () => { if (session && session.target.field.value !== session.rendered) cancel(); };
  document.addEventListener('focusin', event => { if (event.target) visited.add(event.target); });
  document.addEventListener('input', edited);
  document.addEventListener('change', edited);
  document.addEventListener('visibilitychange', () => { if (document.hidden) cancel(); });
  window.addEventListener('pagehide', () => cancel());
  languageChanged();
  return { toggle, cancel, languageChanged, target: () => session?.target };
}
