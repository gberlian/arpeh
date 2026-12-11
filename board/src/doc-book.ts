// @ts-nocheck
/** Owner 11 Dec: book mode for a document, rendered with the md-aio package: its pages side by side as columns. */
import { readFileSync } from 'node:fs';
import { renderMarkdown } from 'md-aio/render';
const articleCss = readFileSync(new URL(import.meta.resolve('md-aio/render/article.css')), 'utf8');
const esc = (s) => String(s).split('&').join('&amp;').split('<').join('&lt;');
const BOOK_CSS = [
  'html,body{height:100%;margin:0}body{overflow:hidden}',
  '.md-aio-article.book{height:100vh;box-sizing:border-box;max-width:none;margin:0;padding:28px 36px 44px;column-width:34rem;column-gap:56px;column-fill:auto;column-rule:1px solid rgba(128,128,128,.25);overflow-x:auto;overflow-y:hidden;line-height:var(--book-line,1.7)}',
  '.book img{max-height:70vh}.book :is(h1,h2,h3){break-after:avoid}.book :is(pre,table,figure,blockquote){break-inside:avoid}.book-part + .book-part{break-before:column}',
  '.pager{position:fixed;bottom:8px;right:14px;font:12px system-ui,sans-serif;opacity:.6}',
  '@media(max-width:700px){body{overflow:auto}.md-aio-article.book{height:auto;columns:1;column-width:auto;overflow:visible;padding:16px}}',
].join('');
const PRINT_CSS = 'html,body{margin:0;background:#fff;color:#111}.md-aio-article{max-width:none;margin:0;padding:0}img{max-width:100%}:is(h1,h2,h3){break-after:avoid}:is(pre,figure,img,tr){break-inside:avoid}.book-part + .book-part{break-before:page}';
function reader() {
  var b = document.getElementById('book'), p = document.getElementById('pager');
  try { var l = Number(localStorage.getItem('arpeh-doc-line-height')); if (l >= 1.2 && l <= 2.4) b.style.setProperty('--book-line', String(l)); } catch (e) {}
  var go = function (d) { b.scrollBy({ left: d * Math.max(200, b.clientWidth * 0.9), behavior: 'smooth' }); };
  addEventListener('wheel', function (e) { if (Math.abs(e.deltaY) > Math.abs(e.deltaX) && b.scrollWidth > b.clientWidth + 4) { e.preventDefault(); b.scrollLeft += e.deltaY; } }, { passive: false });
  addEventListener('keydown', function (e) { if (['ArrowRight', 'PageDown', ' '].includes(e.key)) { e.preventDefault(); go(1); } else if (['ArrowLeft', 'PageUp'].includes(e.key)) { e.preventDefault(); go(-1); } });
  var show = function () { var n = Math.max(1, Math.ceil(b.scrollWidth / b.clientWidth)); p.textContent = n > 1 ? 'Page ' + (Math.round(b.scrollLeft / b.clientWidth) + 1) + ' of ' + n + ' · scroll or use the arrow keys' : ''; };
  b.addEventListener('scroll', show); addEventListener('resize', show); show();
}
/** `input`: Markdown text, or the parts of a document ({ ref, text, title }); `ray` resolves their relative images. */
export function bookHtml(input, ray = '', print = false) {
  const parts = typeof input === 'string' ? [{ ref: '', text: input }] : input;
  const body = parts.map((part) => {
    const rel = String(part.ref || '').startsWith('rays:') ? String(part.ref).slice(5) : '';
    const dir = rel.split('/').slice(0, -1);
    const asset = (src) => { const out = [...dir]; for (const s of src.split('/')) { if (s === '..') out.pop(); else if (s && s !== '.') out.push(s); } return '/api/board/project/' + encodeURIComponent(ray) + '/doc-asset?path=' + encodeURIComponent(out.join('/')); };
    const local = (u) => !!rel && !u.startsWith('/') && !u.startsWith('#') && !u.includes(':');
    return '<section class=book-part>' + renderMarkdown(String(part.text || ''), { rewriteLink: (u, c) => c.kind === 'image' && local(u) ? asset(u) : u }).html + '</section>';
  }).join('');
  return '<!doctype html><html lang=en><head><meta charset=utf-8><meta name=viewport content="width=device-width, initial-scale=1"><base target=_blank><title>' + esc(parts[0]?.title || 'Book') + '</title><style>' + articleCss + (print ? PRINT_CSS : BOOK_CSS) + '</style></head><body><article class="md-aio-article' + (print ? '' : ' book') + '" id=book>' + body + '</article>' + (print ? '' : '<div class=pager id=pager></div><script>(' + reader.toString() + ')();</script>') + '</body></html>';
}
