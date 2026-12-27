/** Searches the web and published studies and reads pages, without a key.
 *  bun search.ts 'first query' 'second query'                  the web and Wikipedia
 *  bun search.ts --lang es 'query'                             the same, with the Wikipedia of that language
 *  bun search.ts --studies 'query'                             studies and preprints, with abstracts
 *  bun search.ts --reddit 'words'                              Reddit posts and comments, from a public archive
 *  bun search.ts --videos 'words'                              YouTube videos (needs yt-dlp)
 *  bun search.ts --read https://a.example/page [--from 14000]  the text of a page, PDF, Reddit thread
 *                                                              or YouTube video with its top comments */
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

type Hit = { title: string; url: string; note?: string };
const PAGE = 14_000;
const args = process.argv.slice(2);
const take = (name: string, values = 0) => {
  const i = args.indexOf(name);
  return i < 0 ? undefined : args.splice(i, 1 + values);
};
const from = Number(take("--from", 1)?.[1]) || 0;
const lang = /^[a-z-]{2,12}$/.exec(take("--lang", 1)?.[1] ?? "")?.[0] ?? "en";
const read = take("--read");
const studies = take("--studies");
const reddit = take("--reddit");
const videos = take("--videos");
if (!args.length) {
  console.error("Give a query, or --read and an address.");
  process.exit(2);
}

async function get(url: string, wait = 15_000) {
  const response = await fetch(url, {
    headers: { "user-agent": "research-client" },
    signal: AbortSignal.timeout(wait),
  });
  if ([401, 402, 403, 429, 451].includes(response.status))
    throw new Error(
      "HTTP " +
        response.status +
        ": the site refuses this reader. Look for an open copy: the author, a repository, whoever published the data.",
    );
  if (!response.ok) throw new Error("HTTP " + response.status);
  return response;
}
const json = async (url: string) => (await (await get(url)).json()) as any;
const NAMED: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: "\u0022",
  apos: "\u0027",
  nbsp: " ",
  ndash: "–",
  mdash: "—",
  hellip: "…",
  lsquo: "‘",
  rsquo: "’",
  ldquo: "“",
  rdquo: "”",
};
const decode = (text: string) =>
  text.replace(/&(#x|#)?([0-9a-z]+);/gi, (all, number, value) =>
    number
      ? String.fromCodePoint(
          Math.min(parseInt(value, number === "#" ? 10 : 16) || 32, 0x10ffff),
        )
      : (NAMED[value] ?? all),
  );
const plain = (html: unknown) =>
  decode(String(html ?? "").replace(/<[^>]*>/g, ""))
    .replace(/\s+/g, " ")
    .trim();
const facts = (...parts: unknown[]) => parts.filter(Boolean).join(" · ");

async function web(query: string): Promise<Hit[]> {
  const html = await (
    await get(
      "https://html.duckduckgo.com/html/?q=" + encodeURIComponent(query),
    )
  ).text();
  const hits = html
    .split("result__title")
    .slice(1)
    .flatMap((part) => {
      const url = /uddg=([^&]+)/.exec(part)?.[1];
      const title = /result__a[^>]*>([^]*?)<[/]a>/.exec(part)?.[1];
      const note = /result__snippet[^>]*>([^]*?)<[/]a>/.exec(part)?.[1];
      return url && title
        ? [
            {
              title: plain(title),
              url: decodeURIComponent(url),
              note: plain(note),
            },
          ]
        : [];
    })
    .filter((hit) => !hit.url.includes("duckduckgo.com/y.js"));
  if (!hits.length)
    throw new Error(
      "nothing came back. Reword the query; if every query does this, wait a few minutes.",
    );
  return hits.slice(0, 8);
}
async function wikipedia(query: string): Promise<Hit[]> {
  const data = await json(
    "https://" +
      lang +
      ".wikipedia.org/w/api.php?action=query&list=search&format=json&srlimit=3&srsearch=" +
      encodeURIComponent(query),
  );
  return (data.query?.search ?? []).map((item: any) => ({
    title: item.title,
    url:
      "https://" +
      lang +
      ".wikipedia.org/wiki/" +
      encodeURIComponent(item.title.replaceAll(" ", "_")),
    note: plain(item.snippet),
  }));
}
async function europePmc(query: string): Promise<Hit[]> {
  const data = await json(
    "https://www.ebi.ac.uk/europepmc/webservices/rest/search?format=json&resultType=core&pageSize=5&query=" +
      encodeURIComponent(query),
  );
  return (data.resultList?.result ?? []).map((item: any) => ({
    title: plain(item.title),
    url: item.pmcid
      ? "https://europepmc.org/articles/" + item.pmcid
      : item.doi
        ? "https://doi.org/" + item.doi
        : "https://europepmc.org/article/" + item.source + "/" + item.id,
    note: facts(
      item.pubYear,
      item.journalInfo?.journal?.title,
      "cited " + (item.citedByCount ?? 0) + " times",
      plain(item.abstractText).slice(0, 1200),
    ),
  }));
}
async function crossref(query: string): Promise<Hit[]> {
  const data = await json(
    "https://api.crossref.org/works?rows=5&query=" + encodeURIComponent(query),
  );
  return (data.message?.items ?? []).map((item: any) => ({
    title: plain(item.title?.[0]),
    url: "https://doi.org/" + item.DOI,
    note: facts(
      item.issued?.["date-parts"]?.[0]?.[0],
      plain(item["container-title"]?.[0]),
      "cited " + (item["is-referenced-by-count"] ?? 0) + " times",
    ),
  }));
}
async function arxiv(query: string): Promise<Hit[]> {
  const words = query
    .split(" ")
    .filter(Boolean)
    .map((word) => "all:" + word);
  const xml = await (
    await get(
      "https://export.arxiv.org/api/query?max_results=4&sortBy=relevance&search_query=" +
        encodeURIComponent(words.join(" AND ")),
    )
  ).text();
  const field = (part: string, name: string) =>
    plain(part.split("<" + name + ">")[1]?.split("</" + name + ">")[0]);
  return xml
    .split("<entry>")
    .slice(1)
    .map((part) => ({
      title: field(part, "title"),
      url: field(part, "id"),
      note: facts(
        field(part, "published").slice(0, 10),
        "preprint",
        field(part, "summary").slice(0, 900),
      ),
    }));
}

/** A page's text in the encoding it declares (many Russian forums are windows-1251). */
async function body(response: Response) {
  const bytes = await response.arrayBuffer();
  const head = new TextDecoder("latin1").decode(bytes.slice(0, 4000));
  const name =
    /charset=["']?([\w-]+)/i.exec(
      response.headers.get("content-type") ?? "",
    )?.[1] ??
    /<meta[^>]+charset=["']?([\w-]+)/i.exec(head)?.[1] ??
    "utf-8";
  if (/^utf-?8$/i.test(name)) return new TextDecoder().decode(bytes);
  // Bun's TextDecoder lacks windows-1251 and koi8-r; iconv has them.
  const run = Bun.spawnSync(["iconv", "-c", "-f", name, "-t", "UTF-8"], {
    stdin: new Uint8Array(bytes),
  });
  return run.stdout.length
    ? run.stdout.toString()
    : new TextDecoder().decode(bytes);
}

// Reddit refuses scripts and headless browsers, so it is read from the public PullPush archive.
const ARCHIVE = "https://api.pullpush.io/reddit/search/";
// The archive is slow and sometimes drops a request: one more try.
async function archive(kind: string, query: string): Promise<any[]> {
  const ask = async () =>
    ((await (await get(ARCHIVE + kind + "/?" + query, 45_000)).json()) as any)
      .data;
  return ask().catch(async () => (await Bun.sleep(3000), ask()));
}
const day = (seconds: unknown) =>
  new Date(Number(seconds) * 1000).toISOString().slice(0, 10);
const link = (item: any) =>
  "https://www.reddit.com" +
  (item.permalink ??
    "/r/" +
      item.subreddit +
      "/comments/" +
      String(item.link_id).slice(3) +
      "/");
async function redditSearch(kind: string, query: string): Promise<Hit[]> {
  const data = await archive(kind, "size=25&q=" + encodeURIComponent(query));
  return data.map((item) => ({
    title:
      "r/" + item.subreddit + (item.title ? " · " + plain(item.title) : ""),
    url: link(item),
    note: facts(
      day(item.created_utc),
      "u/" + item.author,
      plain(item.body ?? item.selftext).slice(0, 700),
    ),
  }));
}
async function redditThread(id: string) {
  const posts = await archive("submission", "ids=" + id);
  const comments = await archive("comment", "size=100&link_id=" + id);
  return [...posts, ...comments]
    .map(
      (item) =>
        facts(day(item.created_utc), "u/" + item.author) +
        "\n" +
        decode(
          String(
            item.title ? item.title + "\n" + (item.selftext ?? "") : item.body,
          ),
        ),
    )
    .join("\n\n");
}

function ytdlp(args: string[]) {
  if (!Bun.which("yt-dlp"))
    throw new Error(
      "yt-dlp is not installed here: video comments cannot be read.",
    );
  const run = Bun.spawnSync(["yt-dlp", ...args], { timeout: 60_000 });
  if (!run.success)
    throw new Error(
      run.stderr.toString().trim().split("\n").at(-1) || "yt-dlp failed",
    );
  return run.stdout.toString();
}
async function videoSearch(query: string): Promise<Hit[]> {
  return ytdlp([
    "--flat-playlist",
    "--print",
    "%(id)s\t%(view_count)s\t%(title)s",
    "ytsearch8:" + query,
  ])
    .split("\n")
    .filter(Boolean)
    .map((line) => {
      const [id, views, title] = line.split("\t");
      return {
        title: title ?? "",
        url: "https://www.youtube.com/watch?v=" + id,
        note: views + " views",
      };
    });
}
function videoComments(url: string) {
  const info = JSON.parse(
    ytdlp([
      "--skip-download",
      "--write-comments",
      "-J",
      "--extractor-args",
      "youtube:max_comments=100,100,0,0;comment_sort=top",
      url,
    ]),
  );
  return [
    facts(
      info.title,
      info.channel,
      info.upload_date,
      info.view_count + " views",
    ),
    info.description ?? "",
    "COMMENTS (" + (info.comments?.length ?? 0) + ", top first)",
    ...(info.comments ?? []).map(
      (c: any) => facts(c.author, c._time_text) + "\n" + c.text,
    ),
  ].join("\n\n");
}

/** The part of a page that holds its text, when the page marks one. */
const mainPart = (html: string) => {
  const main =
    /<(?:main|article)[^>]*>[^]*<[/](?:main|article)>/i.exec(html)?.[0] ?? "";
  return main.length > 2000 ? main : html;
};
async function page(url: string) {
  const thread = /reddit\.com\/r\/[^/]+\/comments\/([a-z0-9]+)/i.exec(url)?.[1];
  if (thread) return redditThread(thread);
  if (
    /^https?:\/\/(www\.|m\.)?(youtube\.com\/(watch|shorts)|youtu\.be\/)/.test(
      url,
    )
  )
    return videoComments(url);
  // Wikipedia's article alone, without its menus and list of languages.
  const response = await get(
    url.replace(
      /^(https:[/][/][a-z-]+[.]wikipedia[.]org)[/]wiki[/]([^?#]+).*$/,
      "$1/w/index.php?action=render&title=$2",
    ),
  );
  if ((response.headers.get("content-type") ?? "").includes("pdf")) {
    const file = path.join(
      mkdtempSync(path.join(tmpdir(), "research-")),
      "source.pdf",
    );
    await Bun.write(file, response);
    if (!Bun.which("pdftotext"))
      throw new Error(
        "a PDF, saved as " + file + "; pdftotext is missing here.",
      );
    return Bun.spawnSync(["pdftotext", "-layout", file, "-"]).stdout.toString();
  }
  return decode(
    mainPart(await body(response))
      .replace(/<!--[^]*?-->/g, "")
      .replace(
        /<(head|script|style|svg|nav|footer|noscript)(?:\s[^>]*)?>[^]*?<[/]\1>/gi,
        "",
      )
      .replace(/\s+/g, " ")
      .replace(/<[/](?:td|th)>/gi, " | ")
      .replace(
        /<[/]?(?:br|p|div|li|tr|h[1-6]|section|article|blockquote|pre|dd|dt)(?:\s[^>]*)?[/]?>/gi,
        "\n",
      )
      .replace(/<[^>]*>/g, ""),
  )
    .split(/\s*\n\s*/)
    .filter((line) => /[\p{L}\p{N}]/u.test(line))
    .join("\n")
    .trim();
}

let found = 0;
for (const item of args) {
  if (read) {
    try {
      const text = await page(item);
      const rest = text.length - from - PAGE;
      console.log("== " + item + "\n" + text.slice(from, from + PAGE));
      if (rest > 0)
        console.log(
          "… " + rest + " more characters: add --from " + (from + PAGE),
        );
      if (text) found++;
    } catch (error) {
      console.log("== " + item + "\nNot read: " + (error as Error).message);
    }
    continue;
  }
  console.log("\n## " + item);
  const sources: Record<string, (query: string) => Promise<Hit[]>> = studies
    ? { "Europe PMC": europePmc, Crossref: crossref, arXiv: arxiv }
    : reddit
      ? {
          "Reddit posts": (q) => redditSearch("submission", q),
          "Reddit comments": (q) => redditSearch("comment", q),
        }
      : videos
        ? { YouTube: videoSearch }
        : { Web: web, Wikipedia: wikipedia };
  const results = await Promise.all(
    Object.entries(sources).map(async ([name, search]) => {
      try {
        return { name, hits: await search(item), problem: "" };
      } catch (error) {
        return { name, hits: [], problem: (error as Error).message };
      }
    }),
  );
  for (const { name, hits, problem } of results) {
    console.log("\n" + name + ": " + (problem || hits.length + " result(s)"));
    for (const hit of hits)
      console.log(
        "- " +
          hit.title +
          "\n  " +
          hit.url +
          (hit.note ? "\n  " + hit.note : ""),
      );
    found += hits.length;
  }
  if (item !== args.at(-1)) await Bun.sleep(1000);
}
process.exit(found ? 0 : 1);
