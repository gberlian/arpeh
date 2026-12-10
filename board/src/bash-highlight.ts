/** A card's check is one bash command (owner 7 Dec), shown and edited with bash highlighting. The board has no code
 * highlighter of its own, so this small one marks the parts of a command with highlight.js class names: the command
 * each pipeline step runs, keywords, flags, strings, variables, numbers, comments and operators. It runs in the
 * browser too: the board's client script embeds it with Function.prototype.toString, so it must stay self-contained. */
export function bashTokens(text: string): [string, string][] {
  const keywords = new Set(["if", "then", "else", "elif", "fi", "for", "while", "until", "do", "done", "case", "esac", "in", "function", "select", "time", "!"]);
  const token = /(#[^\n]*)|('[^']*'?)|("(?:\\[\s\S]|[^"\\])*"?)|(\$\(\(?|\$\{[^}\n]*\}?|\$[A-Za-z_]\w*|\$[0-9?#@*$!-])|(&&|\|\||;;|[|;&()]|\n)|([<>]+&?\d*)|(\s+)|([^\s'"|;&()<>$]+|.)/y;
  const out: [string, string][] = []; let command = true, at = 0;
  while (at < text.length) {
    token.lastIndex = at;
    const m = token.exec(text);
    if (!m) break;
    const [all, comment, single, double, variable, operator, redirect, space, word] = m;
    at += all.length;
    if (comment !== undefined && (at - all.length === 0 || /\s/.test(text[at - all.length - 1]!))) out.push(["comment", comment]);
    else if (comment !== undefined) { out.push(['', all.slice(0, 1)]); at -= all.length - 1; }
    else if (single !== undefined || double !== undefined) { out.push(["string", all]); command = false; }
    else if (variable !== undefined) { out.push(["variable", all]); command = all === "$("; }
    else if (operator !== undefined) { out.push(["operator", all]); command = operator !== ")"; }
    else if (redirect !== undefined) out.push(["operator", all]);
    else if (space !== undefined) out.push(['', space]);
    else if (word !== undefined) {
      if (keywords.has(word)) { out.push(["keyword", word]); command = !["in", "esac", "fi", "done"].includes(word); }
      else if (command && /^[A-Za-z_][\w]*=/.test(word)) out.push(["variable", word]);
      else if (command) { out.push(["built_in", word]); command = false; }
      else if (/^-{1,2}[\w-]/.test(word)) out.push(["attr", word]);
      else if (/^\d+(\.\d+)?$/.test(word)) out.push(["number", word]);
      else out.push(['', word]);
    }
  }
  return out;
}
/** The same command as HTML, for pages drawn on the server. */
export function highlightBashHtml(text: string): string {
  const escape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return bashTokens(text).map(([kind, part]) => kind ? '<span class=' + JSON.stringify('hljs-' + kind) + '>' + escape(part) + '</span>' : escape(part)).join('');
}
