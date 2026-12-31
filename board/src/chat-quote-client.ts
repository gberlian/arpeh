/** The quotes in the message box and in sent messages: markup and styles. */
export const CHAT_QUOTES_HTML =
  '<div id="chat-quotes" role="group" aria-label="Quotes in your message" hidden></div>';
export const CHAT_QUOTE_CSS = `
[data-following]:not([hidden]) { display:flex; gap:8px; align-items:center; padding:6px 10px; border-bottom:1px solid var(--rule); font-size:13px; }
[data-following] span { flex:1; min-width:0; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; font-weight:600; }
[data-following] button { flex:none; font:inherit; }
.agent-turn-activity .open-message { color:var(--soft); font-size:13px; text-decoration:underline; }
#chat-lines.quoted { max-height:min(46vh,460px); overflow:auto; overscroll-behavior:contain; }
#chat-lines.quoted textarea { max-height:none; overflow:hidden; }
.chat .chat-compose textarea.quote-part { height:auto; min-height:0; padding:8px 12px 6px; }
.chat .chat-compose textarea.quote-part.bare:not(:focus) { height:14px !important; padding:0 12px; }
.quote-line { padding:0 10px; }
.turn .msg .quote-list { margin:8px 0; }
.turn .msg .msg-part > :first-child { margin-top:0; } .turn .msg .msg-part > :last-child { margin-bottom:0; }
.delivery-layout .chat-log .msg a.quote-ref { color:var(--soft); text-decoration:none; }
.reply-embed > summary b { color:var(--text); }
.reply-embed .reply-unread { padding:0 6px; border-radius:9px; background:var(--busy); color:var(--ink); font-size:calc(11px * var(--font-scale)); }
.chat .reply-embed.reply-embed > .doc-embed-body.doc-embed-body { color:var(--text); }
.chat .reply-embed.reply-embed.broken > .doc-embed-body.doc-embed-body { color:var(--mute); }
#chat-replies { padding:8px 8px 0; max-height:min(220px, 30vh); overflow:auto; overscroll-behavior:contain; }
#chat-replies > .reply-embed { margin:0 0 6px; }
#chat-replies[hidden] { display:none; }
.reply-pick { width:min(460px, calc(100vw - 32px)); max-height:min(560px, 80dvh); padding:16px; border:1px solid var(--rule); border-radius:8px; background:var(--row); color:var(--text); }
.reply-pick[open] { display:flex; flex-direction:column; gap:12px; }
.reply-pick h2 { margin:0; font-size:16px; }
.reply-pick input { min-height:40px; font-size:16px; }
.reply-pick-list { overflow:auto; min-height:0; }
.reply-pick-list > button { display:flex; justify-content:space-between; align-items:baseline; gap:12px; width:100%; min-height:40px; padding:8px; border:0; border-radius:4px; background:none; color:var(--text); font:inherit; text-align:left; cursor:pointer; }
.reply-pick-list > button:hover, .reply-pick-list > button:focus-visible { background:var(--hover, rgb(127 127 127 / .14)); }
.reply-pick-list small { flex:none; max-width:45%; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; color:var(--mute); }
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
body:not(.one-chat) .chat:has(#chat-compose[hidden]) .quote-whole { display:none; }
#quote-actions { position:fixed; z-index:40; display:flex; gap:6px; }
#quote-actions > button { min-height:32px; white-space:nowrap; padding:4px 14px; border:0; border-radius:16px; background:var(--text); color:var(--ink); font-size:13px; font-weight:600; cursor:pointer; box-shadow:0 2px 10px rgb(0 0 0 / .3); }
#quote-actions[hidden], #quote-actions > [hidden] { display:none; }
.msg[data-quoted] { outline:2px solid var(--done); outline-offset:4px; border-radius:2px; }
::highlight(quoted) { background-color:Mark; color:MarkText; }
@media (hover:none) { .turn .quote-whole { opacity:1; min-height:32px; } }
@media (pointer:coarse) { #quote-actions > button { min-height:44px; padding:8px 24px; border-radius:22px; font-size:15px; } .quote-item > button { width:44px; min-height:44px; } }
`;
