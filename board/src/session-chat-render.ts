/** The chat uses the same Markdown parser as the document viewer. */
export function createChatMarkdown(MarkdownIt) {
  const md = new MarkdownIt({ html:false, breaks:true }).disable("image");
  const isBoardPath = path => /^\/(?:board(?:\/|$)|api\/(?:board|rays)(?:\/|$))/.test(path);
  const loopback = new Set(["localhost", "127.0.0.1", "[::1]"]);
  md.core.ruler.after("inline", "chat_links", state => {
    for (const token of state.tokens) {
      const children = token.children || [];
      for (let i = 0; i < children.length; i++) {
        const link = children[i];
        if (link.type !== "link_open") continue;
        const href = link.attrGet("href") || "";
        if (href.startsWith("/") && !href.startsWith("//") && !isBoardPath(href.split(/[?#]/, 1)[0])) {
          link.tag = "code";
          link.attrs = [["title", href]];
          const close = children.slice(i + 1).find(child => child.type === "link_close");
          if (close) close.tag = "code";
          continue;
        }
        if (/^https?:\/\//i.test(href)) {
          try {
            const url = new URL(href);
            if (loopback.has(url.hostname) && isBoardPath(url.pathname))
              link.attrSet("href", url.pathname + url.search + url.hash);
          } catch { /* Markdown-it handles invalid links. */ }
        }
        link.attrSet("target", "_blank");
        link.attrSet("rel", "noopener noreferrer");
      }
    }
  });
  md.renderer.rules.table_open = () => '<div class="chat-table" tabindex="0" role="region" aria-label="Table"><table>';
  md.renderer.rules.table_close = () => "</table></div>\n";
  return text => md.render(String(text ?? ""));
}

export const CHAT_MARKDOWN_JS = `
${createChatMarkdown.toString()}
const markdownItModule = await import("/board/vendor/markdown-it.js").catch(() => null);
const chatMd = markdownItModule ? createChatMarkdown(markdownItModule.default) : text => "<p>" + esc(text) + "</p>";
`;
