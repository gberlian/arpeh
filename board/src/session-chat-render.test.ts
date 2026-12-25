import { expect, test } from "bun:test";
import MarkdownIt from "markdown-it";
import { createChatMarkdown } from "./session-chat-render.ts";

const chatMd = createChatMarkdown(MarkdownIt);

test("paragraphs, lists, bold and code render as blocks with gaps", () => {
  const reply =
    "I checked the board.\n\nWhat changed:\n- **Chat** polls less\n- the turn window\n\n1. Restart\n2. Verify\n\n## Next\nRun `bun test` and see [docs](https://x.test/a).\n\n```\na < b\n```";
  const rendered = chatMd(reply);
  expect(rendered).toContain(
    "<p>I checked the board.</p>\n<p>What changed:</p>\n<ul>",
  );
  expect(rendered).toContain("<li><strong>Chat</strong> polls less</li>");
  expect(rendered).toContain("<ol>\n<li>Restart</li>");
  expect(rendered).toContain("<h2>Next</h2>");
  expect(rendered).toContain("<code>bun test</code>");
  expect(rendered).toContain(
    '<a href="https://x.test/a" target="_blank" rel="noopener noreferrer">docs</a>',
  );
  expect(rendered).toContain("<pre><code>a &lt; b\n</code></pre>");
  expect(chatMd("one\ntwo")).toContain("one<br>\ntwo");
  expect(chatMd("<script>")).toContain("&lt;script&gt;");
});

test("tables render in a scroll region and loopback board links work across devices", () => {
  const result = chatMd(
    "| Order | What to have |\n| --- | --- |\n| 1 | **Shrimp dim sum** |\n\n" +
      "[Open plan](http://127.0.0.1:5197/api/rays/health/projects/abc/preview/plan.html) " +
      "[file](/Users/example/plan.md)",
  );
  expect(result).toContain(
    '<div class="chat-table" tabindex="0" role="region" aria-label="Table"><table>',
  );
  expect(result).toContain("<th>Order</th>");
  expect(result).toContain("<td><strong>Shrimp dim sum</strong></td>");
  expect(result).toContain(
    'href="/api/rays/health/projects/abc/preview/plan.html"',
  );
  expect(result).toContain('<code title="/Users/example/plan.md">file</code>');
});

// Owner 20 Dec: "!Chat tab" in a velenia reply, a "!" and a link to a missing board page.
test("a picture in a reply is an image from its sources, or its alt text when it has none, never a '!' or a link", () => {
  const pictured = createChatMarkdown(MarkdownIt, {
    imageSources: (src) =>
      src === "shot.png" ? ["/api/a/shot.png", "/api/b/shot.png"] : [],
  });
  const out = pictured("See ![Chat tab](shot.png) and ![Path tab](gone.png)");
  expect(out).toContain(
    '<img class="md-image" src="/api/a/shot.png" data-fallback="/api/b/shot.png" alt="Chat tab" loading="lazy">',
  );
  expect(out).toContain('<span class="md-image-alt">Path tab</span>');
  expect(out).not.toContain("!");
  expect(out).not.toContain("<a ");
  expect(chatMd("![Only words](x.png)")).toBe(
    '<p><span class="md-image-alt">Only words</span></p>\n',
  );
});

test("server turns keep their port in Markdown and plain text, but not in code", () => {
  const render = createChatMarkdown(MarkdownIt, {
    ownerPage: new URL("http://localhost:5197"),
  });
  const url =
    "http://127.0.0.1:5195/board/p/velenie?project=b5123e80-b34b-40ff-9546-2d16c089131b#turn-c08be4f8-7fe5-4400-8aaf-14b695d1dfd8";
  expect(
    render(
      `[Implementation is underway in VelenieBot](${url}) ${url}. \`${url}\``,
    ).split(`href="${url}"`),
  ).toHaveLength(3);
  expect(render(url.replace("5195", "5197"))).toContain(
    'href="/board/p/velenie?',
  );
});
