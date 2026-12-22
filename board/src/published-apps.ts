/** Owner 22 Dec: every project publishes its own latest version. A project's public address and the commit live there come
 * only from the records the cloudflare-host skill's publish command writes (one <host>.json per address), never from a
 * list of the board's own that could drift. */
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { installDir } from "./config.ts";

export type PublishRecord = { host: string; url?: string; workspace?: string; project?: string; repository?: string; commit?: string; publishedAt?: string; runs?: string };
export type Published = PublishRecord & { url: string; head?: string; state: "current" | "behind" | "differs" | "unknown"; behindBy?: number };

/** Folders holding the publish records: ARPEH_PUBLISHED_DIRS, else the board setting publishedDirs, else the install's own
 * published folder and the server's /var/lib/arpeh/published. */
export function publishedDirs(env = process.env): string[] {
  if (env.ARPEH_PUBLISHED_DIRS) return env.ARPEH_PUBLISHED_DIRS.split(path.delimiter).filter(Boolean);
  let configured: unknown;
  try { configured = JSON.parse(readFileSync(path.join(installDir(), "settings.json"), "utf8")).publishedDirs; } catch {}
  return Array.isArray(configured) ? configured.filter((dir): dir is string => typeof dir === "string")
    : [path.join(installDir(), "published"), "/var/lib/arpeh/published"];
}

export function publishRecords(dirs = publishedDirs()): PublishRecord[] {
  const found = dirs.flatMap(dir => {
    let names: string[];
    try { names = readdirSync(dir).filter(name => name.endsWith(".json")); } catch { return []; }
    return names.flatMap(name => {
      try { const record = JSON.parse(readFileSync(path.join(dir, name), "utf8")); return record && typeof record.host === "string" ? [record as PublishRecord] : []; }
      catch { return []; }
    });
  });
  // One address can be recorded in two folders: its newest record is what is live.
  const newest = new Map<string, PublishRecord>();
  for (const record of found) if (!newest.has(record.host) || (record.publishedAt ?? '') > (newest.get(record.host)!.publishedAt ?? '')) newest.set(record.host, record);
  return [...newest.values()];
}

function git(repo: string, args: string[]) {
  const result = Bun.spawnSync(["git", "-C", repo, ...args], { stdout: "pipe", stderr: "ignore" });
  return result.exitCode === 0 ? result.stdout.toString().trim() : undefined;
}

/** The project's public addresses, each with the commit live there and how it stands against the project's main branch. */
export function projectPublished(ray: string, projectId: string, repository: string | undefined, mainRef = "HEAD", records = publishRecords()): Published[] {
  const repo = repository && path.resolve(repository);
  return records.filter(record => record.workspace === ray && record.project === projectId || !!repo && !!record.repository && path.resolve(record.repository) === repo)
    .map(record => {
      const url = record.url || "https://" + record.host + "/";
      const head = repo ? git(repo, ["rev-parse", "--verify", "--quiet", mainRef + "^{commit}"]) : undefined;
      const live = repo && record.commit ? git(repo, ["rev-parse", "--verify", "--quiet", record.commit + "^{commit}"]) : undefined;
      if (!repo || !head || !record.commit) return { ...record, url, head, state: "unknown" as const };
      if (live === head) return { ...record, url, head, state: "current" as const };
      if (live && git(repo, ["merge-base", "--is-ancestor", live, head]) !== undefined) {
        return { ...record, url, head, state: "behind" as const, behindBy: Number(git(repo, ["rev-list", "--count", live + ".." + head])) || undefined };
      }
      return { ...record, url, head, state: "differs" as const };
    });
}

function standing(site: Published) {
  const main = site.head ? "main is " + site.head.slice(0, 7) : "";
  if (site.state === "current") return "up to date with main";
  if (site.state === "behind") return "behind: " + main + ", " + (site.behindBy ?? "some") + " commit" + (site.behindBy === 1 ? "" : "s") + " newer, not published";
  if (site.state === "differs") return "the live commit is not on main (" + main + ")";
  return "its version against main is unknown";
}

/** The agent's opening context: its public addresses, live versions and whether finished changes publish by themselves. */
export function publishedContext(ray: string, projectId: string, repository: string | undefined, mainRef: string, publishOnChange: boolean) {
  const sites = projectPublished(ray, projectId, repository, mainRef);
  if (!sites.length && !publishOnChange) return "";
  return ["## Public address",
    ...(sites.length ? sites.map(site => "- " + site.url + " · live version " + (site.commit ? site.commit.slice(0, 7) : "not recorded") +
      (site.publishedAt ? ", published " + site.publishedAt.slice(0, 16).replace("T", " ") + " UTC" : "") + (site.runs ? " from the " + site.runs : "") + " · " + standing(site))
      : ["No public address is recorded for this project; it gets one only when the owner asks."]),
    publishOnChange
      ? "Publishes finished changes: on. Publish each finished change in this turn with the cloudflare-host skill's publish command, confirm the address serves the new commit, and give the link in your reply."
      : "Publishes finished changes: off. Publish only when the owner asks; when a finished change is not published, say in your reply that the public address still runs the older version.",
  ].join("\n");
}
