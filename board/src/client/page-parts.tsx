/** @jsxImportSource tradjs/client */
import { plainText } from "./document-summary";
import type { Lanes, Question } from "./overview-parts";
import {
  ago,
  byActivity,
  cardFacts,
  quotaLine,
  type WorkspaceCard,
} from "./workspace-view";

/** Owner 27 Dec: no tabs. What a tab listed in full opens in a window over the page. */
export const LISTS: Record<string, string> = {
  changed: "What changed",
  decisions: "Decisions",
  documents: "Documents",
  files: "Files",
  code: "Repository",
  services: "Services",
  skills: "Skills",
};
const many = (n: number, word: string) => n + " " + word + (n === 1 ? "" : "s");

const notWorking = (n: number) =>
  n + (n === 1 ? " does not work" : " do not work");

/** One line under the purpose: how the requirements stand, and a way to every list that holds something. */
export function Facts({
  lanes,
  lists,
}: {
  lanes: Lanes | null;
  lists: { kind: string; label: string; note: string; bad: boolean }[];
}) {
  return (
    <nav key="facts" class="page-facts" aria-label="Requirements and lists">
      {lanes?.failing ? (
        <button
          key="failing"
          type="button"
          class="bad"
          data-overview-requirements=""
        >
          {notWorking(lanes.failing)}
        </button>
      ) : null}
      {lanes?.unbuilt ? (
        <button key="unbuilt" type="button" data-overview-requirements="">
          {lanes.unbuilt + " not built yet"}
        </button>
      ) : null}
      {lanes?.unknown ? (
        <button key="unknown" type="button" data-overview-requirements="">
          {lanes.unknown + " not known"}
        </button>
      ) : null}
      {lanes?.passing ? (
        <button key="passing" type="button" data-overview-requirements="">
          {lanes.passing + (lanes.passing === 1 ? " works" : " work")}
        </button>
      ) : null}
      {lanes && Object.values(lanes).some(Boolean) ? (
        <details key="words" class="state-words">
          <summary>What these words mean</summary>
          <p>
            A requirement is one thing the project must do. The board tests it
            after the agent's replies.
          </p>
          <p>Works: its latest test passed.</p>
          <p>Does not work: its latest test ran and failed.</p>
          <p>Not built yet: it says how it will be tested once it exists.</p>
          <p>
            Not known: the test was stopped, could not run, or nobody has said
            how to test it.
          </p>
        </details>
      ) : null}
      {lists.map((list) => (
        <button key={list.kind} type="button" data-open-list={list.kind}>
          {list.label}
          {list.note ? (
            <small class={list.bad ? "bad" : undefined}>
              {" " + list.note}
            </small>
          ) : null}
        </button>
      ))}
    </nav>
  );
}

/** A workspace's projects as rows: state, open questions, and what its agent does now or changed last. */
export function ProjectRows({
  projects,
  waiting,
  latest,
  canCreate,
}: {
  projects: WorkspaceCard[];
  waiting: Record<string, number>;
  latest: Record<string, string>;
  canCreate: boolean;
}) {
  return (
    <section key="projects" class="overview-part" data-overview="projects">
      <h3>
        Projects <small>{projects.length}</small>
        {canCreate ? (
          <button type="button" class="quiet" data-new-delivery="1">
            + New project
          </button>
        ) : null}
      </h3>
      {byActivity(projects).map((item) => {
        const facts = cardFacts(item),
          working = !!(item.agentWorking ?? item.agent?.running),
          questions = waiting[item.id] ?? 0;
        return (
          <button
            key={item.id}
            type="button"
            class="overview-row project-row"
            data-open-project={item.id}
          >
            <span class="project-row-name">
              <strong>{item.title}</strong>
              {facts.failing.length ? (
                <small class="bad">{notWorking(facts.failing.length)}</small>
              ) : null}
              {questions ? <small>{many(questions, "question")}</small> : null}
              {item.quotaWait ? (
                <small class="warn" data-card-quota="">
                  {quotaLine(item.quotaWait)}
                </small>
              ) : null}
            </span>
            <small>{working ? "working now" : ago(facts.at)}</small>
            <span class="overview-meta">
              {plainText(latest[item.id] || item.purpose || "")}
            </span>
          </button>
        );
      })}
    </section>
  );
}

/** The questions of every workspace, for the one place above the tree. */
export function NeedsEverywhere({
  groups,
}: {
  groups: { ray: string; questions: Question[] }[];
}) {
  return groups.map((group) => (
    <section key={group.ray} class="overview-part">
      <h3>
        {group.ray + " "}
        <small>{group.questions.length}</small>
      </h3>
      {group.questions.slice(0, 3).map((q) => (
        <button
          key={q.id}
          type="button"
          class="overview-row"
          data-any-decision={q.id}
          data-ray={group.ray}
        >
          <strong>{q.title}</strong>
          <small>{q.day}</small>
          <span class="overview-meta">
            {[q.project, q.asks].filter(Boolean).join(" · ")}
          </span>
        </button>
      ))}
      {group.questions.length > 3 ? (
        <button key="all" type="button" class="quiet" data-any-all={group.ray}>
          {"All " + group.questions.length + " questions"}
        </button>
      ) : null}
    </section>
  ));
}
