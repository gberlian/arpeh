/** The quotes above the message box and in sent messages: markup and styles. */
export const CHAT_QUOTES_HTML =
  '<div id="chat-quotes" role="group" aria-label="Quotes in your message" hidden></div>';
export const CHAT_QUOTE_CSS = `
#chat-quotes { padding:8px 8px 0; max-height:32vh; overflow:auto; overscroll-behavior:contain; }
.quote-list { display:grid; gap:6px; }
.turn .quote-list { margin:2px 0 6px; }
.quote-item { display:flex; align-items:flex-start; min-width:0; border-inline-start:3px solid var(--done); border-radius:4px; background:color-mix(in srgb, var(--text) 6%, transparent); }
.quote-ref { flex:1; min-width:0; padding:5px 9px; color:var(--soft); text-decoration:none; font-size:calc(12.5px * var(--font-scale)); line-height:1.45; }
.quote-ref:hover .quote-words { color:var(--text); }
.quote-ref:focus-visible { outline:2px solid var(--done); outline-offset:1px; }
.quote-ref small { display:block; color:var(--mute); font-size:calc(11px * var(--font-scale)); font-weight:600; }
.quote-words { display:-webkit-box; -webkit-box-orient:vertical; -webkit-line-clamp:3; overflow:hidden; white-space:pre-wrap; overflow-wrap:anywhere; }
.turn .quote-words { -webkit-line-clamp:6; }
.quote-item > button { flex:none; width:30px; min-height:30px; padding:0; border:0; background:transparent; color:var(--mute); font-size:17px; line-height:1; cursor:pointer; }
.quote-item > button:hover { color:var(--text); }
.turn-head { display:flex; align-items:baseline; font-size:calc(11px * var(--font-scale)); }
.turn .quote-whole { margin:0 0 0 8px; padding:0; border:0; background:none; color:var(--mute); font:inherit; font-weight:400; text-decoration:underline; cursor:pointer; opacity:0; }
.agent-turn-activity .quote-whole { margin:0; font-size:13px; }
.ex:hover .quote-whole, .quote-whole:focus-visible { opacity:1; }
.chat:has(#chat-compose[hidden]) .quote-whole { display:none; }
#quote-selection { position:fixed; z-index:40; min-height:32px; padding:4px 14px; border:0; border-radius:16px; background:var(--text); color:var(--ink); font-size:13px; font-weight:600; cursor:pointer; box-shadow:0 2px 10px rgb(0 0 0 / .3); }
#quote-selection[hidden] { display:none; }
.msg[data-quoted] { outline:2px solid var(--done); outline-offset:4px; border-radius:2px; }
::highlight(quoted) { background-color:Mark; color:MarkText; }
@media (hover:none) { .turn .quote-whole { opacity:1; min-height:32px; } }
@media (pointer:coarse) { #quote-selection { min-height:44px; padding:8px 24px; border-radius:22px; font-size:15px; } .quote-item > button { width:44px; min-height:44px; } }
`;
