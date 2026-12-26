/** One line of Markdown as the reader sees it, without its marks. */
export function plainText(line: string) {
  return (
    line
      .replace(/<[^>]*>/g, "")
      .replace(/!\[\[[^\]]*\]\]/g, "")
      .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
      .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
      // A reply that was cut short can end inside a link.
      .replace(/\[([^\]]*)\]\([^)]*$/, "$1")
      .replace(/^\s*(?:>+|[-*+]|\d+[.)])\s+/, "")
      .replace(/\*{1,3}([^*]+)\*{1,3}/g, "$1")
      .replace(/(^|\W)_{1,3}([^_]+)_{1,3}(?=\W|$)/g, "$1$2")
      .replaceAll("`", "")
      .trim()
  );
}
/** What a document says first, for a list of documents: its opening prose. Front matter, tables, code, embeds and lists
 * of links tell a reader nothing there. A document without prose shows its section titles. */
export function documentSummary(text: string, most = 240) {
  const prose: string[] = [],
    sections: string[] = [];
  let code = false;
  const lines = text
    .replace(/^\uFEFF?---\r?\n[^]*?\r?\n---\r?\n/, "")
    .split(/\r?\n/);
  for (const line of lines) {
    if (/^\s*(?:```|~~~)/.test(line)) code = !code;
    else if (code || /^\s*(?:[|]|[-=:| ]+$)/.test(line)) continue;
    else if (/^#{2,6}\s/.test(line))
      sections.push(plainText(line.replace(/^#+/, "")));
    else if (
      !/^#\s/.test(line) &&
      !/^\s*(?:[-*+]|\d+[.)])\s+\[[^\]]*\]\([^)]*\)\s*$/.test(line)
    ) {
      const said = plainText(line);
      // A line that ends in a colon introduces a list or code that the preview leaves out.
      if (said && !said.endsWith(":")) prose.push(said);
    }
    if (prose.join(" ").length > most) break;
  }
  const all = prose.length ? prose.join(" ") : sections.join(" · ");
  if (all.length <= most) return all;
  // Cut between words, and say that there is more.
  const end = all.lastIndexOf(" ", most);
  return all.slice(0, end > 0 ? end : most).replace(/[ ,;:–-]+$/, "") + "…";
}
