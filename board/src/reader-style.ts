/** The look of the document window's Read tab. Source Serif 4 ships with the board, italics and Cyrillic included,
 * so a document reads the same offline; the person's font, size, spacing and width settings override it. */
export const READING_FONTS = [
  "latin-normal",
  "latin-italic",
  "cyrillic-normal",
  "cyrillic-italic",
].map((name) => "source-serif-4-" + name + ".woff2");
const RANGES: Record<string, string> = {
  latin:
    "U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD",
  cyrillic: "U+0301,U+0400-045F,U+0490-0491,U+04B0-04B1,U+2116",
};
const face = (file: string) => {
  const [script, style] = file
    .replace("source-serif-4-", "")
    .replace(".woff2", "")
    .split("-") as [string, string];
  return `@font-face{font-family:'Source Serif 4';src:url(/board/vendor/fonts/${file}) format('woff2');font-style:${style};font-weight:200 900;font-display:swap;unicode-range:${RANGES[script]}}`;
};
/** A narrow window, or a document beside the chat: the contents open from a button instead of standing beside the text. */
export const NARROW = `  .document-reader { grid-template-columns:minmax(0, 1fr); }
  .reader-bar { grid-column:1; gap:8px; padding:6px 4px; } .reader-bar button > span { display:none; } .reader-bar [data-reader=prev], .reader-bar [data-reader=next] { flex:none; min-width:44px; justify-content:center; }
  .document-reader:not(.single) .reader-contents { display:inline-flex !important; }
  .reader-nav { display:none; position:absolute; inset:0 0 48px 0; z-index:2; border:0; background:var(--row); padding:10px 4px; } .document-reader.contents-open .reader-nav { display:block; } .reader-nav a { padding-top:9px; padding-bottom:9px; }
  .reader-scroll { padding:22px 4px 48px; } .reader-text { font-size:calc(17px * var(--font-scale, 1) * var(--my-document-scale, 1)); }
`;
export const READER_CSS =
  READING_FONTS.map(face).join("") +
  `
aside.panel.wide:not([hidden]):has(.document-reader:not([hidden])) { width:min(1320px, calc(100vw - 32px)); top:4vh; height:92vh; max-height:92vh; display:flex; flex-direction:column; overflow:hidden; padding-bottom:0; }
aside.panel.wide:has(.document-reader:not([hidden])) > .close { position:absolute; top:14px; right:16px; z-index:2; }
aside.panel.wide:has(.document-reader:not([hidden])) #pbody { flex:1; min-height:0; display:flex; flex-direction:column; }
#pbody > .pcard:has(.document-reader:not([hidden])) { flex:1; min-height:0; display:flex; flex-direction:column; margin-bottom:0; padding-bottom:0; }
.pcard > .doc-body:has(+ .document-reader) { flex:none; }
.pcard:has(.document-reader:not([hidden])) > .document-actions { margin-bottom:0; }
.document-reader { flex:1; min-height:0; position:relative; display:grid; grid-template-columns:minmax(200px, 280px) minmax(0, 1fr); grid-template-rows:minmax(0, 1fr) auto; border-top:1px solid var(--rule); }
.document-reader[hidden] { display:none; }
.document-reader > .mute { padding:24px; }
.reader-nav { position:relative; grid-row:1 / 3; overflow:auto; padding:14px 10px 24px 0; border-right:1px solid var(--rule); font:400 calc(13.5px * var(--font-scale, 1))/1.35 var(--font, system-ui); }
.reader-nav a { display:flex; gap:8px; padding:5px 10px; border-radius:6px; color:var(--soft); text-decoration:none; overflow-wrap:anywhere; }
.reader-nav a > span { flex:none; min-width:1.6em; text-align:right; color:var(--mute); font-variant-numeric:tabular-nums; }
.reader-nav a[data-level='2'] { padding-left:42px; color:var(--mute); }
.reader-nav a[data-level='3'] { padding-left:56px; color:var(--mute); }
.reader-nav a:hover, .reader-nav a:focus-visible { color:var(--text); background:color-mix(in srgb, var(--text) 7%, transparent); }
.reader-nav a[aria-current] { color:var(--text); background:color-mix(in srgb, var(--done) 18%, transparent); }
.document-reader.single { grid-template-columns:minmax(0, 1fr); }
.document-reader.single .reader-nav, .document-reader.single .reader-contents { display:none; }
.reader-scroll { overflow:auto; overscroll-behavior:contain; outline:none; padding:36px 40px 72px; }
.reader-text { max-width:var(--my-document-width, 70ch); margin:0 auto; color:var(--document-text, var(--text)); overflow-wrap:break-word;
  font:400 calc(18px * var(--font-scale, 1) * var(--my-document-scale, 1))/var(--document-line-height, 1.62) var(--my-document-font, var(--document-font, 'Source Serif 4', Charter, Georgia, serif)); font-optical-sizing:auto; font-kerning:normal; text-wrap:pretty; }
:is(aside.panel,.item-page) .document-reader .reader-scroll:focus-visible { outline:none !important; box-shadow:none !important; }
.reader-page + .reader-page { margin-top:2.5em; }
.document-reader .reader-text :is(h1,h2,h3,h4,h5,h6) { font-family:inherit; color:var(--text); font-weight:600; line-height:1.2; letter-spacing:-.008em; margin:1.7em 0 .5em; text-wrap:balance; overflow-wrap:anywhere; }
.document-reader .reader-text h1 { font-size:2em; } .document-reader .reader-text h2 { font-size:1.5em; } .document-reader .reader-text h3 { font-size:1.2em; } .document-reader .reader-text :is(h4,h5,h6) { font-size:1em; }
.document-reader .reader-page > :first-child { margin-top:0; } .document-reader .reader-page > h1:first-child + h2 { margin-top:1em; }
.reader-text :is(p,ul,ol,blockquote,pre,table,figure) { margin:0 0 1em; }
.reader-text :is(ul,ol) { padding-left:1.4em; } .reader-text li { margin:.3em 0; } .reader-text li > p { margin:0 0 .4em; } .reader-text li::marker { color:var(--mute); }
.reader-text .contains-task-list { list-style:none; padding-left:.2em; }
.reader-text strong { color:var(--text); font-weight:650; }
.reader-text a { color:var(--done); text-decoration-thickness:1px; text-underline-offset:.18em; }
.reader-text a.broken { color:var(--hot); }
.reader-text blockquote { margin-left:0; padding:.1em 0 .1em 1.1em; border-left:3px solid var(--rule); color:var(--soft); } .reader-text blockquote > :last-child { margin-bottom:0; }
.reader-text .work-callout::before { content:attr(data-callout); display:block; color:var(--text); font-weight:600; }
.reader-text :is(code,pre) { font-family:ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }
.reader-text code { font-size:.8em; padding:.12em .34em; border-radius:4px; background:color-mix(in srgb, var(--text) 9%, transparent); overflow-wrap:anywhere; }
.reader-text pre { font-size:.8em; padding:14px 16px; border-radius:8px; background:var(--ink); overflow:auto; line-height:1.5; tab-size:2; white-space:pre; } .reader-text pre code { font-size:inherit; padding:0; background:none; overflow-wrap:normal; }
.reader-text table { display:block; max-width:100%; overflow-x:auto; border-collapse:collapse; font-size:.88em; line-height:1.45; }
.reader-text :is(th,td) { padding:.5em .9em .5em 0; border-bottom:1px solid var(--rule); text-align:left; vertical-align:top; min-width:5em; } .reader-text th { color:var(--text); font-weight:600; }
.reader-text img { display:block; max-width:100%; max-height:78vh; height:auto; margin:0 auto; border-radius:6px; }
.reader-text figcaption, .reader-text .work-inline-caption { color:var(--mute); font-size:.85em; text-align:center; margin-top:.5em; }
.reader-text hr { border:0; border-top:1px solid var(--rule); margin:2em 0; } .reader-text .footnotes { font-size:.88em; } .reader-text .katex-html { display:none; }
.reader-text .hit { background:color-mix(in srgb, var(--done) 16%, transparent); box-shadow:0 0 0 6px color-mix(in srgb, var(--done) 16%, transparent); border-radius:2px; }
.reader-broken { color:var(--hot); overflow-wrap:anywhere; }
.reader-embed { margin:0 0 1em; border:1px solid var(--rule); border-radius:8px; overflow:hidden; }
.reader-embed > summary { display:flex; align-items:baseline; gap:10px; padding:7px 12px; cursor:pointer; list-style:none; color:var(--soft); font:500 calc(13.5px * var(--font-scale, 1))/1.4 var(--font, system-ui); }
.reader-embed > summary::-webkit-details-marker { display:none; } .reader-embed > summary::before { content:'▸'; color:var(--mute); } .reader-embed[open] > summary::before { content:'▾'; }
.reader-embed[open] > summary { border-bottom:1px solid var(--rule); } .reader-embed > summary:is(:hover,:focus-visible) { color:var(--text); background:color-mix(in srgb, var(--text) 5%, transparent); }
.reader-embed > summary > span { flex:1; min-width:0; overflow-wrap:anywhere; } .reader-embed > summary > a { color:var(--mute); text-decoration:none; } .reader-embed > summary > a:hover { color:var(--text); text-decoration:underline; }
.reader-embed-body { padding:16px 18px; } .document-reader .reader-embed-body > :first-child { margin-top:0; } .reader-embed-body > :last-child { margin-bottom:0; }
.reader-embed.whole > .reader-embed-body { max-height:70vh; overflow:auto; }
.reader-embed-body:has(> pre:only-child) { padding:0; } .reader-embed-body > pre:only-child { border-radius:0; }
.document-reader .reader-embed-body h1 { font-size:1.4em; } .document-reader .reader-embed-body h2 { font-size:1.25em; } .document-reader .reader-embed-body h3 { font-size:1.1em; }
.reader-embed-body > iframe { display:block; width:100%; aspect-ratio:16/9; border:0; }
.reader-text :is(.hljs-keyword,.hljs-built_in,.hljs-literal) { color:var(--syntax-keyword); } .reader-text .hljs-string { color:var(--syntax-string); } .reader-text .hljs-number { color:var(--syntax-number); }
.reader-text :is(.hljs-variable,.hljs-type) { color:var(--syntax-type); } .reader-text :is(.hljs-attr,.hljs-title) { color:var(--syntax-title); } .reader-text .hljs-comment { color:var(--mute); font-style:italic; }
.reader-text [data-quote-section] {vertical-align:middle;margin-left:8px;padding:2px 7px;font:normal 12px system-ui;user-select:none;color:var(--mute);border:1px solid var(--rule);border-radius:12px}
.reader-text [data-quote-section]::after {content:'Quote image'}
@media(hover:hover) { .reader-text [data-quote-section]:not(:focus-visible) { opacity:0; } .reader-text :is(h1,h2,h3,h4,h5,h6):hover > [data-quote-section] { opacity:1; } }
.reader-scroll [data-quote-selection]:not([hidden]) {position:sticky;bottom:12px;display:block;margin:auto;z-index:3;background:var(--text);color:var(--ink);padding:8px 14px;border-radius:18px}
#quote-preview{width:min(500px,96vw);max-height:94dvh;padding:14px;border:1px solid var(--rule);border-radius:14px;color:var(--text);background:var(--ink)}#quote-preview::backdrop{background:#12171c99}
#quote-preview canvas{display:block;margin:12px auto;width:100%;max-height:68dvh;object-fit:contain}#quote-preview :is(header,footer){display:flex;align-items:center;gap:6px;justify-content:space-between;flex-wrap:wrap;font-size:14px}#quote-preview button,#quote-preview a{padding:7px;border:1px solid var(--rule);border-radius:8px}#quote-preview a{background:var(--text);color:var(--ink)}
.reader-bar { grid-column:2; display:flex; align-items:center; justify-content:center; gap:12px; min-height:48px; padding:6px 16px; border-top:1px solid var(--rule); font:400 calc(13.5px * var(--font-scale, 1))/1.3 var(--font, system-ui); }
.document-reader.single .reader-bar { grid-column:1; } .reader-bar:empty { display:none; }
.reader-bar button { display:inline-flex; align-items:center; gap:6px; min-width:0; } .reader-bar [data-reader=prev], .reader-bar [data-reader=next] { flex:1 1 0; } .reader-bar [data-reader=next] { justify-content:flex-end; }
.reader-bar button > span { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; } .reader-bar output { flex:none; color:var(--mute); font-variant-numeric:tabular-nums; }
.reader-bar button { flex:none; } :is(aside.panel,.item-page) .document-reader .reader-bar button[data-reader] { border-color:transparent !important; background:transparent !important; color:var(--soft) !important; }
:is(aside.panel,.item-page) .document-reader .reader-bar button[data-reader]:is(:hover,:focus-visible) { color:var(--text) !important; background:color-mix(in srgb, var(--text) 7%, transparent) !important; } .reader-bar button:disabled { visibility:hidden; }
.reader-contents { display:none !important; }
.doc-version { flex:1; min-height:0; display:flex; flex-direction:column; } .doc-version[hidden] { display:none; } .doc-version[aria-busy] .reader-text { opacity:.55; }
.doc-version-bar { display:flex; flex-wrap:wrap; align-items:center; gap:6px 10px; padding:8px 0; font:400 calc(13.5px * var(--font-scale, 1))/1.35 var(--font, system-ui); }
.doc-version-bar output { color:var(--mute); font-variant-numeric:tabular-nums; white-space:nowrap; } .doc-version-bar button { flex:none; } .doc-version-bar button:disabled { opacity:.4; cursor:default; }
.doc-version-change { flex:1 1 30ch; min-width:0; display:flex; flex-wrap:wrap; align-items:baseline; gap:2px 10px; } .doc-version-change .doc-change-summary { flex:0 1 auto; }
.reader-text .doc-ins { text-decoration:none; background:rgba(46,160,67,.22); border-radius:3px; }
.reader-text .doc-del { text-decoration:line-through; text-decoration-color:#f85149; background:rgba(248,81,73,.14); color:var(--mute); border-radius:3px; }
.reader-text del.doc-del { margin-right:.2em; } .reader-text .doc-del :is(strong,a,code,th) { color:inherit; }
.reader-text tr.doc-del > * { text-decoration:line-through; text-decoration-color:#f85149; } .reader-text .doc-del img { opacity:.45; }
.reader-text :is(del,ins):is(.doc-del,.doc-ins):has(> :is(p,ul,ol,dl,pre,table,blockquote,div,figure,hr,section)) { display:block; margin:0 0 1em; padding:4px 10px; } .reader-text :is(.doc-del,.doc-ins) > :is(p,ul,ol,pre,table,blockquote,figure):last-child { margin-bottom:0; }
.reader-text del.doc-line, .reader-text .doc-line { display:block; margin:0; }
@media(max-width:760px) {
  aside.panel.wide:not([hidden]):has(.document-reader:not([hidden])) { top:0; width:100vw; height:100dvh; max-height:100dvh; border-radius:0; border-width:0; }
${NARROW}}
`;
