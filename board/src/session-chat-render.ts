import { replyLine } from "./reply-embed-ref.ts";
const loopback = new Set(["localhost", "127.0.0.1", "[::1]"]);
export function boardTurn(url: URL) {
  return (
    /^\/board\/[pw]\/[^/]+\/?$/.test(url.pathname) &&
    /^#turn-[a-f0-9-]{36}$/i.test(url.hash)
  );
}
export function sameBoard(a: URL, b: URL) {
  return (
    a.origin === b.origin ||
    (loopback.has(a.hostname) &&
      loopback.has(b.hostname) &&
      a.port === b.port &&
      a.protocol === b.protocol)
  );
}
export function boardDecision(url: URL, page: URL) {
  if (!sameBoard(url, page)) return null;
  const path = /^\/board\/[pw]\/([^/]+)\/?$/.exec(url.pathname);
  const id = url.searchParams.get("decision");
  if (!path || !id || !/^[a-z0-9][a-z0-9_-]{0,79}$/i.test(id)) return null;
  try {
    const ray = decodeURIComponent(path[1]!);
    return /^[a-z0-9][a-z0-9._-]{0,99}$/i.test(ray) ? { ray, id } : null;
  } catch {
    return null;
  }
}
/** The chat uses the same Markdown parser as the document viewer. */
/** imageSources: the addresses a picture's file may be served from, tried in order by the page (data-fallback). */
export function createChatMarkdown(
  MarkdownIt: typeof import("markdown-it").default,
  options: {
    ownerPage?: URL;
    imageSources?: (src: string, env: any) => string[];
  } = {},
) {
  const md = new MarkdownIt({ html: false, breaks: true, linkify: true });
  const isBoardPath = (path: string) =>
    /^\/(?:board(?:\/|$)|api\/(?:board|rays)(?:\/|$))/.test(path);
  md.linkify.set({ fuzzyLink: false, fuzzyEmail: false });
  md.core.ruler.after("linkify", "chat_links", (state) => {
    for (const token of state.tokens) {
      const children = token.children || [];
      for (let i = 0; i < children.length; i++) {
        const link = children[i];
        if (link.type !== "link_open") continue;
        const href = String(link.attrGet("href") || "");
        if (
          href.startsWith("/") &&
          !href.startsWith("//") &&
          !isBoardPath(href.split(/[?#]/, 1)[0])
        ) {
          link.tag = "code";
          link.attrs = [["title", href]];
          const close = children
            .slice(i + 1)
            .find((child) => child.type === "link_close");
          if (close) close.tag = "code";
          continue;
        }
        if (/^https?:\/\//i.test(href)) {
          try {
            const url = new URL(href);
            if (
              loopback.has(url.hostname) &&
              isBoardPath(url.pathname) &&
              !(
                options.ownerPage &&
                (boardTurn(url) ||
                  (url.pathname.startsWith("/board/") &&
                    loopback.has(options.ownerPage.hostname))) &&
                !sameBoard(url, options.ownerPage)
              )
            )
              link.attrSet("href", url.pathname + url.search + url.hash);
          } catch {
            /* Markdown-it handles invalid links. */
          }
        }
        link.attrSet("target", "_blank");
        link.attrSet("rel", "noopener noreferrer");
      }
    }
  });
  // A reply of another chat on a line of its own; the page fills the frame (client/reply-frames.ts).
  md.block.ruler.before(
    "paragraph",
    "reply_embed",
    (state, line, end, silent) => {
      if (state.sCount[line]! - state.blkIndent > 3) return false;
      const raw = state.src.slice(
        state.bMarks[line]! + state.tShift[line]!,
        state.eMarks[line],
      );
      if (!replyLine(raw)) return false;
      if (silent) return true;
      const token = state.push("reply_embed", "", 0);
      token.content = raw.trim().slice(3, -2);
      state.line = line + 1;
      return true;
    },
    { alt: ["paragraph"] },
  );
  md.renderer.rules.reply_embed = (tokens, index) =>
    '<div data-reply-embed="' +
    md.utils.escapeHtml(tokens[index]!.content) +
    '"></div>';
  md.renderer.rules.table_open = () =>
    '<div class="chat-table" tabindex="0" role="region" aria-label="Table"><table>';
  md.renderer.rules.table_close = () => "</table></div>\n";
  // Owner 20 Dec ("!Chat tab" in a reply): a picture shows from the first of its sources that loads, or as its alt text;
  // never a stray "!" or a link to a missing page.
  md.renderer.rules.image = (tokens, index, opts, env, self) => {
    const token = tokens[index]!,
      esc = md.utils.escapeHtml;
    const alt = self.renderInlineAsText(token.children || [], opts, env);
    const sources =
      options.imageSources?.(String(token.attrGet("src") || ""), env) ?? [];
    if (!sources.length)
      return '<span class="md-image-alt">' + esc(alt) + "</span>";
    return (
      '<img class="md-image" src="' +
      esc(sources[0]!) +
      '" data-fallback="' +
      esc(sources.slice(1).join(" ")) +
      '" alt="' +
      esc(alt) +
      '" loading="lazy">'
    );
  };
  return (text: unknown, env: Record<string, unknown> = {}) =>
    md.render(String(text ?? ""), env);
}
