/** @jsxImportSource tradjs/client */
import { render } from "tradjs/client";

// Store the actual delimiters, including hard breaks, on their lines. Soft wrapping adds no characters.
export function quoteLines(text: string, measure: (value: string) => number) {
  const lines: string[] = [];
  let line = "";
  const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });
  for (const word of text.match(/\r\n|[\n\r]|[^\S\r\n]+|\S+/gu) ?? []) {
    if (/[\r\n]/.test(word)) {
      lines.push(line + word);
      line = "";
      continue;
    }
    if (line && measure(line + word) > 910) {
      lines.push(line);
      line = "";
    }
    if (measure(word) <= 910) line += word;
    else
      for (const { segment } of graphemes.segment(word)) {
        if (line && measure(line + segment) > 910) {
          lines.push(line);
          line = "";
        }
        line += segment;
      }
  }
  if (line) lines.push(line);
  return lines;
}
export function quotePreview(source: string, text: string) {
  if (!text) return;
  const dialog = document.createElement("dialog");
  dialog.id = "quote-preview";
  dialog.setAttribute("aria-label", "Quote image");
  render(null, dialog);
  render(
    <>
      <header>
        <strong>Quote image</strong>
        <button id="quote-close" onClick={() => dialog.close()}>
          Close
        </button>
      </header>
      <canvas width="1080" height="1180" />
      <footer>
        <button id="quote-prev">‹</button>
        <output />
        <button id="quote-next">›</button>
        <button id="quote-copy">Copy PNG</button>
        <a id="quote-download">Download PNG</a>
      </footer>
      <small role="status" />
    </>,
    dialog,
  );
  const canvas = dialog.querySelector("canvas")!,
    ctx = canvas.getContext("2d")!,
    font = '46px "Source Serif 4", Georgia, serif';
  ctx.font = font;
  const lines = quoteLines(text, (v) => ctx.measureText(v).width),
    count = Math.ceil(lines.length / 14);
  const prev = dialog.querySelector<HTMLButtonElement>("#quote-prev")!,
    next = dialog.querySelector<HTMLButtonElement>("#quote-next")!,
    download = dialog.querySelector<HTMLAnchorElement>("a")!,
    status = dialog.querySelector("small")!;
  let index = 0;
  function paint() {
    const page = lines.slice(index * 14, index * 14 + 14),
      position = `${index + 1} / ${count}`;
    ctx.fillStyle = "#f7f2e6";
    ctx.fillRect(0, 0, 1080, 1180);
    ctx.fillStyle = "#a24627";
    ctx.font = "148px Georgia";
    ctx.fillText("“", 74, 156);
    ctx.font = font;
    ctx.fillStyle = "#192e33";
    page.forEach((line, i) =>
      ctx.fillText(
        line.replace(/[\r\n]+$/, ""),
        82,
        204 + i * 61 + (14 - page.length) * 25,
        915,
      ),
    );
    ctx.fillStyle = "#a24627";
    ctx.fillRect(82, 1060, 916, 3);
    ctx.font = "bold 30px system-ui";
    ctx.fillText(source, 82, 1123, 730);
    ctx.font = "26px system-ui";
    ctx.fillText(position, 865, 1123, 140);
    canvas.textContent = page.join("");
    canvas.setAttribute("aria-label", canvas.textContent);
    prev.disabled = index === 0;
    next.disabled = index === count - 1;
    status.textContent = "";
    dialog.querySelector("output")!.textContent = position;
    download.download = `quote-${index + 1}-of-${count}.png`;
    download.href = canvas.toDataURL("image/png");
  }
  prev.onclick = () => {
    index--;
    paint();
  };
  next.onclick = () => {
    index++;
    paint();
  };
  dialog.querySelector<HTMLButtonElement>("#quote-copy")!.onclick =
    async () => {
      try {
        await navigator.clipboard.write([
          new ClipboardItem({
            "image/png": new Promise<Blob>((resolve, reject) =>
              canvas.toBlob((b) => (b ? resolve(b) : reject())),
            ),
          }),
        ]);
        status.textContent = "Copied";
      } catch {
        status.textContent = "Copy unavailable. Use Download PNG.";
      }
    };
  dialog.onkeydown = (e) => e.stopPropagation();
  dialog.onclose = () => dialog.remove();
  document.body.append(dialog);
  paint();
  dialog.showModal();
}
export function quoteActions(text: HTMLElement, title: string) {
  const headings = "h1,h2,h3,h4,h5,h6";
  for (const h of text.querySelectorAll<HTMLElement>(headings)) {
    const label = h.textContent?.trim() || title;
    const action = document.createElement("button");
    action.type = "button";
    action.dataset.quoteSection = "";
    action.setAttribute("aria-label", "Quote " + label);
    action.title = "Make an image of this section";
    action.onclick = () => {
      const scope = h.closest(".reader-embed-body") || text;
      const range = document.createRange();
      range.selectNodeContents(scope);
      range.setStartBefore(h);
      for (const other of scope.querySelectorAll(headings))
        if (
          h.compareDocumentPosition(other) & Node.DOCUMENT_POSITION_FOLLOWING &&
          other.tagName <= h.tagName &&
          other.closest(".reader-embed-body") ===
            h.closest(".reader-embed-body")
        ) {
          range.setEndBefore(other);
          break;
        }
      const copy = range.cloneContents();
      copy
        .querySelectorAll("[data-quote-section],summary,script,style")
        .forEach((x) => x.remove());
      for (const b of copy.querySelectorAll("h1,h2,h3,h4,h5,h6,p,li,pre,br,tr"))
        b.after("\n");
      quotePreview(title, (copy.textContent || "").replace(/^\n+|\n+$/g, ""));
    };
    h.append(action);
  }
  const button = document.createElement("button");
  button.type = "button";
  button.dataset.quoteSelection = "";
  button.textContent = "Quote as image";
  button.hidden = true;
  text.parentElement!.append(button);
  let selected = "";
  button.onmousedown = (e) => e.preventDefault();
  button.onclick = () => quotePreview(title, selected);
  document.addEventListener("selectionchange", function change() {
    if (!text.isConnected)
      return document.removeEventListener("selectionchange", change);
    const sel = getSelection();
    if (
      !sel ||
      sel.isCollapsed ||
      !text.contains(sel.anchorNode) ||
      !text.contains(sel.focusNode)
    ) {
      button.hidden = true;
      return;
    }
    selected = sel.toString();
    button.hidden = !selected.trim();
  });
}
