import { REPLY_LANGUAGES, type ReplyLanguage } from "./harness/reply-language.ts";

const SPEECH_LOCALES: Record<ReplyLanguage, string> = {
  en:"en-US", ru:"ru-RU", es:"es-ES", fr:"fr-FR", de:"de-DE", id:"id-ID", it:"it-IT", pt:"pt-BR",
  nl:"nl-NL", pl:"pl-PL", uk:"uk-UA", tr:"tr-TR", ar:"ar-SA", hi:"hi-IN", zh:"zh-CN", ja:"ja-JP", ko:"ko-KR", vi:"vi-VN",
};

export function chatDictationLanguage(preferred?: ReplyLanguage) {
  const choice = (Object.keys(SPEECH_LOCALES) as ReplyLanguage[]).map(code =>
    `<option value="${SPEECH_LOCALES[code]}"${code === preferred ? " selected" : ""}>${REPLY_LANGUAGES[code]}</option>`).join("");
  return `<label id="chat-dictation-language-label" title="Dictation language"><span aria-hidden="true"></span><select id="chat-dictation-language" aria-label="Dictation language"><option value="">Device language</option>${choice}</select></label>`;
}

export const CHAT_DICTATION_BUTTON = '<button type="button" id="chat-dictate" aria-label="Dictate message" title="Dictate message" aria-pressed="false"><span class="chat-mic-icon" aria-hidden="true"></span></button>';
export const CHAT_DICTATION_STATUS = '<output id="chat-dictation-status" aria-live="polite" hidden></output>';

export const CHAT_DICTATION_CSS = `
#chat-dictate { display:inline-grid; place-items:center; flex:none; width:32px; min-height:32px; padding:0; }
#chat-dictate[aria-pressed=true] { color:var(--hot); border-color:currentColor; }
#chat-dictation-language-label { position:relative; display:grid; place-items:center; flex:none; width:32px; min-height:32px; color:var(--mute); font-size:calc(11px * var(--font-scale)); }
#chat-dictation-language-label:hover, #chat-dictation-language-label:focus-within { color:var(--text); }
#chat-dictation-language-label:has(select:focus-visible) { outline:2px solid var(--done); border-radius:4px; }
#chat-dictation-language { position:absolute; inset:0; width:100%; height:100%; opacity:0; cursor:pointer; }
.chat-mic-icon { position:relative; width:12px; height:11px; margin-top:4px; border:1.5px solid currentColor; border-top:0; border-radius:0 0 8px 8px; }
.chat-mic-icon::before { content:""; position:absolute; inset-block-start:-5px; inset-inline-start:50%; transform:translateX(-50%); width:5px; height:12px; border:1.5px solid currentColor; border-radius:5px; background:var(--ink); }
.chat-mic-icon::after { content:""; position:absolute; inset-block-end:-4px; inset-inline-start:50%; transform:translateX(-50%); width:1.5px; height:4px; background:currentColor; }
#chat-dictation-status:not([hidden]) { display:block; padding:0 9px 8px; font-size:calc(12px * var(--font-scale)); color:var(--mute); }
@media (pointer:coarse) { #chat-dictate, #chat-dictation-language-label { width:36px; min-height:36px; } }
`;

export const CHAT_DICTATION_CLIENT = `
const dictateButton = document.getElementById("chat-dictate");
const dictationStatus = document.getElementById("chat-dictation-status");
const dictationLanguage = document.getElementById("chat-dictation-language");
const dictationLanguageLabel = document.getElementById("chat-dictation-language-label");
const dictationLanguageKey = "apetown-dictation-language:" + RAY;
const DictationRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
let onDeviceSpeechLocale;
let chatDictation;

try {
  const saved = localStorage.getItem(dictationLanguageKey);
  if (saved !== null && [...dictationLanguage.options].some(option => option.value === saved)) dictationLanguage.value = saved;
} catch {}
const speechLocale = () => dictationLanguage.value || navigator.language || "en-US";
function paintDictationLanguage() {
  const locale = speechLocale();
  dictationLanguageLabel.querySelector("span").textContent = locale.split("-")[0].toUpperCase();
  if (typeof DictationRecognition?.available === "function") {
    DictationRecognition.available({ langs:[locale], processLocally:true, quality:"dictation" }).then(status => {
      if (speechLocale() === locale) onDeviceSpeechLocale = status === "available" ? locale : undefined;
    }).catch(() => {});
  }
}
dictationLanguage.onchange = () => {
  cancelChatDictation();
  try { localStorage.setItem(dictationLanguageKey, dictationLanguage.value); } catch {}
  paintDictationLanguage();
};
paintDictationLanguage();

function showDictationStatus(text) {
  dictationStatus.textContent = text;
  dictationStatus.hidden = !text;
}

function endChatDictation(session, message = "") {
  if (!session || chatDictation !== session) return;
  clearTimeout(session.timer);
  chatDictation = undefined;
  dictateButton.setAttribute("aria-pressed", "false");
  dictateButton.title = "Dictate message";
  showDictationStatus(message);
}

function cancelChatDictation(message = "") {
  const session = chatDictation;
  if (!session) { showDictationStatus(message); return; }
  endChatDictation(session, message);
  try { session.recognition.abort(); } catch {}
}

function paintChatDictation(state) {
  dictateButton.disabled = state.sending || !!state.resetting;
  if (chatDictation && (chatDictation.owner !== state || compose.hidden || dictateButton.disabled)) cancelChatDictation();
}

dictateButton.onclick = () => {
  if (chatDictation) {
    if (chatDictation.stopping) return;
    chatDictation.stopping = true;
    showDictationStatus("Finishing dictation…");
    clearTimeout(chatDictation.timer);
    chatDictation.timer = setTimeout(cancelChatDictation, 3000);
    try { chatDictation.recognition.stop(); } catch { cancelChatDictation(); }
    return;
  }
  if (!DictationRecognition || !window.isSecureContext) {
    chatText.focus();
    showDictationStatus("Use your keyboard’s dictation in this browser.");
    return;
  }
  const recognition = new DictationRecognition();
  recognition.lang = speechLocale();
  if ("processLocally" in recognition && onDeviceSpeechLocale === recognition.lang) recognition.processLocally = true;
  recognition.continuous = true;
  recognition.interimResults = true;
  const session = {
    recognition, owner:composerState(), rendered:chatText.value,
    before:chatText.value.slice(0,chatText.selectionStart), after:chatText.value.slice(chatText.selectionEnd),
  };
  chatDictation = session;
  dictateButton.setAttribute("aria-pressed", "true");
  dictateButton.title = "Stop dictation";
  showDictationStatus("Starting microphone…");
  session.timer = setTimeout(() => cancelChatDictation("The browser didn’t return any text. Try your keyboard’s dictation."), 18_000);
  recognition.onaudiostart = () => {
    if (chatDictation === session && !session.stopping) {
      const language = dictationLanguage.value ? dictationLanguage.selectedOptions[0].textContent : speechLocale();
      showDictationStatus("Listening · " + language);
    }
  };
  recognition.onresult = event => {
    if (chatDictation !== session) return;
    if (composerState() !== session.owner || chatText.value !== session.rendered) { cancelChatDictation(); return; }
    const transcript = Array.from(event.results, result => result[0]?.transcript.trim() || "").filter(Boolean).join(" ");
    if (!transcript) return;
    const prefix = session.before && !/\\s$/.test(session.before) ? " " : "";
    const suffix = session.after && !/^[\\s,.!?;:]/.test(session.after) ? " " : "";
    const available = chatText.maxLength - session.before.length - session.after.length - prefix.length - suffix.length;
    const spoken = transcript.slice(0, Math.max(0, available)).trimEnd();
    if (spoken) {
      const left = session.before + prefix + spoken;
      session.rendered = left + suffix + session.after;
      chatText.value = session.rendered;
      chatText.setSelectionRange(left.length, left.length);
      session.owner.text = session.rendered;
      session.transcribed = true;
      if (!session.stopping) clearTimeout(session.timer);
      session.owner.retry = null;
      chatText.dispatchEvent(new Event("input", { bubbles:true }));
    }
    if (transcript.length > available) {
      endChatDictation(session, "The draft reached its character limit.");
      recognition.abort();
    }
  };
  recognition.onerror = event => endChatDictation(session, ({
    "not-allowed":"Allow microphone access in your browser and try again.",
    "service-not-allowed":"Speech recognition is unavailable. Try your keyboard’s dictation.",
    "audio-capture":"The browser could not access a microphone.",
    "no-speech":"No speech detected. Check your microphone and try again.",
    "language-not-supported":"This browser can’t dictate in the selected language. Try another language or your keyboard’s dictation.",
    "network":"Dictation lost its connection. Try again.",
    "aborted":"",
  })[event.error] ?? "Dictation stopped. Try again.");
  recognition.onend = () => endChatDictation(session, session.transcribed || session.stopping ? "" : "No speech was transcribed. Check your microphone and try again.");
  try { recognition.start(); }
  catch { endChatDictation(session, "Could not start dictation. Try your keyboard’s dictation."); }
};

chatText.addEventListener("input", () => {
  if (chatDictation && chatText.value !== chatDictation.rendered) cancelChatDictation();
});
compose.addEventListener("submit", () => cancelChatDictation(), true);
document.addEventListener("visibilitychange", () => { if (document.hidden) cancelChatDictation(); });
window.addEventListener("pagehide", () => cancelChatDictation());
`;
