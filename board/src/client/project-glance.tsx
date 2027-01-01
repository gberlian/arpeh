/** @jsxImportSource tradjs/client */
import {
  groupRequirements,
  resultType,
  type Requirement,
} from "../project-page";
import { placeUrl } from "./board-tree";

type Link = { title: string; href: string };
type Card = Requirement & {
  id: string;
  name?: string;
  text: string;
  target?: string;
  page?: string;
};
const state = {
  passing: "Works",
  failing: "Does not work",
  unbuilt: "Not built yet",
  unknown: "Not known",
};
export function ProjectGlance({
  ray,
  project,
  cards,
  work,
  needs,
}: {
  ray: string;
  project: string;
  cards: Card[];
  work: Link[];
  needs: { id: string; title: string }[] | null;
}) {
  const groups = groupRequirements(cards);
  const href = (card: Card) => placeUrl({ ray, project, card: card.id });
  const title = (c: Card) => c.name || c.text;
  const line = (lane: Card["lane"]) => {
    const matches = cards.filter((c) => c.lane === lane);
    const first = matches[0];
    return (
      <div>
        <b>
          {state[lane]} · {matches.length}
        </b>
        {first ? (
          <a href={href(first)} title={first.text}>
            {title(first)}
          </a>
        ) : null}
      </div>
    );
  };
  return (
    <section class="project-glance" aria-label="Project at a glance">
      <div class="glance-summary">
        {line("passing")}
        {line("failing")}
        <div>
          <b>In progress · {work.length}</b>
          {work[0] ? <a href={work[0].href}>{work[0].title}</a> : null}
        </div>
        <div>
          <b>Needs you{needs ? ` · ${needs.length}` : ""}</b>
          {!needs ? (
            "Unavailable"
          ) : needs[0] ? (
            <button type="button" data-overview-decision={needs[0].id}>
              {needs[0].title}
            </button>
          ) : null}
        </div>
      </div>
      <details data-glance="all">
        <summary>
          {groups.length > 1 ? `${groups.length} parts · ` : ""}
          {cards.length} branches
          {(["unbuilt", "unknown"] as const).map((lane) => {
            const n = cards.filter((c) => c.lane === lane).length;
            return n ? ` · ${n} ${state[lane].toLowerCase()}` : "";
          })}
        </summary>
        {work.length > 1 ? (
          <details data-glance="work">
            <summary>In progress · {work.length}</summary>
            {work.map((w) => (
              <a class="glance-link" href={w.href}>
                {w.title}
              </a>
            ))}
          </details>
        ) : null}
        {needs && needs.length > 1 ? (
          <details data-glance="needs">
            <summary>Needs you · {needs.length}</summary>
            {needs.map((d) => (
              <button type="button" data-overview-decision={d.id}>
                {d.title}
              </button>
            ))}
          </details>
        ) : null}
        {groups.map((g) => (
          <details data-glance={"part:" + g.part} open={groups.length === 1}>
            <summary>
              {g.part === "Other branches" && groups.length === 1
                ? "All branches"
                : g.part}{" "}
              <small>
                {g.passing} work · {g.failing} fail
                {g.unbuilt ? ` · ${g.unbuilt} unbuilt` : ""}
                {g.unknown ? ` · ${g.unknown} unknown` : ""}
              </small>
            </summary>
            {g.cards.map((c) => (
              <a data-glance-card={c.id} href={href(c)} title={c.text}>
                <span>{title(c)}</span>
                <small>
                  {state[c.lane]} · {resultType(c.target)}
                  {(!c.target || c.target === "artifact") && !c.page
                    ? " (history only)"
                    : ""}
                </small>
              </a>
            ))}
          </details>
        ))}
      </details>
    </section>
  );
}
