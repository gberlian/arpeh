import { Fragment, h, render } from "/board/vendor/tradjs-render.js";

const number = (value: number) => value.toLocaleString("en-GB");
const time = (value: string) => new Date(value).toLocaleString("en-GB", {
  day:"numeric", month:"short", hour:"2-digit", minute:"2-digit",
});
const outcomes = { passing:["Passing", "pass"], failing:["Failing", "fail"], inbox:["Not checked", "wait"] };

type Status = {
  package?: { name?: string; version: string; published?: { version?: string; checkedAt?: string } };
  commit?: { subject: string; at: string };
  documents?: { count: number; words: number };
  services: { label?: string; url: string; status: number | null; checkedAt?: string; ok: boolean }[];
  requirements: { total: number; passing: number; failing: number; inbox: number;
    cards: { id: string; lane: keyof typeof outcomes; text: string; at?: string; line?: string }[] };
};

function Facts({ status }: { status: Status }) {
  const { package:pkg, commit, documents, services, requirements } = status;
  const rows = [
    ...(pkg?.version ? [["Version", [pkg.name, pkg.version].filter(Boolean).join(" ") +
      (pkg.published ? " · npm " + (pkg.published.version || (pkg.published.checkedAt ? "unpublished" : "checking")) : "")]] : []),
    ...(commit ? [["Latest commit", commit.subject.slice(0, 110) + " · " + time(commit.at)]] : []),
    ...(documents ? [["Documents", number(documents.count) + " · " + number(documents.words) + " words"]] : []),
    ...services.map(service => [service.label || new URL(service.url).host,
      service.status === null ? service.checkedAt ? "Down" : "Checking" : service.status + (service.ok ? " up" : "")]),
    ...(requirements.total ? [["Checks", requirements.passing + " passing · " + requirements.failing + " failing · " +
      requirements.inbox + " awaiting a check"]] : []),
  ];
  return <>{rows.map(([label, value]) => <Fragment key={label}><dt>{label}</dt><dd>{value}</dd></Fragment>)}</>;
}

function Requirements({ cards }: { cards: Status["requirements"]["cards"] }) {
  return <>{cards.map(card => {
    const [label, style] = outcomes[card.lane] || outcomes.inbox;
    return <li key={card.id}>
      <span>{card.text}{card.line ? <small style={{ display:"block" }}>{card.line}</small> : null}</span>
      <span class={style}>{label}{card.at && <small> {time(card.at)}</small>}</span>
    </li>;
  })}</>;
}

async function load() {
  const facts = document.getElementById("status");
  const requirements = document.getElementById("requirements");
  const heading = document.getElementById("req-head");
  if (!facts || !requirements || !heading) return;
  const response = await fetch("../../status", { cache:"no-store" });
  if (!response.ok) return;
  const status: Status = await response.json();
  heading.hidden = !status.requirements.cards.length;
  render(<Facts status={status} />, facts);
  render(<Requirements cards={status.requirements.cards} />, requirements);
}

const refresh = () => void load().catch(() => {});
refresh();
setInterval(refresh, 30_000);
