import {
  REPLY_LANGUAGES,
  type ReplyLanguage,
} from "./harness/reply-language.ts";

const SPEECH_LOCALES: Record<ReplyLanguage, string> = {
  en: "en-US",
  ru: "ru-RU",
  es: "es-ES",
  fr: "fr-FR",
  de: "de-DE",
  id: "id-ID",
  it: "it-IT",
  pt: "pt-BR",
  nl: "nl-NL",
  pl: "pl-PL",
  uk: "uk-UA",
  tr: "tr-TR",
  ar: "ar-SA",
  hi: "hi-IN",
  zh: "zh-CN",
  ja: "ja-JP",
  ko: "ko-KR",
  vi: "vi-VN",
};

export function chatDictationLanguage(preferred?: ReplyLanguage) {
  const choice = (Object.keys(SPEECH_LOCALES) as ReplyLanguage[])
    .map(
      (code) =>
        `<option value="${SPEECH_LOCALES[code]}"${code === preferred ? " selected" : ""}>${REPLY_LANGUAGES[code]}</option>`,
    )
    .join("");
  return `<label id="chat-dictation-language-label" title="Dictation language"><span>Dictation language</span><select id="chat-dictation-language" aria-label="Dictation language"><option value="">Device language</option>${choice}</select></label>`;
}

export const CHAT_DICTATION_BUTTON =
  '<button type="button" id="chat-dictate" aria-label="Dictate message" title="Dictate message" aria-pressed="false"><span class="chat-mic-icon" aria-hidden="true"></span></button><button type="button" id="chat-talk" title="Talk with your personal agent" aria-pressed="false" hidden>Talk</button>';
export const CHAT_DICTATION_STATUS =
  '<output id="chat-dictation-status" aria-live="polite" hidden></output>';

export const CHAT_DICTATION_CSS = `
#chat-dictate { display:inline-grid; place-items:center; flex:none; width:32px; min-height:32px; padding:0; }
#chat-talk[hidden] { display:none; }
#chat-talk { flex:none; white-space:nowrap; }
#chat-talk[aria-pressed=true], #chat-dictate[aria-pressed=true] { color:var(--hot); border-color:currentColor; }
#chat-dictation-language-label { display:flex; gap:12px; align-items:center; justify-content:space-between; color:var(--text); }
.chat-mic-icon { position:relative; width:12px; height:11px; margin-top:4px; border:1.5px solid currentColor; border-top:0; border-radius:0 0 8px 8px; }
.chat-mic-icon::before { content:""; position:absolute; inset-block-start:-5px; inset-inline-start:50%; transform:translateX(-50%); width:5px; height:12px; border:1.5px solid currentColor; border-radius:5px; background:var(--ink); }
.chat-mic-icon::after { content:""; position:absolute; inset-block-end:-4px; inset-inline-start:50%; transform:translateX(-50%); width:1.5px; height:4px; background:currentColor; }
#chat-dictation-status:not([hidden]) { display:block; padding:0 9px 8px; font-size:calc(12px * var(--font-scale)); color:var(--mute); }
@media (pointer:coarse) { #chat-dictate { width:36px; min-height:36px; } }
.dictation-field { position:relative; margin:6px 0 0; }
.card-decision .dictation-field textarea { margin:0; padding-inline-end:52px !important; }
#pbody .dictate { position:absolute; inset-block-start:5px; inset-inline-end:6px; display:grid; place-items:center; width:32px; min-height:32px; padding:0 !important; }
#pbody .dictate[aria-pressed=true] { color:var(--hot) !important; border-color:currentColor !important; }
.dictation-status:not([hidden]) { display:block; padding:6px 2px 0; font-size:calc(12px * var(--font-scale)); color:var(--mute); }
@media (pointer:coarse) { #pbody .dictate { width:36px; min-height:36px; } }
`;
