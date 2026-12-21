// @ts-nocheck
/** Owner 11 Dec: book mode for a document, rendered with the md-aio package: its pages side by side as columns. */
import { readFileSync } from 'node:fs';
import { renderMarkdown } from 'md-aio/render';
const articleCss = readFileSync(new URL(import.meta.resolve('md-aio/render/article.css')), 'utf8');
const esc = (s) => String(s).split('&').join('&amp;').split('<').join('&lt;');
const BOOK_CSS = [
  'html,body{height:100%;margin:0}body{overflow:hidden;background:#fff}@media(prefers-color-scheme:dark){body{background:#151c26}}',
  '.md-aio-article.book{height:100vh;box-sizing:border-box;width:100%;max-width:none;margin:0;background:none;padding:28px 36px 52px;columns:2;column-gap:56px;column-fill:auto;column-rule:1px solid rgba(128,128,128,.25);overflow:visible;line-height:var(--book-line,1.7);transition:transform .25s ease}',
  '.book img{max-height:70vh;max-width:100%}.book :is(h1,h2,h3){break-after:avoid}.book :is(pre,table,figure,blockquote){break-inside:avoid}.book pre{white-space:pre-wrap;overflow-wrap:anywhere}.book-part + .book-part{break-before:column}',
  '.pager{position:fixed;bottom:10px;left:0;right:0;display:flex;justify-content:center;align-items:center;gap:14px;font:12px system-ui,sans-serif}.pager span{opacity:.65;min-width:9em;text-align:center}',
  '.pager button{width:30px;height:26px;border:1px solid rgba(128,128,128,.4);border-radius:4px;background:none;color:inherit;font:16px system-ui,sans-serif;cursor:pointer}.pager button:disabled{opacity:.3;cursor:default}',
  '@media(max-width:900px){.md-aio-article.book{columns:1;padding:16px 20px 52px}}',
].join('');
const SHARED_CSS = '.book-embed{border:1px solid rgba(128,128,128,.35);border-radius:6px;padding:2px 14px 6px;margin:14px 0}.book-embed>header{font:600 12px system-ui,sans-serif;opacity:.7;margin:8px 0;overflow-wrap:anywhere}.md-aio-article :is(p,li,td,th,a,code){overflow-wrap:anywhere}.md-aio-article pre{white-space:pre-wrap;overflow-wrap:anywhere}.md-aio-article table{display:block;max-width:100%;overflow-x:auto}.md-aio-article img{max-width:100%;height:auto}.book-page iframe{display:block;width:100%;aspect-ratio:16/9;border:0;margin:6px 0;background:#000;break-inside:avoid}.book-page>a{font:12px system-ui,sans-serif}';
const PRINT_CSS = 'html,body{margin:0;background:#fff;color:#111}.md-aio-article{max-width:none;margin:0;padding:0}img{max-width:100%}:is(h1,h2,h3){break-after:avoid}:is(pre,figure,img,tr){break-inside:avoid}.book-part + .book-part{break-before:page}';
/** Owner 11 Dec: two pages side by side and no scrolling; the arrows, the keys or the wheel turn both pages at once. */
function reader() {
  var b = document.getElementById('book'), label = document.getElementById('pages'), prev = document.getElementById('prev'), next = document.getElementById('next'), spread = 0, turned = 0;
  try { var l = Number(localStorage.getItem('arpeh-doc-line-height')); if (l >= 1.2 && l <= 2.4) b.style.setProperty('--book-line', String(l)); } catch (e) {}
  var pad = function () { var s = getComputedStyle(b); return parseFloat(s.paddingLeft) + parseFloat(s.paddingRight); };
  var per = function () { return innerWidth <= 900 ? 1 : 2; };
  var step = function () { return b.clientWidth - pad() + 56; };
  var count = function () { return Math.max(1, Math.ceil((b.scrollWidth - pad() + 56) / step() - 0.05)); };
  var show = function () {
    var n = count(), first;
    spread = Math.max(0, Math.min(spread, n - 1));
    b.style.transform = 'translateX(' + -spread * step() + 'px)';
    first = spread * per() + 1;
    label.textContent = per() === 2 ? 'Pages ' + first + '–' + (first + 1) + ' of ' + n * 2 : 'Page ' + first + ' of ' + n;
    prev.disabled = spread === 0; next.disabled = spread >= n - 1;
  };
  var go = function (d) { spread += d; show(); };
  prev.onclick = function () { go(-1); }; next.onclick = function () { go(1); };
  addEventListener('wheel', function (e) {
    e.preventDefault();
    var d = Math.abs(e.deltaY) > Math.abs(e.deltaX) ? e.deltaY : e.deltaX, now = Date.now();
    if (Math.abs(d) < 12 || now - turned < 400) return;
    turned = now; go(d > 0 ? 1 : -1);
  }, { passive: false });
  addEventListener('keydown', function (e) { if (['ArrowRight', 'PageDown', ' '].includes(e.key)) { e.preventDefault(); go(1); } else if (['ArrowLeft', 'PageUp'].includes(e.key)) { e.preventDefault(); go(-1); } });
  addEventListener('resize', show); addEventListener('load', show); show();
}
/** `input`: Markdown text, or the parts of a document ({ ref, text, title }); `ray` resolves their relative images;
 * `picture(ref, src)` returns a document's own picture as a data: address, or null. */
const unesc = (s) => s.split('&quot;').join('"').split('&lt;').join('<').split('&gt;').join('>').split('&amp;').join('&');
const attr = (s) => esc(s).split('"').join('&quot;');
const IMAGE = /\.(png|jpe?g|gif|webp|avif|svg)$/i;
/** A document's own pictures travel inside the page, so the Book tab and the PDF show them wherever the document lives
 * (owner 15 Dec: a repository handbook's pictures were missing from its PDF; a teammate's PDF loads nothing over the network).
 * `ref` is the document that names them: an embedded document's pictures resolve relative to it (owner 22 Dec). */
function pictured(html, ref, picture, asset) {
  if (!picture) return html;
  return html.replace(/(<img\b[^>]*?\ssrc=")([^"]*)"/g, (all, head, src) => {
    const u = unesc(src);
    if (/^(?:[a-z][a-z\d+.-]*:|\/|#|\?)/i.test(u)) return all;
    const data = picture(ref, u);
    return data ? head + data + '"' : asset ? head + attr(asset(u)) + '"' : all;
  });
}
/** Owner 21 Dec: a transclusion line (![[file]] or ![[file#part]]) shows the part it names in a framed block titled with
 * its source, in Book and in the PDF, instead of the raw line. Owner 22 Dec: ![[x.jpg]] shows the picture; ![[page.html]]
 * shows the page itself in a sandboxed frame (the PDF prints it as it shows) with a link that opens it; #name shows code. */
function expandEmbeds(html, from, embed, picture, depth) {
  return html.replace(/<p\b[^>]*>!\[\[([^\]<]+)\]\]<\/p>/g, (all, raw) => {
    const target = unesc(raw), [file, size] = target.split('|'), bare = file.split('#')[0];
    if (IMAGE.test(bare)) {
      const data = picture && picture(from, bare);
      return data ? '<p><img src="' + data + '" alt=""' + (/^\d+$/.test(size || '') ? ' width=' + size : '') + '></p>' : all;
    }
    let e = null;
    try { e = embed(from, target); } catch (_) {}
    if (!e || e.error || typeof e.text !== 'string') return all;
    const title = esc(e.title || target) + (e.label ? ' · ' + esc(e.label) : '');
    if (e.kind === 'page') return '<section class="book-embed book-page"><header>' + title + '</header><iframe sandbox="allow-scripts" src="' + attr(e.page) + '" title="' + attr(e.title || target) + '"></iframe><a href="' + attr(e.page) + '">' + esc(String(e.source).replace(/^\w+:/, '')) + '</a></section>';
    const source = e.source || from;
    const md = e.kind === 'md' ? pictured(renderMarkdown(e.text).html, source, picture, null) : '';
    const inner = e.kind === 'md' ? (depth < 2 ? expandEmbeds(md, source, embed, picture, depth + 1) : md) : '<pre><code>' + esc(e.text) + '</code></pre>';
    return '<section class="book-embed"><header>' + title + '</header>' + inner + '</section>';
  });
}
export function bookHtml(input, ray = '', print = false, picture: ((ref: string, src: string) => string | null) | null = null, embed: ((from: string, target: string) => any) | null = null) {
  const parts = typeof input === 'string' ? [{ ref: '', text: input }] : input;
  const body = parts.map((part) => {
    const rel = String(part.ref || '').startsWith('rays:') ? String(part.ref).slice(5) : '';
    const dir = rel.split('/').slice(0, -1);
    const asset = (src) => { const out = [...dir]; for (const s of src.split('/')) { if (s === '..') out.pop(); else if (s && s !== '.') out.push(s); } return '/api/board/project/' + encodeURIComponent(ray) + '/doc-asset?path=' + encodeURIComponent(out.join('/')); };
    const local = (u) => !!rel && !u.startsWith('/') && !u.startsWith('#') && !u.includes(':');
    let html = renderMarkdown(String(part.text || ''), { rewriteLink: (u, c) => c.kind === 'image' && local(u) && !picture ? asset(u) : u }).html;
    html = pictured(html, part.ref, picture, rel ? asset : null);
    if (embed) html = expandEmbeds(html, part.ref, embed, picture, 0);
    return '<section class=book-part>' + html + '</section>';
  }).join('');
  return '<!doctype html><html lang=en><head><meta charset=utf-8><meta name=viewport content="width=device-width, initial-scale=1"><base target=_blank><title>' + esc(parts[0]?.title || 'Book') + '</title><style>' + articleCss + SHARED_CSS + (print ? PRINT_CSS : BOOK_CSS) + '</style></head><body><article class="md-aio-article' + (print ? '' : ' book') + '" id=book>' + body + '</article>' + (print ? '' : '<div class=pager><button type=button id=prev aria-label="Previous pages">‹</button><span id=pages></span><button type=button id=next aria-label="Next pages">›</button></div><script>(' + reader.toString() + ')();</script>') + '</body></html>';
}
