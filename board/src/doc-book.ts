// @ts-nocheck
/** A document as HTML, rendered with the md-aio package: what the Read tab divides into pages, and the page its PDF is printed from. */
import { readFileSync } from "node:fs";
import { renderMarkdown } from "md-aio/render";
import { codeLanguageOf, highlightCodeHtml } from "./code-highlight.ts";
import { markChanges } from "./doc-changes.ts";
const articleCss = readFileSync(
  new URL(import.meta.resolve("md-aio/render/article.css")),
  "utf8",
);
const esc = (s) => String(s).split("&").join("&amp;").split("<").join("&lt;");
const SHARED_CSS =
  ".book-embed{border:1px solid rgba(128,128,128,.35);border-radius:6px;padding:2px 14px 6px;margin:14px 0}.book-embed>header{font:600 12px system-ui,sans-serif;opacity:.7;margin:8px 0;overflow-wrap:anywhere}.md-aio-article :is(p,li,td,th,a,code){overflow-wrap:anywhere}.md-aio-article pre{white-space:pre-wrap;overflow-wrap:anywhere}.md-aio-article table{display:block;max-width:100%;overflow-x:auto}.md-aio-article img{max-width:100%;height:auto}.book-page iframe{display:block;width:100%;aspect-ratio:16/9;border:0;margin:6px 0;background:#000;break-inside:avoid}.book-page>a{font:12px system-ui,sans-serif}";
const PRINT_CSS =
  "html,body{margin:0;background:#fff;color:#111}.md-aio-article{max-width:none;margin:0;padding:0}img{max-width:100%}:is(h1,h2,h3){break-after:avoid}:is(pre,figure,img,tr){break-inside:avoid}.book-part + .book-part{break-before:page}";
const unesc = (s) =>
  s
    .split("&quot;")
    .join('"')
    .split("&lt;")
    .join("<")
    .split("&gt;")
    .join(">")
    .split("&amp;")
    .join("&");
const attr = (s) => esc(s).split('"').join("&quot;");
const IMAGE = /\.(png|jpe?g|gif|webp|avif|svg)$/i;
/** A document's own pictures travel inside the page, so the Read tab and the PDF show them wherever the document lives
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
const isEmbedLine = (line) =>
  line.startsWith("![[") &&
  line.indexOf("]]") === line.length - 2 &&
  !line.includes("<");
/** Transclusion lines written one under another are one Markdown paragraph: each becomes a paragraph of its own. */
function separateEmbedLines(html) {
  return html.replace(/<p\b([^>]*)>([^]*?)<\/p>/g, (all, attrs, body) => {
    const lines = body.split("\n");
    if (lines.length < 2 || !lines.some(isEmbedLine)) return all;
    const groups = [];
    lines.forEach((line, i) => {
      if (i && !isEmbedLine(line) && !isEmbedLine(lines[i - 1]))
        groups[groups.length - 1] += "\n" + line;
      else groups.push(line);
    });
    return groups.map((group) => "<p" + attrs + ">" + group + "</p>").join("");
  });
}
/** Owner 21 Dec: a transclusion line (![[file]] or ![[file#part]]) shows the part it names in a frame titled with its
 * source instead of the raw line. Owner 22 Dec: ![[x.jpg]] shows the picture; ![[page.html]] shows the page itself in a
 * sandboxed frame; #name shows code. In the Read tab a frame folds: a whole document, long code and anything nested
 * start folded, a short part starts open. The PDF prints everything open. */
/** above: the documents already open around this one. Two that point at each other (a report and the one it replaces)
 * show each other once, then only a link. */
function expandEmbeds(html, from, page, depth, above = [from]) {
  const { ray, embed, picture, read } = page;
  return separateEmbedLines(html).replace(
    /<p\b[^>]*>!\[\[([^\]<]+)\]\]<\/p>/g,
    (all, raw) => {
      const target = unesc(raw),
        [file, size] = target.split("|"),
        bare = file.split("#")[0];
      const broken = (why) =>
        read
          ? "<p class=reader-broken>" +
            esc("![[" + target + "]]: " + why) +
            "</p>"
          : all;
      if (IMAGE.test(bare)) {
        const data = picture && picture(from, bare);
        return data
          ? '<p><img src="' +
              data +
              '" alt=""' +
              (Number(size) > 0 ? " width=" + Number(size) : "") +
              "></p>"
          : broken("picture not found");
      }
      let e = null;
      try {
        e = embed(from, target);
      } catch (error) {
        e = { error: error.message };
      }
      if (!e || e.error || typeof e.text !== "string")
        return broken(e?.error || "not found");
      const source = e.source || from,
        whole = !file.includes("#"),
        title = esc(e.title || target) + (e.label ? " · " + esc(e.label) : "");
      if (whole && e.kind === "md" && above.includes(source))
        return read
          ? '<p><a href="/board/p/' +
              encodeURIComponent(ray) +
              "?doc=" +
              encodeURIComponent(source) +
              '" data-source="' +
              attr(source) +
              '" data-start="">' +
              title +
              "</a></p>"
          : "<p>" + title + "</p>";
      let inner,
        open = !depth;
      if (e.kind === "page")
        inner =
          '<iframe loading=lazy sandbox="allow-scripts" src="' +
          attr(e.page) +
          '" title="' +
          attr(e.title || target) +
          '"></iframe>';
      else if (e.kind === "md") {
        inner = pictured(renderMarkdown(e.text).html, source, picture, null);
        if (depth < 2)
          inner = expandEmbeds(inner, source, page, depth + 1, [
            ...above,
            source,
          ]);
        open &&= !whole && e.text.length <= 2000;
      } else {
        const language = read && codeLanguageOf(source);
        inner =
          "<pre><code>" +
          (language ? highlightCodeHtml(e.text, language) : esc(e.text)) +
          "</code></pre>";
        open &&= e.text.split("\n").length <= 12;
      }
      if (read)
        return (
          '<details class="reader-embed' +
          (whole && e.kind === "md" ? " whole" : "") +
          '"' +
          (open ? " open" : "") +
          ' data-ref="' +
          attr(source) +
          '"><summary><span>' +
          title +
          '</span><a href="/board/p/' +
          encodeURIComponent(ray) +
          "?doc=" +
          encodeURIComponent(source) +
          (e.start ? "&amp;line=" + e.start : "") +
          '" data-source="' +
          attr(source) +
          '" data-start="' +
          (e.start || "") +
          '">Open</a></summary><div class=reader-embed-body>' +
          inner +
          "</div></details>"
        );
      if (e.kind === "page")
        return (
          '<section class="book-embed book-page"><header>' +
          title +
          "</header>" +
          inner +
          '<a href="' +
          attr(e.page) +
          '">' +
          esc(String(source).slice(String(source).indexOf(":") + 1)) +
          "</a></section>"
        );
      return (
        '<section class="book-embed"><header>' +
        title +
        "</header>" +
        inner +
        "</section>"
      );
    },
  );
}
/** One document ({ ref, text }) as HTML; `picture(ref, src)` returns its own picture as a data: address, or null. */
function partHtml(part, page) {
  const rel = String(part.ref || "").startsWith("rays:")
      ? String(part.ref).slice(5)
      : "",
    dir = rel.split("/").slice(0, -1);
  const asset = (src) => {
    const out = [...dir];
    for (const s of src.split("/")) {
      if (s === "..") out.pop();
      else if (s && s !== ".") out.push(s);
    }
    return (
      "/api/board/project/" +
      encodeURIComponent(page.ray) +
      "/doc-asset?path=" +
      encodeURIComponent(out.join("/"))
    );
  };
  return expandEmbeds(
    pictured(
      renderMarkdown(String(part.text || "")).html,
      part.ref,
      page.picture,
      rel ? asset : null,
    ),
    part.ref,
    page,
    0,
  );
}
type Picture = (ref: string, src: string) => string | null;
type Embed = (from: string, target: string) => any;
/** What the Read tab divides into pages: one section per document. */
export function readingHtml(
  parts: { ref: string; text: string }[],
  ray: string,
  picture: Picture,
  embed: Embed,
) {
  return parts
    .map(
      (part) =>
        '<section data-ref="' +
        attr(part.ref) +
        '">' +
        partHtml(part, { ray, picture, embed, read: true }) +
        "</section>",
    )
    .join("");
}
/** Owner 29 Dec: the document at one of its versions, with what that version removed crossed out and what it added marked.
 * A transclusion stays the line it is: the file it names has moved on since. */
export function versionHtml(
  ref: string,
  version: { before: string; after: string },
  picture: Picture,
) {
  const html = (text: string) =>
    /\.(md|markdown)$/i.test(ref)
      ? separateEmbedLines(
          pictured(renderMarkdown(text).html, ref, picture, null),
        )
      : text && "<pre><code>" + esc(text) + "</code></pre>";
  return (
    '<section data-ref="' +
    attr(ref) +
    '">' +
    markChanges(html(version.before), html(version.after)) +
    "</section>"
  );
}
/** The page the PDF is printed from. */
export function printHtml(
  parts: { ref: string; text: string; title?: string }[],
  ray: string,
  picture: Picture,
  embed: Embed,
) {
  return (
    "<!doctype html><html lang=en><head><meta charset=utf-8><title>" +
    esc(parts[0]?.title || "Document") +
    "</title><style>" +
    articleCss +
    SHARED_CSS +
    PRINT_CSS +
    '</style></head><body><article class="md-aio-article">' +
    parts
      .map(
        (part) =>
          "<section class=book-part>" +
          partHtml(part, { ray, picture, embed, read: false }) +
          "</section>",
      )
      .join("") +
    "</article></body></html>"
  );
}
