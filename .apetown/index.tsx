import { Fragment, h, render } from "/board/vendor/tradjs-render.js";

const REPO = "gberlian/apetown";
const date = (iso: string) => new Date(iso).toLocaleString("en-GB", {
  day:"numeric", month:"short", hour:"2-digit", minute:"2-digit",
});
const outcomes = { passing:["Passing", "pass"], failing:["Failing", "fail"], inbox:["Not checked", "wait"] };

type Fact = { label: string; value: string; style?: string };
type Requirement = { id: string; text: string; lane: keyof typeof outcomes; at?: string };
type Commit = { sha: string; html_url: string; commit: { message: string; committer: { date: string } } };
type Status = {
  package?: { version: string };
  commit?: { hash: string };
  requirements: { total: number; passing: number; failing: number; inbox: number; cards: Requirement[] };
};

async function fetchJson<T>(url: string): Promise<T> {
  const response = await fetch(url, { cache:"no-store" });
  if (!response.ok) throw Error(response.statusText);
  return response.json();
}

function Facts({ rows }: { rows: Fact[] }) {
  return <>{rows.map(({ label, value, style }) =>
    <Fragment key={label}><dt>{label}</dt><dd class={style}>{value}</dd></Fragment>)}</>;
}

function Requirements({ cards }: { cards: Requirement[] }) {
  return <>{cards.map(card => {
    const [state, style] = outcomes[card.lane] || outcomes.inbox;
    return <li key={card.id}><span>{card.text}</span><span class={style}>{state}{card.at && " · " + date(card.at)}</span></li>;
  })}</>;
}

function Commits({ commits }: { commits: Commit[] }) {
  return <>{commits.map(({ sha, commit, html_url }) =>
    <li key={sha}>
      <a href={html_url} target="_blank" rel="noopener noreferrer">{commit.message.split("\n")[0].slice(0, 140)}</a>
      <span class="mute">{date(commit.committer.date)}</span>
    </li>)}</>;
}

async function load() {
  const [statusResult, commitResult] = await Promise.allSettled([
    fetchJson<Status>("../../status"),
    fetchJson<Commit[]>("https://api.github.com/repos/" + REPO + "/commits?per_page=5"),
  ]);
  const status = statusResult.status === "fulfilled" ? statusResult.value : undefined;
  const commits = commitResult.status === "fulfilled" ? commitResult.value : [];
  const rows: Fact[] = [];
  if (status?.package?.version) rows.push({ label:"In the repository", value:status.package.version });
  if (commits[0]) {
    const { sha, commit } = commits[0];
    rows.push({ label:"On GitHub", value:sha.slice(0, 7) + " · " + date(commit.committer.date), style:status?.commit?.hash === sha ? "pass" : "wait" });
  }
  if (status?.requirements.total) {
    const { passing, failing, inbox, total } = status.requirements;
    rows.push({ label:"Checks", value:passing + " passing · " + failing + " failing · " + inbox + " awaiting a check",
      style:failing ? "fail" : passing === total ? "pass" : "wait" });
  }
  render(<Facts rows={rows} />, document.getElementById("facts"));
  if (status) render(<Requirements cards={status.requirements.cards} />, document.getElementById("requirements"));
  if (commits.length) render(<Commits commits={commits} />, document.getElementById("commits"));
}

async function loadReadme() {
  const response = await fetch("../README.md", { cache:"no-store" });
  if (!response.ok) return;
  const paragraphs = (await response.text()).split(/\r?\n\r?\n/)
    .map(paragraph => paragraph.trim())
    .filter(paragraph => paragraph && !/^(#|!\[|<|\||```)/.test(paragraph))
    .slice(0, 3);
  render(<>{paragraphs.map(paragraph => <p key={paragraph}>{paragraph.replace(/\*\*|`/g, "")}</p>)}</>,
    document.getElementById("readme"));
}

void loadReadme().catch(() => {});
void load();
setInterval(load, 60_000);
