/** @jsxImportSource tradjs/client */
// @ts-nocheck Not typed yet: parts move from here into typed modules one at a time.
import { threadOf, messageName } from "../message-thread.ts";
import { ProjectGlance } from "./project-glance";
import { chooseTarget, showTarget } from "./branch-target";
import { watchFileDiffs } from "./file-diffs";
import { pageHistory, History } from "./page-history";
import { WorkspaceRecords, WhatChanged, WorkingNow } from "./overview-parts";
import { Facts, LISTS, NeedsEverywhere, ProjectRows } from "./page-parts";
import {
  cardTopicLabel,
  topicHref,
  topicLinks,
  topicNotes,
} from "./topics.tsx";
import { clock, silent, watchCommand, showOutput } from "./live-command";
import { watchAssignments, assignPicker } from "./assignments";
import { showLetters } from "./letters";
import { mountMentions, watchNotices } from "./notices";
import { readUploads, showUploads } from "./uploads";
import { uploadFile } from "./file-upload";
import { CommitList } from "./pane-parts";
import { documentSummary, plainText } from "./document-summary";
import { watchSent } from "./sent-status";
import { watchTerminal } from "./terminal";
import {
  forgetQuoted,
  mountQuoteButton,
  plainWords,
  QuoteItem,
  QuoteList,
  showQuoted,
  quotedAt,
} from "./chat-quotes";
import {
  joinParts,
  quoteProblem,
  settleParts,
  splitParts,
} from "../chat-quote-text.ts";
import { createMessageBox } from "./message-box";
import { currentModels, fillModelMenu } from "./model-menu";
import { mountTeamPeople } from "./team-people";
import { mountSubscriptions } from "./subscriptions";
// The old controller still shares state across chat, cards and settings. Keep new UI in imported components.
import { render as tradRender } from "tradjs/client";
import { esc, ago, post } from "./page-shared.js";
import { mountRowMenu } from "./row-menu.js";
import {
  copyDocumentReference,
  markdownInto,
  documentMarkdown,
  finishDocumentMarkdown,
  wireDocumentLinks,
  setDocumentLinkOpener,
} from "./document-markdown.js";
import {
  laneTitle,
  taskLane,
  taskWord,
  checkLine,
  taskResult,
  cardLane,
  cardLaneWord,
} from "../card-lane.ts";
import { choiceTaken, takenLabels } from "../decision-kind.ts";
import {
  CHAT_IMAGE_TYPES,
  MAX_CHAT_IMAGES,
  MAX_CHAT_FILE_BYTES,
  tooLarge,
} from "../chat-image-limits.ts";
import {
  boardDecision,
  boardTurn,
  sameBoard,
  createChatMarkdown,
} from "../session-chat-render.ts";
import { bashTokens } from "../bash-highlight.ts";
import { highlightLines } from "./file-explorer";
import { mountDocumentTabs } from "./document-tabs";
import { mountReader } from "./document-reader";
import {
  workspaceGroups,
  feedChat,
  WorkspaceRepo,
  serviceGroups,
} from "./workspace-view";
import {
  WorkspaceSubscriptionList,
  readTime,
  readUsage,
  loadingSubscriptions,
} from "./subscription-usage";
import { openFileExplorer } from "./file-explorer";
import { openNewWorkspace } from "./new-workspace";
import { createDictation, showDictation } from "./dictation";
import { createConversation } from "./conversation";
import { mountPersonalScreen } from "./personal-screen";
import { followPageLook, mountPersonalPane } from "./personal-pane";
import { mountReplyFrames } from "./reply-frames";
import { pickPlace } from "./reply-pick";
import { endsOf, replyEmbedLine, replyRefs } from "../reply-embed-ref";
import { overAnswerLimit } from "../decision-limits.ts";
import { enterAddsLine } from "./touch";
import { mountSearch } from "./global-search.tsx";
import {
  mountTree,
  placeOf,
  placeUrl,
  addresses,
  rememberAddresses,
  refreshAddress,
} from "./board-tree";
export async function mountWorkspaceLegacy({
  ray: RAY,
  token,
  view,
  taskBoard,
  access,
  // True inside the personal agent's own pane.
  framed: FRAMED = false,
  branchChats = true,
}) {
  const HOME =
    FRAMED && new URL(location.href).searchParams.get("home") === "1";
  document.body.toggleAttribute("data-home", HOME);
  const TASK_BOARD =
    !access && (taskBoard || location.hash.startsWith("#card"));
  /** People write in branches and to their personal agent. */
  const ONE_CHAT =
    branchChats &&
    !TASK_BOARD &&
    !access &&
    !FRAMED &&
    !window.__arpehMe?.projectId &&
    !!document.getElementById("personal-pane");
  document.body.classList.toggle("one-chat", ONE_CHAT);
  document.body.classList.toggle(
    "chat-beside",
    !ONE_CHAT && !FRAMED && !TASK_BOARD,
  );
  let VIEW = view,
    DECISION_TOKEN = token;
  setDocumentLinkOpener(openSourceInPanel);
  const dictationLanguage =
    document.getElementById("chat-dictation-language") ||
    document.createElement("select");
  let dictationLanguageKey = "apetown-dictation-language:" + RAY;
  try {
    const saved = localStorage.getItem(dictationLanguageKey);
    if (
      saved !== null &&
      [...dictationLanguage.options].some((option) => option.value === saved)
    )
      dictationLanguage.value = saved;
  } catch {}
  const dictation = createDictation(
    () => {
      const locale = dictationLanguage.value || navigator.language || "en-US";
      return {
        locale,
        name: dictationLanguage.value
          ? dictationLanguage.selectedOptions[0].textContent
          : locale,
      };
    },
    {
      state: async () => {
        const response = await fetch("/api/board/dictation", {
          cache: "no-store",
        });
        if (!response.ok) throw Error("No speech service.");
        return response.json();
      },
      post: (query, audio, signal) =>
        withPageToken("/api/board/dictation?" + query, audio, signal),
    },
  );
  dictationLanguage.onchange = () => {
    try {
      localStorage.setItem(dictationLanguageKey, dictationLanguage.value);
    } catch {}
    dictation.languageChanged();
  };

  let P = null,
    panelCard = null;
  // Owner 26 Dec: the page stays loaded while another workspace is opened. What was read of each one is kept and drawn
  // at once; an answer that arrives after a switch is dropped, because it belongs to the workspace it was asked for.
  const shelves = new Map();
  const shelf = (ray = RAY) => {
    if (!shelves.has(ray)) shelves.set(ray, {});
    return shelves.get(ray);
  };
  let tree = null,
    treeList = [],
    treeRequest = null,
    mayCreate = false;
  let initialCard = typeof location !== "undefined" ? cardHash() : null;
  let initialDecision =
    typeof location !== "undefined"
      ? new URLSearchParams(location.search).get("decision")
      : null;
  let API = "/api/board/project/" + encodeURIComponent(RAY);
  const rpm = document.getElementById("rpm");
  const editing = () =>
    document.activeElement && document.activeElement.isContentEditable;
  let loading = false,
    workspaceVisit = 0;
  function edNode(op, extra, text, cls, tag) {
    const Tag = tag || "div";
    return (
      <Tag
        class={cls + (P.editEnabled ? " editable" : "")}
        data-edit={
          P.editEnabled
            ? JSON.stringify(Object.assign({ op }, extra))
            : undefined
        }
      >
        {String(text ?? "")}
      </Tag>
    );
  }
  function answerText(item) {
    const a = item.answer;
    if (!a) return "";
    if (a.answers)
      return item.decision.questions
        .map((q) => {
          const v = a.answers[q.key];
          return v
            ? q.question +
                ": " +
                [
                  q.options?.find((o) => o.key === v.key)?.label || v.key,
                  v.note,
                ]
                  .filter(Boolean)
                  .join(" · ")
            : "";
        })
        .filter(Boolean)
        .join(" · ");
    return [
      a.key
        ? item.decision?.options.find((o) => o.key === a.key)?.label || a.key
        : "",
      a.note,
    ]
      .filter(Boolean)
      .join(" · ");
  }
  // Save incomplete questionnaires locally, independently of server-side answer validation.
  function questionnaireDraftKey(ray, id) {
    return "board-questionnaire-draft-v1:" + JSON.stringify([ray, id]);
  }
  function readQuestionnaireDraft(ray, id) {
    try {
      return JSON.parse(
        localStorage.getItem(questionnaireDraftKey(ray, id)) || "null",
      );
    } catch {
      return null;
    }
  }
  function saveQuestionnaireDraft(ray, id, d, form) {
    const data = new FormData(form);
    const answers = Object.fromEntries(
      d.questions.map((q) => [
        q.key,
        {
          key: data.get("key-" + q.key) || "",
          note: data.get("note-" + q.key) || "",
        },
      ]),
    );
    try {
      localStorage.setItem(
        questionnaireDraftKey(ray, id),
        JSON.stringify(answers),
      );
    } catch {}
    return answers;
  }
  function clearQuestionnaireDraft(ray, id) {
    try {
      localStorage.removeItem(questionnaireDraftKey(ray, id));
    } catch {}
  }
  function questionnaireAnswers(d, form) {
    const data = new FormData(form);
    return Object.fromEntries(
      d.questions.flatMap((q) => {
        const key = data.get("key-" + q.key),
          note = data.get("note-" + q.key);
        if (q.required && !key && !note?.trim())
          throw Error("Answer required: " + q.question);
        return key || note?.trim()
          ? [
              [
                q.key,
                { ...(key ? { key } : {}), ...(note?.trim() ? { note } : {}) },
              ],
            ]
          : [];
      }),
    );
  }
  function decisionOptionImages(o, src) {
    return (o.images || []).map((img) => (
      <img loading="lazy" alt={String(o.label)} src={src(img)} />
    ));
  }
  // Owner 11 Dec: an option shows the alternative itself; a fenced block in its detail is drawn as code.
  function decisionDetail(detail) {
    if (!detail) return null;
    const fence = String.fromCharCode(96).repeat(3),
      nl = String.fromCharCode(10);
    return String(detail)
      .split(fence)
      .map((part, i) =>
        i % 2 ? (
          <pre class="decision-code">
            <code>{part.slice(part.indexOf(nl) + 1).trimEnd()}</code>
          </pre>
        ) : part.trim() ? (
          <small>{part.trim()}</small>
        ) : null,
      );
  }
  function customDecisionChoiceNode(name, checked = false, disabled = false) {
    return (
      <label class="question-option">
        <input
          type="radio"
          name={name}
          value=""
          data-custom-choice="1"
          checked={checked ? true : undefined}
          disabled={disabled ? true : undefined}
        />
        <span>Write my own answer</span>
      </label>
    );
  }
  // The same microphone as in the chat box; the words go only into the field it sits in.
  function dictationFieldNode(label, field, disabled = false) {
    return (
      <div class="dictation-field">
        {field}
        {disabled ? null : (
          <button
            type="button"
            class="dictate"
            data-dictate-answer="1"
            aria-label={label ? "Dictate answer: " + label : "Dictate answer"}
            title="Dictate answer"
            aria-pressed="false"
          >
            <span class="chat-mic-icon" aria-hidden="true" />
          </button>
        )}
        <output class="dictation-status" aria-live="polite" hidden={true} />
      </div>
    );
  }
  function cancelAnswerDictation() {
    if (dictation.target()?.button.hasAttribute("data-dictate-answer"))
      dictation.cancel();
  }
  function questionnaireNodes(d, answer, disabled, imageBase) {
    return d.questions.map((q) => {
      const a = answer?.answers?.[q.key] || {};
      // Owner 1 Dec: options are plain rows, the chosen one marked; no "No option" row (click a chosen option again to
      // clear it) and no "Answer" label (the note box says what it is).
      const opts = (q.options || []).map((o) => (
        <label class="question-option">
          <input
            type="radio"
            name={"key-" + q.key}
            value={o.key}
            checked={a.key === o.key ? true : undefined}
            disabled={disabled ? true : undefined}
          />
          <span>
            {String(o.label)}
            {decisionDetail(o.detail)}
            {decisionOptionImages(
              o,
              (img) => imageBase + encodeURIComponent(img),
            )}
          </span>
        </label>
      ));
      const custom = q.options?.length
        ? customDecisionChoiceNode("key-" + q.key, !a.key && !!a.note, disabled)
        : null;
      const hint = q.options?.length
        ? q.text
          ? "Note or your own answer"
          : "Write your own answer"
        : "Your answer";
      const note = dictationFieldNode(
        q.question,
        <textarea
          name={"note-" + q.key}
          rows="2"
          aria-label={hint}
          placeholder={hint}
          required={!q.options?.length && q.required ? true : undefined}
          data-custom-answer={!q.text && q.options?.length ? "1" : undefined}
          disabled={disabled ? true : undefined}
          value={String(a.note || "")}
        />,
        disabled,
      );
      return (
        <fieldset
          class="questionnaire-question"
          data-question={q.key}
          disabled={disabled ? true : undefined}
        >
          <legend>{String(q.question)}</legend>
          {opts}
          {custom}
          {note}
        </fieldset>
      );
    });
  }
  function savedAnswerText(decision, answer) {
    return answer.key === "dismissed"
      ? ["Dismissed", answer.note].filter(Boolean).join(" · ")
      : answerText({ decision, answer });
  }
  // changing: the owner pressed Change answer, so the form opens again with the current answer in it.
  function decisionNode(c, changing = false) {
    if (!c.decision) return null;
    const x = c.decisionItem,
      d = x?.decision;
    if (!d || x.state === "error")
      return (
        <div class="card-decision">
          {"Decision unavailable: " + (x?.error || c.decision)}
        </div>
      );
    const ray = c.decisionRay || RAY,
      locked = decisionLocked(c);
    const title = <h3>{String(d.title)}</h3>,
      question = d.question ? <p>{String(d.question)}</p> : null;
    const current = changing && !locked ? x.answer : null;
    // Owner 2 Dec: an answered decision is read-only text, each question with the answer chosen, never a form that looks unanswered.
    if (x.answer && !current) {
      const when = (at) =>
        at
          ? new Date(at).toLocaleString([], {
              month: "short",
              day: "numeric",
              hour: "2-digit",
              minute: "2-digit",
            })
          : "";
      const rows = d.questions
        ? d.questions.flatMap((q) => {
            const v = x.answer.answers?.[q.key];
            return [
              <dt>{String(q.question)}</dt>,
              <dd>
                {v
                  ? [
                      q.options?.find((o) => o.key === v.key)?.label || v.key,
                      v.note,
                    ]
                      .filter(Boolean)
                      .join(" · ")
                  : "No answer"}
              </dd>,
            ];
          })
        : [<dd>{savedAnswerText(d, x.answer)}</dd>];
      const list = (options) => (
        <ul>
          {options.map((o) => (
            <li>{o.label + (o.detail ? " · " + o.detail : "")}</li>
          ))}
        </ul>
      );
      const options = d.questions
        ? d.questions
            .filter((q) => q.options?.length > 1)
            .flatMap((q) => [<h4>{String(q.question)}</h4>, list(q.options)])
        : d.options.length > 1
          ? [list(d.options)]
          : [];
      const earlier = [...(x.answer.earlier || [])].reverse();
      return (
        <section class="card-decision answered">
          {title}
          {question}
          <p class="decision-answer">
            {[
              earlier.length ? "Answer changed" : "Answered",
              x.answer.by,
              when(x.answer.at),
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
          <dl class="decision-chosen">{rows}</dl>
          {locked ? null : (
            <div class="decision-change">
              <button type="button" data-change-answer="1">
                Change answer
              </button>
            </div>
          )}
          {earlier.length ? (
            <section class="decision-options content-group">
              <h3>Earlier answers</h3>
              <div
                class="scroll-pane"
                tabindex="0"
                aria-label="Earlier answers"
              >
                <dl class="decision-chosen">
                  {earlier.flatMap((old) => [
                    <dt>
                      {[old.by, when(old.at)].filter(Boolean).join(" · ")}
                    </dt>,
                    <dd>{savedAnswerText(d, old)}</dd>,
                  ])}
                </dl>
              </div>
            </section>
          ) : null}
          {options.length ? (
            <section class="decision-options content-group">
              <h3>Options considered</h3>
              <div
                class="scroll-pane"
                tabindex="0"
                aria-label="Options considered"
              >
                {options}
              </div>
            </section>
          ) : null}
        </section>
      );
    }
    const change = current ? "1" : undefined;
    const cancel = () =>
      current ? (
        <button type="button" data-cancel-change="1">
          Cancel
        </button>
      ) : null;
    if (d.questions) {
      const body = questionnaireNodes(
        d,
        current || { answers: readQuestionnaireDraft(ray, c.decision) },
        locked,
        "/api/board/project/" +
          encodeURIComponent(ray) +
          "/decision-image?path=",
      );
      const retry =
        x.applicationPending && !readOnly ? (
          <form id="card-decision-form" data-questionnaire="1" data-retry="1">
            <button type="submit">Retry saved answers</button>
            <output aria-live="polite" />
          </form>
        ) : null;
      return (
        <section class="card-decision">
          {title}
          {question}
          {...locked
            ? [...body, retry]
            : [
                <form
                  id="card-decision-form"
                  data-questionnaire="1"
                  data-change={change}
                >
                  {body}
                  <div class="dec-bar">
                    <output aria-live="polite" />
                    {cancel()}
                    <button type="submit">
                      {current ? "Save answer" : "Submit"}
                    </button>
                  </div>
                </form>,
              ]}
        </section>
      );
    }
    if (locked)
      return (
        <section class="card-decision">
          {title}
          {question}
          {d.options.map((o) => (
            <p>
              {o.label + (o.detail ? " · " + o.detail : "")}
              {decisionOptionImages(
                o,
                (img) =>
                  "/api/board/project/" +
                  encodeURIComponent(ray) +
                  "/decision-image?path=" +
                  encodeURIComponent(img),
              )}
            </p>
          ))}
        </section>
      );
    const bar = () => (
      <div class="dec-bar">
        {current?.key === "dismissed" ? null : (
          <button type="button" class="dismiss" data-dismiss="1">
            Dismiss
          </button>
        )}
        <output aria-live="polite" />
        {cancel()}
        <button type="submit">{current ? "Save answer" : "Answer"}</button>
      </div>
    );
    const hint = d.allowNote
        ? "Note or your own answer"
        : "Write your own answer",
      note = String(current?.note || "");
    // One "write it in the note" option is not a choice: show only a text field (owner 26 Nov).
    const noteOnly =
      d.options.length === 1 &&
      d.allowNote &&
      /note|reply/i.test(d.options[0].key + " " + d.options[0].label);
    return (
      <section class="card-decision">
        {title}
        {question}
        {noteOnly ? (
          <form id="card-decision-form" data-change={change}>
            <input type="hidden" name="key" value={d.options[0].key} />
            {dictationFieldNode(
              "",
              <textarea
                name="note"
                rows="3"
                required={true}
                aria-label="Your answer"
                placeholder="Your answer"
                value={note}
              />,
            )}
            {bar()}
          </form>
        ) : (
          <form id="card-decision-form" data-change={change}>
            <fieldset class="questionnaire-question">
              {d.options.map((o) => (
                <label class="question-option">
                  <input
                    type="radio"
                    name="key"
                    value={o.key}
                    checked={current?.key === o.key ? true : undefined}
                  />
                  <span>
                    {String(o.label)}
                    {decisionDetail(o.detail)}
                    {decisionOptionImages(
                      o,
                      (img) =>
                        "/api/decisions/image?ray=" +
                        encodeURIComponent(ray) +
                        "&path=" +
                        encodeURIComponent(img),
                    )}
                  </span>
                </label>
              ))}
              {customDecisionChoiceNode(
                "key",
                !!current && !current.key && !!note,
              )}
              {dictationFieldNode(
                "",
                <textarea
                  name="note"
                  rows="2"
                  aria-label={hint}
                  placeholder={hint}
                  data-custom-answer={d.allowNote ? undefined : "1"}
                  value={note}
                />,
              )}
            </fieldset>
            {bar()}
          </form>
        )}
      </section>
    );
  }
  // Owner 23 Dec: text over the limit stays in the field; the window says how much is over and holds the button.
  function checkAnswerLength(form) {
    const button = form.querySelector(".dec-bar button[type=submit]"),
      output = form.querySelector(".dec-bar output");
    if (!button || !output) return "";
    const over = overAnswerLimit(
      [...form.querySelectorAll("textarea")].reduce(
        (sum, field) => sum + field.value.length,
        0,
      ),
    );
    if (over || form.dataset.over) {
      form.dataset.over = over ? "1" : "";
      button.disabled = !!over || !!form.dataset.sending;
      output.textContent = over;
      // A wrapped warning can make the sticky bar taller than the panel's scroll padding.
      const field = document.activeElement;
      if (
        over &&
        field instanceof HTMLTextAreaElement &&
        form.contains(field)
      ) {
        const panel = form.closest("aside.panel");
        const bar = output.closest(".dec-bar");
        if (panel && bar) {
          const overlap =
            field.getBoundingClientRect().bottom -
            bar.getBoundingClientRect().top;
          if (overlap > 0) panel.scrollTop += Math.ceil(overlap) + 8;
        }
      }
    }
    return over;
  }
  // The field grows with its text by CSS; browsers without field-sizing get the height set here.
  function growAnswerField(field) {
    if (field.tagName !== "TEXTAREA" || CSS.supports("field-sizing", "content"))
      return;
    field.style.height = "auto";
    field.style.height = field.scrollHeight + 2 + "px";
  }
  function prepareAnswerForm() {
    const form = pbody.querySelector("#card-decision-form");
    if (!form) return;
    form.querySelectorAll("textarea").forEach(growAnswerField);
    checkAnswerLength(form);
  }
  function drawDecisionSection(section, c, changing = false) {
    cancelAnswerDictation();
    section.replaceWith(...tradNodes(decisionNode(c, changing)));
    prepareAnswerForm();
    pbody
      .querySelector(
        changing
          ? "#card-decision-form input:checked, #card-decision-form textarea"
          : "[data-change-answer]",
      )
      ?.focus();
  }
  function taskRecency(a, b) {
    return (
      String(b.createdAt || "").localeCompare(String(a.createdAt || "")) ||
      String(b.id).localeCompare(String(a.id))
    );
  }
  function taskPriority(task) {
    return ["running", "validating", "fixing"].includes(task.status)
      ? 0
      : task.status === "planned"
        ? 1
        : 2;
  }
  function linkedTasks(card) {
    return (P?.tasks || [])
      .filter((t) => t.card && card.text.startsWith(t.card))
      .sort(
        (a, b) =>
          b.card.length - a.card.length ||
          taskPriority(a) - taskPriority(b) ||
          taskRecency(a, b),
      );
  }
  function taskChecksCard(task, card) {
    return !card.acceptance || task.acceptance === card.acceptance;
  }
  function linkedTask(card) {
    return linkedTasks(card).find((task) => taskChecksCard(task, card));
  }
  // The plan's current card can be idle. Running requires a live execution linked to this card.
  function colOf(resultId, c, task = linkedTask(c)) {
    if (task && TASK_LIVE.includes(task.status)) return "running";
    if (
      c.mark !== "x" &&
      (cardDecisionOpen(c) ||
        (c.mark === "~" && c.who === "owner" && !c.decision))
    )
      return "waiting";
    if (task?.status === "planned") return "planned";
    // Passing ("done") only when the card's own check ran and passed (cardLane, the same rule as the project board and
    // the agent's board_status, owner 7 Dec). A tick, a proof or an applied job alone leaves it queued, "Done · no check".
    const lane = cardLane(c);
    if (
      lane === "failing" ||
      (task?.recheck && task.recheck.exit !== 0) ||
      task?.status === "failed"
    )
      return "failing";
    if (lane === "passing") return "done";
    if (
      parallelChats.some(
        (chat) =>
          chat.running &&
          chat.card?.result === resultId &&
          chat.card.title === c.text,
      )
    )
      return "running";
    if (
      c.cause?.kind === "active" &&
      c.jobs?.some((job) => job.name === c.cause.job && job.state === "running")
    )
      return "running";
    if (!task && !c.acceptance && c.cause?.kind === "failed") return "failing";
    return "planned";
  }
  function cardDecisionOpen(card) {
    const decision =
      P?.decisionInbox?.find((item) => item.id === card.decision) ||
      card.decisionItem;
    return decisionOpen(decision);
  }
  function cardNode(r, c, state) {
    const waitingForCheck =
      state === "planned" && c.acceptance && c.proof && !linkedTask(c);
    return (
      <div class="card" data-id={r.id} data-i={String(c.index)}>
        <span class="t">{String(c.text)}</span>
        {waitingForCheck ? (
          <small class="card-note">Needs verification</small>
        ) : state === "planned" && cardLaneWord(c) ? (
          <small class="card-note">{String(cardLaneWord(c))}</small>
        ) : null}
      </div>
    );
  }
  function checkLightNode(r) {
    const state =
      r.checkState === "pass" || r.checkState === "fail"
        ? r.checkState
        : "stale";
    const at = r.checkResult?.at;
    const tip =
      state.toUpperCase() +
      " · Last run: " +
      (at || "never") +
      (!at && r.checkResult?.state === "manual"
        ? " (awaiting manual report)"
        : "");
    return (
      <span
        class={"check-light " + state}
        role="img"
        aria-label={tip}
        title={tip}
      />
    );
  }
  // Owner 29 Nov: any result or insight can be hidden; stored per project like collapsed results.
  let hiddenItems = new Set();
  try {
    hiddenItems = new Set(
      JSON.parse(localStorage.getItem("board-hidden-" + RAY) || "[]"),
    );
  } catch {}
  function itemKey(kind, id) {
    return kind + ":" + id;
  }
  // Owner 1 Dec: a result switched off is saved in GOALS.md ("- **Off:** yes"), so every browser sees it.
  function isHidden(kind, id) {
    return kind === "result"
      ? !!(P.results.find((r) => r.id === id) || {}).off
      : hiddenItems.has(itemKey(kind, id));
  }
  function raySwitchNode(id, on) {
    return (
      <label
        class="sk ray-sw"
        data-hide-key={itemKey("result", id)}
        data-restore={on ? "0" : "1"}
      >
        <input
          type="checkbox"
          checked={on ? true : undefined}
          disabled={P.editEnabled ? undefined : true}
          aria-label={on ? "On" : "Off"}
        />
      </label>
    );
  }
  function changeVisibility(e) {
    const b = e.target.closest("[data-hide-key]");
    if (!b) return false;
    e.preventDefault();
    e.stopPropagation();
    const rid = /^result:(\d+)$/.exec(b.dataset.hideKey);
    if (rid) {
      // The default is prevented (the switch sits in a <summary>), so flip it by hand at once; the saved state re-renders it.
      const inp = b.querySelector("input"),
        on = b.dataset.restore === "1";
      if (inp)
        setTimeout(() => {
          inp.checked = on;
        });
      edit({ op: "result", id: rid[1], key: "off", text: on ? "" : "yes" });
      return true;
    }
    if (b.dataset.restore === "1") hiddenItems.delete(b.dataset.hideKey);
    else hiddenItems.add(b.dataset.hideKey);
    try {
      localStorage.setItem(
        "board-hidden-" + RAY,
        JSON.stringify([...hiddenItems]),
      );
    } catch {}
    render();
    return true;
  }
  let closedResults = new Set();
  try {
    closedResults = new Set(
      JSON.parse(localStorage.getItem("board-closed-" + RAY) || "[]"),
    );
  } catch {}
  const pdfLink = (x) => API + "/artifact?path=" + encodeURIComponent(x.pdf);
  const docUrl = (relative) =>
    API + "/doc?path=" + encodeURIComponent(relative);
  const docLink = (x) => docUrl(x.path) + "&view=1";
  const docPdf = (x) => (x.pdf ? pdfLink(x) : docUrl(x.path) + "&pdf=1");
  function modalLinksNode(view, pdf) {
    return (
      <div key="links" class="ctx">
        <a href={view} target="_blank" rel="noopener">
          Open in new tab
        </a>
        {" · "}
        <a href={pdf} target="_blank" rel="noopener">
          PDF
        </a>
      </div>
    );
  }
  function decisionLocked(c) {
    if (c?.decisionRay && c.decisionRay !== RAY) return !c.canAnswer;
    return typeof P !== "undefined" && P?.decisionEnabled === false;
  }
  function decisionSharingNode(c) {
    if (
      window.__arpehMe?.guest ||
      !c.decisionItem?.decision ||
      decisionLocked(c)
    )
      return null;
    return (
      <section class="decision-sharing">
        <div class="decision-share-actions">
          {c.decisionItem.answer ? null : (
            <button type="button" data-share-decision="1">
              Share link
            </button>
          )}
          <button type="button" data-revoke-decision="1" hidden={true}>
            Revoke link
          </button>
          <output role="status" />
        </div>
        <input
          class="decision-share-url"
          readonly={true}
          hidden={true}
          aria-label="Decision share link"
        />
        <div data-decision-responses="1" />
      </section>
    );
  }
  function decisionLinksNode(ray, id) {
    const url =
      "/api/board/project/" +
      encodeURIComponent(ray) +
      "/decision?id=" +
      encodeURIComponent(id);
    return modalLinksNode(
      "/board/p/" +
        encodeURIComponent(ray) +
        "?decision=" +
        encodeURIComponent(id),
      url + "&print=1",
    );
  }
  function loadDecisionSharing(c, shareNow = false) {
    const section = pbody.querySelector(".decision-sharing");
    if (!section) return;
    const share = section.querySelector("[data-share-decision]"),
      revoke = section.querySelector("[data-revoke-decision]");
    const out = section.querySelector("output"),
      url = section.querySelector("input");
    const responses = section.querySelector("[data-decision-responses]");
    async function action(op) {
      if (share) share.disabled = true;
      revoke.disabled = true;
      out.textContent = "";
      try {
        const result = await withPageToken(
          "/api/decisions/share",
          JSON.stringify({ ray: c.decisionRay || RAY, id: c.decision, op }),
        );
        if (result.status === 403) {
          section.hidden = true;
          return;
        }
        const data = await result.json();
        if (!result.ok)
          throw Error(data.error || "Could not share this decision.");
        if (share)
          share.textContent = data.linked ? "Copy share link" : "Share link";
        revoke.hidden = !data.linked;
        tradInto(
          responses,
          data.responses.length ? (
            <>
              <h3 key="title">Guest responses</h3>
              <div
                key="pane"
                class="scroll-pane"
                tabindex="0"
                aria-label="Guest responses"
              >
                {data.responses.map((row, i) => (
                  <div key={"r" + i} class="decision-guest-response">
                    <strong key="n">{row.name}</strong>
                    <p key="a">
                      {answerText({
                        decision: c.decisionItem.decision,
                        answer: row.answer,
                      })}
                    </p>
                  </div>
                ))}
              </div>
            </>
          ) : null,
        );
        if (op === "create" && data.url) {
          url.value = data.url;
          url.hidden = false;
          try {
            await navigator.clipboard.writeText(data.url);
            out.textContent = "Link copied";
          } catch {
            url.select();
          }
        }
        if (op === "revoke") {
          url.hidden = true;
          url.value = "";
          out.textContent = "Link revoked";
        }
      } catch (error) {
        out.textContent = error.message;
      } finally {
        if (share) share.disabled = false;
        revoke.disabled = false;
      }
    }
    if (share) share.onclick = () => void action("create");
    revoke.onclick = () => void action("revoke");
    void action(shareNow && share ? "create" : "read");
  }
  /** Owner 19 Dec: inside a project the folder path is that project's repository; on the workspace view, the workspace folder. */
  function paintFolderButtons() {
    if (!P) return;
    for (const id of ["workspace-location", "workspace-settings-location"]) {
      const location = document.getElementById(id);
      if (!location) continue;
      const project =
        id === "workspace-location" &&
        !workspaceView &&
        deliveryData?.projects.find((item) => item.id === selectedProject);
      const folder = project?.repository || P.workspacePath || "";
      if (location.textContent !== folder) location.textContent = folder;
      location.title = folder;
      location.hidden = !folder;
    }
  }
  // Owner 20 Dec: the folder path opens a read-only file explorer of the repository it names.
  document
    .getElementById("workspace-location")
    ?.addEventListener("click", () => {
      const project =
        !workspaceView &&
        deliveryData?.projects.find((item) => item.id === selectedProject);
      const folder =
        document.getElementById("workspace-location")?.textContent || "";
      if (folder)
        openFileExplorer({
          ray: RAY,
          project: project?.repository ? project.id : "",
          folder,
        });
    });
  let chatDrawnEdit = false;
  function render() {
    paintFolderButtons();
    // The chat can be drawn before the page knows this person may edit; draw it again with the message menus then.
    if (activeChatData && chatDrawnEdit !== !!P?.editEnabled) {
      chatSignature = "";
      drawParallelChat(activeChatData);
    }
    if (!TASK_BOARD) {
      renderDeliveryBoard();
      renderLibrary();
      drawDecisionCount();
      paintComposer();
      if (VIEW === "settings")
        for (const el of floorForm.elements)
          if (el.name) el.disabled = !P.editEnabled;
      return;
    }
    const pendingOnboarding = (P.decisionInbox || []).find(
      (x) =>
        (x.id === "project-onboarding-v1" || x.id === "domain-discovery-v1") &&
        (x.state === "pending" || x.applicationPending),
    );
    const head = [
      <a class="delivery-history" href="?">
        Back to projects
      </a>,
      <h1>{String(P.name)}</h1>,
      pendingOnboarding ? (
        <p>
          <a
            href={
              "/board/p/" +
              encodeURIComponent(RAY) +
              "?decision=" +
              encodeURIComponent(pendingOnboarding.id)
            }
          >
            {pendingOnboarding.applicationPending
              ? "Finish saved questionnaire"
              : String(pendingOnboarding.decision.title)}
          </a>
        </p>
      ) : null,
      edNode("header", { key: "vision" }, P.vision, "vision"),
      P.purpose || P.editEnabled ? (
        <div class="meta">
          <b>purpose</b>
          {edNode("header", { key: "purpose" }, P.purpose, "", "span")}
        </div>
      ) : null,
    ];
    const columns = [
      ["failing", "Failing"],
      ["running", "Running"],
      ["done", "Passing"],
    ];
    // Owner 29 Nov: newest card date first; retain the result IDs from GOALS.md.
    const ordered = P.resultOrder
      ? P.resultOrder
          .map((id) => P.results.find((r) => r.id === id))
          .filter(Boolean)
      : [...P.results].reverse();
    // Owner 2 Dec: a ray is on/off with ONE switch, and an off ray stays in its place as a single row with its switch
    // off, so flipping never moves the list.
    const results = ordered.map((r) => {
      if (isHidden("result", r.id))
        return (
          <div class="lrow sk ray-off">
            <span class="t">
              <span class="num">{"Result #" + r.id}</span>
              {" " + r.title}
            </span>
            {raySwitchNode(r.id, false)}
          </div>
        );
      const lanes = {
        failing: [],
        running: [],
        done: [],
        waiting: [],
        planned: [],
      };
      // An archived card ([-], owner 7 Dec) stays out of the lanes.
      for (const card of r.cards)
        if (card.mark !== "-") lanes[colOf(r.id, card)].push(card);
      const backlog = [
        ["waiting", "Needs you"],
        ["planned", "Not checked yet"],
      ].map(([state, label]) =>
        lanes[state].length ? (
          <section class={"card-backlog " + state} aria-label={label}>
            <h3>{label + " · " + lanes[state].length}</h3>
            <div class="backlog-list">
              {lanes[state].map((c) => cardNode(r, c, state))}
            </div>
          </section>
        ) : null,
      );
      return (
        <details
          class="result"
          data-id={r.id}
          open={closedResults.has(r.id) ? undefined : true}
        >
          <summary class="rhead">
            <span class="num">{"Result #" + r.id}</span>
            <span class="title">{String(r.title)}</span>
            {checkLightNode(r)}
            <span class="count">
              {lanes.done.length + "/" + r.cards.length}
            </span>
            {raySwitchNode(r.id, true)}
          </summary>
          {edNode("result", { id: r.id, key: "result" }, r.result, "rtext")}
          {edNode("result", { id: r.id, key: "purpose" }, r.purpose, "rpurp")}
          <div class="kanban">
            {columns.map(([k, title]) => (
              <div class={"col " + k} data-id={r.id}>
                <h3>
                  <span>{title}</span>
                  <span>{String(lanes[k].length)}</span>
                </h3>
                {lanes[k].map((c) => cardNode(r, c, k))}
              </div>
            ))}
          </div>
          {backlog}
          {r.now ? (
            <div class="rnow">
              <b>Now:</b>
              {" " + r.now}
            </div>
          ) : null}
        </details>
      );
    });
    rpm.replaceChildren(...tradNodes(...head, ...results));
    document.getElementById("chat-compose").hidden =
      !(P.editEnabled || window.__arpehMe?.guest) || P.deliveryWorkflow;
    if (P.deliveryWorkflow) document.getElementById("new-chat").hidden = true;
    openRequestedActivity();
    if (VIEW === "settings")
      for (const el of floorForm.elements)
        if (el.name) el.disabled = !P.editEnabled;
    for (const d of rpm.querySelectorAll("details.result, details.lib"))
      d.ontoggle = () => {
        const key = d.dataset.id || d.dataset.lib;
        d.open ? closedResults.delete(key) : closedResults.add(key);
        try {
          localStorage.setItem(
            "board-closed-" + RAY,
            JSON.stringify([...closedResults]),
          );
        } catch {}
      };
    renderLibrary();
    drawNow();
    drawWaiting();
    drawDecisionCount();
  }
  function drawDecisionCount() {
    const badge = document.getElementById("decisions-count");
    const n = (P?.decisionInbox || []).filter(decisionWaits).length;
    badge.textContent = n || "";
    badge.hidden = !n;
    if (n)
      badge.setAttribute(
        "aria-label",
        n + (n === 1 ? " pending decision" : " pending decisions"),
      );
  }
  function refreshBoardActivity() {
    if (!P || VIEW !== "project" || editing()) return;
    render();
    if (panelCard?.c && panelCard.id) drawCardChats();
  }
  let loadStarted = 0;
  async function load(force) {
    if (access) return;
    // The first read is never put off: it brings what this person may do.
    if (
      loading ||
      (P &&
        (panelCard ||
          (!force &&
            (editing() || document.activeElement?.closest("#floor-form")))))
    )
      return;
    loading = true;
    loadStarted = performance.now();
    const visit = workspaceVisit;
    try {
      const ask = async () => (await fetch(API, { cache: "no-store" })).json();
      // The first answer brings what this person may do, and now and then it never comes: then the page asks once more
      // beside it and takes whichever answers first. A slow answer is never cut off.
      const next = P
        ? await ask()
        : await new Promise((done, failed) => {
            let open = 2,
              asked = false;
            const again = () => {
              if (asked) return;
              asked = true;
              clearTimeout(timer);
              ask().then(done, lost);
            };
            const lost = (error) => {
              if (--open) again();
              else failed(error);
            };
            const timer = setTimeout(again, 1500);
            ask().then((answer) => {
              asked = true;
              clearTimeout(timer);
              done(answer);
            }, lost);
          });
      if (visit !== workspaceVisit) return;
      // Also while a menu or a window is open, so its buttons appear there.
      if (!P && !TASK_BOARD) {
        P = shelf().board = next;
        if (window.__arpehMe?.guest) P.editEnabled = false;
        mayCreate = !!P.editEnabled;
        const task = branchOpen() && openTask();
        if (task && !projectDetails.hidden) drawCheckTab(task);
      }
      const getRows = async (url, key) => {
        try {
          const r = await fetch(url, { cache: "no-store" });
          return r.ok ? (await r.json())[key] : null;
        } catch {
          return null;
        }
      };
      if (TASK_BOARD)
        [next.tasks, next.workers, next.cardHandoffs] = await Promise.all([
          getRows("/api/rays/" + encodeURIComponent(RAY) + "/tasks", "tasks"),
          getRows("/api/workers", "workers"),
          getRows(
            "/api/board/rays/" + encodeURIComponent(RAY) + "/card-handoffs",
            "cards",
          ),
        ]);
      if (
        panelCard ||
        editing() ||
        (!force && document.activeElement?.closest("#floor-form"))
      )
        return;
      P = shelf().board = next;
      if (window.__arpehMe?.guest) P.editEnabled = false;
      mayCreate = !!P.editEnabled;
      tree?.paint();
      render();
      if (TASK_BOARD && P.editEnabled && typeof ensureModel === "function")
        setTimeout(ensureModel, 1500);
      if (initialCard) {
        const wanted = initialCard;
        initialCard = null;
        if (
          P.results.some(
            (r) =>
              r.id === wanted.id && r.cards.some((c) => c.index === wanted.i),
          )
        ) {
          if (typeof history !== "undefined")
            history.replaceState(
              { ...history.state, boardModal: false },
              "",
              location.pathname + location.search,
            );
          openCard(wanted.id, wanted.i);
          return;
        }
      }
      const initialJob = new URLSearchParams(location.search).get("job");
      if (initialJob) {
        history.replaceState(
          { ...history.state },
          "",
          location.pathname + location.hash,
        );
        openJob(initialJob);
        return;
      }
      if (initialDecision) {
        const wanted = initialDecision;
        initialDecision = null;
        // A decision link opens the decision itself (its card may carry a worker task, whose window hid the question).
        openDecision(RAY, wanted);
      }
    } catch {
    } finally {
      if (visit === workspaceVisit) {
        loading = false;
        if (!P && !TASK_BOARD) renderDeliveryBoard();
      }
    }
  }
  async function edit(body) {
    try {
      await post(API + "/edit", body);
    } catch (e) {
      alert(e.message);
    }
    await load(true);
  }
  const pickBtn = document.getElementById("pick-btn"),
    pickMenu = document.getElementById("pick-menu");
  document.getElementById("pick-name").textContent = RAY;
  const treeHost = document.getElementById("board-tree");
  async function loadTree() {
    // The initial page, project list and timer can ask for the same tree together.
    return (treeRequest ??= fetchTree().finally(() => {
      treeRequest = null;
    }));
  }
  async function fetchTree() {
    const r = await pollJson("/api/board/tree");
    if (!r.ok || !tree) return;
    if (r.changed || !treeList.length) {
      treeList = r.data.workspaces;
      tree.data(treeList);
      // The chat can arrive before the tree, especially when opening a cached conversation.
      replySeen();
    }
    document.getElementById("pick-dot").className =
      "dot" +
      (treeList.find((item) => item.ray === RAY)?.working ? " running" : "");
  }
  async function tabs() {
    if (treeHost) return loadTree();
    // Owner 21 Dec: a teammate's login belongs to one workspace: no switcher.
    if (window.__arpehMe?.guest) {
      pickBtn.disabled = true;
      pickBtn.setAttribute("aria-label", "Workspace");
      pickBtn.querySelector("i")?.remove();
      return;
    }
    const d = await (
      await fetch("/api/board/projects", { cache: "no-store" })
    ).json();
    const me = d.projects.find((p) => p.ray === RAY);
    if (me)
      document.getElementById("pick-dot").className =
        "dot" + (me.turns ? " running" : "");
    pickMenu.replaceChildren(
      ...tradNodes(
        ...[...d.projects]
          .sort(
            (a, b) =>
              (Number(b.lastActivity) || 0) - (Number(a.lastActivity) || 0),
          )
          .map((p) => (
            <a
              key={"p:" + p.ray}
              href={"/board/w/" + encodeURIComponent(p.ray)}
              class={p.ray === RAY ? "on" : undefined}
              title={
                p.ray +
                (p.turns ? " · agent responding" : " · no agent responding")
              }
            >
              <span class={"dot" + (p.turns ? " running" : "")} />
              {String(p.name || p.ray)}
            </a>
          )),
        d.editEnabled ? <hr key="rule" /> : null,
        d.editEnabled ? (
          <a key="new" href="/board/projects?new=1" data-new-workspace="">
            + New workspace
          </a>
        ) : null,
      ),
    );
  }
  // Owner 23 Dec: New workspace opens over this chat; Cmd-click still opens its own page in a new tab.
  (pickMenu || treeHost).addEventListener("click", (e) => {
    if (
      !e.target.closest("[data-new-workspace]") ||
      e.ctrlKey ||
      e.metaKey ||
      e.shiftKey ||
      e.altKey ||
      e.button
    )
      return;
    e.preventDefault();
    if (pickMenu) {
      pickMenu.hidden = true;
      pickBtn.setAttribute("aria-expanded", "false");
      pickBtn.focus({ preventScroll: true });
    }
    openNewWorkspace(withPageToken);
  });
  if (pickMenu)
    pickBtn.onclick = (e) => {
      e.stopPropagation();
      pickMenu.hidden = !pickMenu.hidden;
      pickBtn.setAttribute("aria-expanded", String(!pickMenu.hidden));
    };
  document.addEventListener("click", (e) => {
    if (pickMenu && !pickMenu.hidden && !e.target.closest(".pick")) {
      pickMenu.hidden = true;
      pickBtn.setAttribute("aria-expanded", "false");
    }
  });
  // Inline editing: click, type, Enter or leaving the field saves; Escape cancels.
  rpm.addEventListener("click", (e) => {
    if (changeVisibility(e)) return;
    const t = e.target.closest("[data-edit]");
    if (t && !t.isContentEditable) {
      t.dataset.was = t.textContent;
      t.contentEditable = "true";
      t.focus();
      const sel = getSelection();
      sel.selectAllChildren(t);
      sel.collapseToEnd();
      return;
    }
    const card = e.target.closest(".card");
    if (card) openCard(card.dataset.id, Number(card.dataset.i));
  });
  rpm.addEventListener("keydown", (e) => {
    const t = e.target.closest("[data-edit]");
    if (!t) return;
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      t.blur();
    }
    if (e.key === "Escape") {
      t.textContent = t.dataset.was;
      t.blur();
    }
  });
  rpm.addEventListener("focusout", (e) => {
    const t = e.target.closest("[data-edit]");
    if (!t || !t.isContentEditable) return;
    t.contentEditable = "false";
    const text = t.textContent.trim();
    if (text === (t.dataset.was || "").trim()) return;
    edit(Object.assign(JSON.parse(t.dataset.edit), { text }));
  });
  // Floor is a scheduler control, not an execution-card edit.
  const settings = document.getElementById("settings"),
    floorForm = document.getElementById("floor-form");
  const workspaceFolderStatus = document.getElementById(
    "workspace-folder-status",
  );
  const folderStatus = (f) =>
    f.raysRoot === f.activeRaysRoot
      ? ""
      : "Restart to use this folder. The board is using " +
        f.activeRaysRoot +
        ".";
  function loadSettings() {
    // Board section: language and theme controls are added by their own scripts; keep them first in Board.
    const board = document.getElementById("settings-board");
    for (const el of [
      floorForm.querySelector(".theme-controls"),
      floorForm.querySelector("[data-language]"),
    ])
      if (el && el.parentElement !== board) board.prepend(el);
    const get = (u) => fetch(u, { cache: "no-store" }).then((r) => r.json());
    // Rows for optional parts (the ChatGPT fleet, movable folders) show only when this board has them.
    const row = (name, on) => {
      const l = floorForm.elements[name]?.closest("label");
      if (l) l.hidden = !on;
    };
    row("fleet", false);
    row("raysRoot", false);
    row("codeRoot", false);
    get("/api/board/projects")
      .then((d) => {
        floorForm.elements.fleet.value = d.fleetLimit ?? "";
        row("fleet", d.fleetLimit != null);
      })
      .catch(() => {});
    get("/api/board/folders")
      .then((f) => {
        if (!f?.raysRoot) return;
        floorForm.elements.raysRoot.value = f.raysRoot;
        floorForm.elements.codeRoot.value = f.codeRoot;
        workspaceFolderStatus.textContent = folderStatus(f);
        row("raysRoot", true);
        row("codeRoot", true);
      })
      .catch(() => {});
    for (const el of floorForm.elements)
      if (el.name) el.disabled = !P?.editEnabled;
    loadDefaults();
  }
  floorForm.addEventListener("submit", (e) => e.preventDefault());
  floorForm.addEventListener("change", async (e) => {
    const input = e.target;
    if (!input.name || input.disabled) return;
    let output = input.parentElement.querySelector("output");
    if (!output) {
      output = document.createElement("output");
      output.setAttribute("aria-live", "polite");
      input.parentElement.append(output);
    }
    if (!input.reportValidity()) return;
    input.disabled = true;
    output.textContent = "Saving…";
    try {
      if (input.name === "fleet")
        await post("/api/board/fleet/jobs", { limit: Number(input.value) });
      else if (input.name === "raysRoot" || input.name === "codeRoot") {
        const response = await withPageToken(
          "/api/board/folders",
          JSON.stringify({ [input.name]: input.value.trim() }),
        );
        const saved = await response.json();
        if (!response.ok)
          throw new Error(saved.error || "Could not save folder.");
        input.value = saved[input.name];
        workspaceFolderStatus.textContent = folderStatus(saved);
        if (input.name === "raysRoot" && workspaceFolderStatus.textContent)
          return;
      }
      output.textContent = "Saved";
    } catch (err) {
      output.textContent = "Save failed: " + err.message;
    } finally {
      input.disabled = false;
    }
  });
  // App-wide role defaults.
  var DEFAULTS = null;
  async function loadDefaults() {
    const box = document.getElementById("settings-defaults");
    try {
      const r = await fetch("/api/board/defaults", { cache: "no-store" });
      const d = await r.json();
      if (!r.ok) throw Error(d.error || "Defaults unavailable");
      DEFAULTS = d;
    } catch (e) {
      if (!DEFAULTS) {
        box.replaceChildren(...tradNodes(<p class="err">{e.message}</p>));
        return;
      }
    }
    const edit = !!P?.editEnabled;
    const chosen = (r) =>
      r.provider === "chatgpt"
        ? "chatgpt"
        : r.provider === "codex" && !String(r.model).startsWith("codex:")
          ? "codex:" + r.model
          : r.model;
    box.replaceChildren(
      ...tradNodes(
        <h4 key="title">Roles</h4>,
        ...Object.entries(DEFAULTS.roles || {}).map(([role, r]) => (
          <div key={"role:" + role} class="lrow">
            <span class="t">{role}</span>
            <select
              data-def-role={role}
              aria-label={"Default model for " + role}
            >
              {modelOptionNodes(DEFAULTS.models, chosen(r))}
            </select>
          </div>
        )),
        <p key="err" class="err" id="defaults-err" />,
      ),
    );
    for (const select of box.querySelectorAll("select[data-def-role]")) {
      select.disabled = !edit;
      pickOption(select);
    }
  }
  async function saveDefaults(patch, control, undo) {
    const err = document.getElementById("defaults-err");
    if (err) err.textContent = "";
    try {
      const r = await fetch("/api/board/defaults", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(patch),
      });
      const d = await r.json();
      if (!r.ok) throw Error(d.error || "Not saved");
      DEFAULTS = d;
      delete SHARED.skills;
    } catch (e) {
      undo();
      if (err) err.textContent = e.message;
    }
  }
  settings.addEventListener("change", (e) => {
    const r = e.target.closest && e.target.closest("select[data-def-role]");
    if (r) {
      const before = DEFAULTS?.roles?.[r.dataset.defRole];
      saveDefaults(
        { roles: { [r.dataset.defRole]: { model: r.value } } },
        r,
        () => {
          if (before)
            r.value = before.provider === "chatgpt" ? "chatgpt" : before.model;
        },
      );
      return;
    }
  });
  // Open panels are snapshots. Polling is paused while open; chat polling is independent.
  const panel = document.getElementById("panel"),
    pbody = document.getElementById("pbody");
  const scopedProofHref = (href) => {
    if (
      href.startsWith("/board/doc?") ||
      href.startsWith("/board/doc-asset?")
    ) {
      const asset = href.startsWith("/board/doc-asset?");
      const relative = new URLSearchParams(href.split("?")[1]).get("path");
      if (relative?.startsWith(RAY + "/"))
        return asset
          ? API + "/doc-asset?path=" + encodeURIComponent(relative)
          : docLink({ path: relative });
    }
    return href;
  };
  const linkNode = (l) => (
    <a href={scopedProofHref(l.href)} target="_blank" rel="noopener">
      {l.label}
    </a>
  );
  const diffFrameNode = (url) => (
    <a class="difflink" href={url} target="_blank" rel="noopener">
      Open the change
    </a>
  );
  /** Proof shown in the modal itself (owner 26 Nov: "cant we just embed it there in modal"). */
  function fileLabel(l) {
    if (l.label.startsWith("commit ")) return "change " + l.label.slice(7, 14);
    const p = l.path || decodeURIComponent(l.href.split("path=")[1] || l.label);
    return p.split("/").pop() || l.label;
  }
  // The card window's address: #card=<result>.<index>, so a reload or Back reopens the same card.
  function cardHash() {
    const params = new URLSearchParams((location.hash || "").slice(1));
    const m = /^(\d+)\.(\d+)$/.exec(params.get("card") || "");
    return m ? { id: m[1], i: Number(m[2]) } : null;
  }
  // Owner 1 Dec: the running card shows the executor at work: what it says as it streams, each tool it calls, every
  // validation run and the final verdict. Polls the task's progress lines every 1.5 s while the window is open.
  function progressItem(x) {
    if (x.kind === "text") return <p>{x.text}</p>;
    if (x.kind === "tool") return <div class="tool">{"› " + x.text}</div>;
    if (x.kind === "tool_end") return <div class="out">{x.text}</div>;
    if (x.kind === "validation")
      return (
        <pre class={/^exit 0 /.test(x.text) ? "pass" : "fail"}>{x.text}</pre>
      );
    if (x.kind === "error") return <p class="err">{x.text}</p>;
    return (
      <div class="st">
        {(x.n ? "Attempt " + x.n + " · " : "") +
          x.text +
          " · " +
          new Date(x.at).toLocaleTimeString()}
      </div>
    );
  }
  function startProgress(session, el, initialView = "updates") {
    const current = () => panelCard === session;
    el.className = "worker-conversation";
    el.replaceChildren(
      ...tradNodes(
        <p key="status" data-worker-status="1" aria-live="polite">
          Loading activity…
        </p>,
        <section
          key="validation"
          class="content-group"
          data-worker-validation="1"
        >
          <h3 key="h" />
          <pre
            key="p"
            class="check-output scroll-pane"
            tabindex="0"
            aria-label="Validation output"
          />
        </section>,
        <section key="brief" class="content-group">
          <h3 key="h">Task brief</h3>
          <pre
            key="p"
            class="check-output scroll-pane"
            tabindex="0"
            aria-label="Task brief"
            data-worker-brief="1"
          >
            Loading…
          </pre>
        </section>,
        <div
          key="switch"
          class="worker-view-switch"
          role="group"
          aria-label="Worker activity view"
        >
          <button
            key="u"
            type="button"
            data-worker-view="updates"
            aria-pressed="true"
          >
            Updates
          </button>
          <button
            key="t"
            type="button"
            data-worker-view="tools"
            aria-pressed="false"
          >
            Tools
          </button>
        </div>,
        <div
          key="updates"
          class="worker-updates scroll-pane"
          data-worker-updates="1"
          tabindex="0"
          aria-label="Worker updates"
        >
          <p class="mute" data-progress-placeholder="1">
            No updates yet.
          </p>
        </div>,
        <div key="tools" data-worker-tools="1">
          <div
            key="list"
            class="worker-tool-list scroll-pane"
            tabindex="0"
            aria-label="Worker tools"
          />
          <section key="diag" class="content-group" data-worker-diagnostics="1">
            <h3 key="h">Diagnostics</h3>
            <div
              key="p"
              class="scroll-pane"
              tabindex="0"
              aria-label="Diagnostics"
            />
          </section>
        </div>,
      ),
    );
    for (const part of el.querySelectorAll(
      "[data-worker-validation],[data-worker-tools],[data-worker-diagnostics]",
    ))
      part.hidden = true;
    const updates = el.querySelector("[data-worker-updates]"),
      tools = el.querySelector("[data-worker-tools]");
    const toolList = tools.querySelector(".worker-tool-list"),
      diagnostics = tools.querySelector("[data-worker-diagnostics]");
    const status = el.querySelector("[data-worker-status]"),
      verdict = el.querySelector("[data-worker-validation]");
    const updateToggle = el.querySelector('[data-worker-view="updates"]'),
      toolsToggle = el.querySelector('[data-worker-view="tools"]');
    el.addEventListener("click", (e) => {
      const selected =
        e.target.closest("[data-worker-view]")?.dataset.workerView;
      if (!selected) return;
      updates.hidden = selected !== "updates";
      tools.hidden = selected !== "tools";
      updateToggle.setAttribute("aria-pressed", String(!updates.hidden));
      toolsToggle.setAttribute("aria-pressed", String(!tools.hidden));
    });
    if (initialView === "tools") toolsToggle.click();
    fetch(session.taskUrl, { cache: "no-store" })
      .then((r) => {
        if (!r.ok) throw Error("Task brief unavailable");
        return r.json();
      })
      .then((d) => {
        if (current())
          el.querySelector("[data-worker-brief]").textContent =
            d.input || "No task brief recorded.";
      })
      .catch(() => {
        if (current())
          el.querySelector("[data-worker-brief]").textContent =
            "Task brief unavailable.";
      });
    const pending = new Map();
    let from = 0,
      updateText = null,
      toolCount = 0;
    function addDiagnostic(item) {
      diagnostics.hidden = false;
      diagnostics
        .querySelector(".scroll-pane")
        .append(...tradNodes(progressItem(item)));
    }
    function addTool(item) {
      const [legacyName, ...legacyArgs] = item.text.split(" ");
      const name = item.tool || legacyName,
        raw = item.input || legacyArgs.join(" ");
      let input = raw;
      try {
        input = JSON.parse(raw);
      } catch {}
      const title =
        (typeof input === "object" && input?.description) ||
        name.replaceAll("_", " ");
      const key = "w" + ++chatToolSeq;
      const row = document.createElement("button"),
        timing = document.createElement("small");
      row.type = "button";
      row.className = "worker-tool";
      row.dataset.readTool = key;
      timing.textContent = "Running";
      row.append(
        Object.assign(document.createElement("span"), { textContent: title }),
        timing,
      );
      toolList.prepend(row);
      toolsToggle.textContent = "Tools (" + ++toolCount + ")";
      const tool = {
        name: title,
        tool: name,
        input,
        startedAt: item.at,
        ok: null,
      };
      workerTools.set(key, tool);
      const id = item.callId || name,
        queue = pending.get(id) || [];
      queue.push({ tool, row, timing });
      pending.set(id, queue);
    }
    function finishTool(item) {
      const [label, ...out] = item.text.split(": ");
      const id = item.callId || item.tool || label.replace(/ failed$/, ""),
        queue = pending.get(id);
      const entry = queue?.shift();
      if (!entry) {
        addDiagnostic(item);
        return;
      }
      if (!queue.length) pending.delete(id);
      const { tool, row, timing } = entry;
      tool.result = out.join(": ");
      tool.ok =
        item.failed === undefined ? !label.endsWith(" failed") : !item.failed;
      tool.endedAt = item.at;
      tool.durationMs = Math.max(
        0,
        Date.parse(item.at) - Date.parse(tool.startedAt),
      );
      row.toggleAttribute("data-failed", !tool.ok);
      timing.textContent =
        (tool.ok ? "" : "Failed · ") + spanMs(tool.durationMs);
    }
    async function tick() {
      if (!current()) return;
      let d;
      try {
        const r = await fetch(session.taskUrl + "/progress?from=" + from, {
          cache: "no-store",
        });
        if (!r.ok) throw Error();
        d = await r.json();
      } catch {
        if (current() && !from)
          status.textContent = "Activity unavailable. Retrying…";
        if (current()) setTimeout(tick, 3000);
        return;
      }
      if (!current()) return;
      for (const item of d.items) {
        if (item.kind !== "text") {
          updateText = null;
          if (item.kind === "tool") addTool(item);
          else if (item.kind === "tool_end") finishTool(item);
          else if (item.kind !== "validation") addDiagnostic(item);
          continue;
        }
        if (!updateText) {
          updates.querySelector("[data-progress-placeholder]")?.remove();
          const row = document.createElement("article"),
            time = document.createElement("time");
          row.className = "worker-update";
          time.dateTime = item.at;
          time.textContent = new Date(item.at).toLocaleTimeString([], {
            hour: "numeric",
            minute: "2-digit",
          });
          updateText = document.createElement("p");
          row.append(time, updateText);
          updates.prepend(row);
        }
        updateText.textContent += item.text;
      }
      from = d.next;
      const attempt = d.task.attempts?.length || 0;
      const label =
        d.task.status === "failed" && d.task.recheck?.exit === 0
          ? "Worker attempt failed"
          : taskStatus(d.task);
      const nextStatus =
        label +
        (attempt > 1 && TASK_LIVE.includes(d.task.status)
          ? " · Attempt " + attempt + " of " + d.task.maxAttempts
          : "");
      if (status.textContent !== nextStatus) status.textContent = nextStatus;
      const check = d.task.recheck
        ? { validation: d.task.recheck, log: d.task.recheck.output }
        : d.attempts.filter((a) => a.validation).at(-1);
      verdict.hidden = !check;
      if (check) {
        verdict.querySelector("h3").textContent =
          (d.task.recheck ? "Recheck: " : "Last check: ") +
          checkLabel(check.validation.exit);
        verdict.querySelector("pre").textContent = check.log || "";
      }
      if (TASK_LIVE.includes(d.task.status) || d.task.status === "planned")
        setTimeout(tick, 1500);
    }
    tick();
  }
  // Owner 2 Dec ("when i open it are old again why there are many tabs with handoffs etc"): the card window has no
  // tabs. It shows the sentence, its state and its proof (files, pictures, commits); a worker's brief, live progress
  // and check when a worker task is on it; the question with its buttons when it waits on the owner. Nothing else.
  function checkLabel(exit) {
    return exit === 0 ? "Passed" : exit === 2 ? "Could not run" : "Failed";
  }
  function taskSectionNodes(task, ray = RAY) {
    const workerUrl =
      "/board/p/" +
      encodeURIComponent(ray) +
      "?worker=" +
      encodeURIComponent(task.id);
    return [
      <section key="task-validation" class="card-section">
        <div key="head" class="validation-heading">
          <h3 key="h">Validation</h3>
          <button key="b" type="button" data-task-rerun="1">
            Rerun validation
          </button>
        </div>
        <p key="notice" data-task-notice="1" aria-live="polite" />
        <div key="check" data-task-check="1" aria-live="polite">
          <p class="mute">Loading…</p>
        </div>
      </section>,
      <section key="task-worker" class="card-section">
        <div key="head" class="worker-heading">
          <h3 key="h" data-task-state="1">
            {String(task.role)}
          </h3>
          <a
            key="a"
            class="worker-link"
            href={workerUrl}
            data-worker-ray={ray}
            data-worker-chat={task.id}
            data-worker-title={task.title}
          >
            Worker activity
          </a>
        </div>
        <div key="outcome" data-task-outcome="1" />
      </section>,
      <section key="task-brief" class="card-section" data-task-brief="1" />,
    ];
  }
  // The brief stays hidden and Rerun disabled until the task's record has loaded.
  function armTaskSections() {
    const brief = pbody.querySelector("[data-task-brief]"),
      rerun = pbody.querySelector("[data-task-rerun]");
    if (brief) brief.hidden = true;
    if (rerun) rerun.disabled = true;
  }
  async function fillTask(session) {
    const check = pbody.querySelector("[data-task-check]");
    if (!check || session.taskLoading) return;
    session.taskLoading = true;
    try {
      const res = await fetch(session.taskUrl, { cache: "no-store" });
      if (!res.ok) throw Error("Task unavailable");
      const d = await res.json();
      if (panelCard !== session) return;
      const signature = JSON.stringify([
        d.task.status,
        d.task.recheck,
        d.attempts,
      ]);
      if (signature !== session.taskSignature) {
        session.taskSignature = signature;
        const attempt = d.attempts.at(-1);
        const recheck = d.task.recheck;
        const last = recheck
          ? { validation: recheck, log: recheck.output }
          : d.attempts.filter((a) => a.validation).at(-1);
        const button = pbody.querySelector("[data-task-rerun]");
        button.disabled =
          !P?.editEnabled ||
          !["done", "applied", "failed"].includes(d.task.status) ||
          !!session.rechecking;
        const passed = last?.validation.exit === 0;
        const state =
          {
            planned: "Queued",
            running: "Running",
            validating: "Checking",
            fixing: "Retrying",
            done: "Done",
            applied: "Applied",
            failed: "Failed",
          }[d.task.status] || d.task.status;
        const substate = session.c
          ? { validating: "Checking", fixing: "Retrying" }[d.task.status]
          : last && ["done", "applied", "failed"].includes(d.task.status)
            ? ""
            : state;
        pbody.querySelector("[data-task-state]").textContent =
          d.task.role + (substate ? " · " + substate : "");
        const badge = pbody.querySelector("[data-card-state]");
        if (badge) {
          const cardState = colOf(session.id, session.c, d.task);
          badge.className = "card-state " + cardState;
          badge.textContent = cardStateLabel(cardState);
          badge.hidden =
            !!last && (passed ? cardState === "done" : cardState === "failing");
        }
        pbody.querySelector("[data-task-outcome]").textContent =
          !recheck && attempt?.reply && attempt.reply !== "(no final text)"
            ? attempt.reply.trim()
            : "";
        tradInto(
          check,
          <>
            {d.task.checks ? (
              <p key="scope" class="validation-scope">
                <strong>
                  {last ? "What was checked" : "What the check will measure"}
                </strong>
                <br />
                {String(d.task.checks)}
              </p>
            ) : null}
            {last ? (
              <p
                key="state"
                class={"check-state " + (passed ? "pass" : "fail")}
              >
                {(recheck ? "Recheck: " : "") +
                  checkLabel(last.validation.exit) +
                  (!recheck && last.n > 1 ? " · attempt " + last.n : "")}
              </p>
            ) : (
              <p key="state" class="mute">
                No verdict yet.
              </p>
            )}
            {last?.log ? (
              <pre
                key="log"
                class="check-output validation-output"
                tabindex="0"
                aria-label="Validation output"
              >
                {last.log.trim()}
              </pre>
            ) : null}
          </>,
        );
        const brief = pbody.querySelector("[data-task-brief]");
        if (brief.hidden && (d.input || d.validate)) {
          brief.hidden = false;
          tradInto(
            brief,
            <>
              {d.input ? <h3 key="ih">Assignment</h3> : null}
              {d.input ? (
                <pre
                  key="i"
                  class="check-output scroll-pane"
                  tabindex="0"
                  aria-label="Assignment"
                >
                  {d.input}
                </pre>
              ) : null}
              {d.validate ? <h3 key="vh">Validation script</h3> : null}
              {d.validate ? (
                <pre
                  key="v"
                  class="check-output scroll-pane"
                  tabindex="0"
                  aria-label="Validation script"
                >
                  {d.validate}
                </pre>
              ) : null}
            </>,
          );
        }
      }
      if (!["done", "applied", "failed"].includes(d.task.status))
        setTimeout(() => {
          if (panelCard === session) fillTask(session);
        }, 3000);
    } catch (err) {
      if (panelCard === session) check.textContent = err.message;
    } finally {
      session.taskLoading = false;
    }
  }
  pbody.addEventListener("click", async (e) => {
    const button = e.target.closest("[data-task-rerun]");
    const session = panelCard;
    if (!button || button.disabled || !session?.taskUrl || session.rechecking)
      return;
    const notice = pbody.querySelector("[data-task-notice]");
    session.rechecking = true;
    button.disabled = true;
    notice.textContent = "";
    button.textContent = "Checking…";
    try {
      const response = await withPageToken(session.taskUrl + "/validate", "{}");
      const result = await response.json();
      if (!response.ok) throw Error(result.error || "Could not run the check");
      const task = P?.tasks?.find(
        (t) =>
          session.taskUrl ===
          "/api/rays/" +
            encodeURIComponent(RAY) +
            "/tasks/" +
            encodeURIComponent(t.id),
      );
      if (task) {
        task.recheck = result;
        render();
      }
      if (SHARED.workers) loadShared("workers");
      if (panelCard !== session) load(true);
    } catch (error) {
      if (panelCard === session) notice.textContent = error.message;
    } finally {
      session.rechecking = false;
      if (panelCard === session) {
        button.textContent = "Rerun validation";
        button.disabled = false;
        await fillTask(session);
      }
    }
  });
  function openTaskCard(task, ray) {
    const session = {
      taskUrl:
        "/api/rays/" +
        encodeURIComponent(ray || RAY) +
        "/tasks/" +
        encodeURIComponent(task.id),
    };
    beginPanel(session);
    panel.classList.toggle("card-modal", true);
    panelRender(
      <article class="pcard card-detail">
        <header key="head">
          <h2>{String(task.title)}</h2>
        </header>
        {taskSectionNodes(task, ray || RAY)}
      </article>,
    );
    armTaskSections();
    showPanel();
    void fillTask(session);
  }
  // Proof: the files, pictures, commits and pages the card's proof names, plus each applied handoff's commit.
  function cardProofNodes(c) {
    const tabs = (
      c.modalTabs ||
      (c.proofLinks || []).map((l) => ({
        ...l,
        kind: l.label.startsWith("commit ") ? "diff" : "file",
        label: fileLabel(l),
      }))
    ).filter(
      (t) =>
        t.kind !== "card" &&
        t.kind !== "check" &&
        t.kind !== "diff" &&
        !t.href?.startsWith("/board/diff"),
    );
    const pictures = tabs.filter(
      (t) => t.kind === "file" && t.preview === "image" && t.href,
    );
    const links = tabs
      .filter((t) => !pictures.includes(t))
      .map((t) =>
        t.href ? (
          <a
            href={scopedProofHref(t.href)}
            target="_blank"
            rel="noopener"
            title={t.path || t.href}
          >
            {String(t.label)}
          </a>
        ) : (
          <span title={t.path || ""}>{String(t.label)}</span>
        ),
      );
    const entries = c.proofs?.length ? c.proofs : c.proof ? [c.proof] : [];
    const latest = entries.at(-1),
      earlier = entries.slice(0, -1).reverse();
    return [
      latest ? <p class="card-proof-text">{String(latest)}</p> : null,
      earlier.length ? (
        <div>
          <h4>{"Earlier evidence (" + earlier.length + ")"}</h4>
          <div class="scroll-pane" tabindex="0" aria-label="Earlier evidence">
            {earlier.map((text) => (
              <p class="card-proof-text">{String(text)}</p>
            ))}
          </div>
        </div>
      ) : null,
      links.length ? <div class="card-files">{links}</div> : null,
      ...pictures.map((t) => (
        <a
          class="pview"
          href={scopedProofHref(t.href)}
          target="_blank"
          rel="noopener"
        >
          <img
            loading="lazy"
            src={scopedProofHref(t.href)}
            alt={String(t.label)}
          />
        </a>
      )),
    ].filter(Boolean);
  }
  const cardStateLabel = (state) =>
    ({
      planned: "Not checked yet",
      running: "Running",
      done: "Passing",
      failing: "Failing",
      waiting: "Waiting on you",
    })[state] || state;
  function openCard(id, i) {
    const r = P?.results.find((x) => x.id === id),
      c = r && r.cards.find((x) => x.index === i);
    if (!c) return;
    const task = linkedTask(c),
      state = colOf(r.id, c, task);
    const previous = linkedTasks(c).filter(
      (candidate) => candidate.id !== task?.id,
    );
    const acceptance = (c.acceptance || "")
      .split(String.fromCharCode(10))
      .filter(Boolean);
    const needsVerification =
      acceptance.length && c.proof && !task && state === "planned";
    const criteria = acceptance.length ? (
      <section key="criteria" class="card-section card-acceptance">
        <h3>What counts as passing</h3>
        <ul>
          {acceptance.map((line) => (
            <li>{line}</li>
          ))}
        </ul>
        {!task && state !== "done" ? (
          <p class="mute">No check has verified these criteria yet.</p>
        ) : null}
      </section>
    ) : null;
    const earlierTasks = !previous.length ? null : (
      <section key="earlier" class="card-section task-history">
        <h3>{"Earlier tasks (" + previous.length + ")"}</h3>
        <div class="scroll-pane" tabindex="0" aria-label="Earlier tasks">
          {previous.map((t) => (
            <a
              data-worker-chat={t.id}
              data-worker-title={t.title}
              href={
                "/board/p/" +
                encodeURIComponent(RAY) +
                "?worker=" +
                encodeURIComponent(t.id)
              }
            >
              {String(t.title)}
            </a>
          ))}
        </div>
      </section>
    );
    const session = {
      id,
      i,
      c,
      taskUrl: task
        ? "/api/rays/" +
          encodeURIComponent(RAY) +
          "/tasks/" +
          encodeURIComponent(task.id)
        : null,
    };
    beginPanel(session);
    panel.classList.toggle("card-modal", true);
    const norm = String(c.text || "")
      .trim()
      .replace(/^\*\s*/, "")
      .replace(/\s*\([^()]*\)\s*$/, "")
      .trim();
    const handoff = (P.cardHandoffs || []).find((x) => x.card === norm);
    const proof = cardProofNodes(c);
    const hasDecision = !!(c.decision || c.decisionItem);
    const decision = (key) => (
      <section key={key} class="card-section">
        {decisionNode(c)}
        {decisionSharingNode(c)}
      </section>
    );
    const pendingChoice =
      hasDecision && (!c.decisionItem || decisionOpen(c.decisionItem));
    panelRender(
      <article class="pcard card-detail">
        <header key="head">
          <div class="card-result">{String(r.title)}</div>
          <h2>{String(norm || c.text)}</h2>
          <span data-card-state="1" class={"card-state " + state}>
            {needsVerification
              ? "Needs verification"
              : String(cardStateLabel(state))}
          </span>
          {handoff?.chip ? " " : null}
          {handoff?.chip ? (
            <span class="card-state">{String(handoff.chip)}</span>
          ) : null}
        </header>
        {criteria}
        {pendingChoice ? decision("choice") : null}
        {!task && c.cause?.kind === "failed" && c.cause.reason ? (
          <section key="cause" class="card-section">
            <p>{String(c.cause.reason)}</p>
          </section>
        ) : null}
        {proof.length ? (
          <section key="proof" class="card-section">
            <h3>
              {acceptance.length && !task && state !== "done"
                ? "Previous evidence"
                : "Evidence"}
            </h3>
            {proof}
          </section>
        ) : null}
        {task ? taskSectionNodes(task) : null}
        {hasDecision && !pendingChoice ? decision("decided") : null}
        {earlierTasks}
        {P.editEnabled && !newChatButton.hidden ? (
          <div key="chats" class="card-chat-actions">
            <div data-card-chats="1" />
            <button type="button" data-card-new-chat="1">
              New chat for this card
            </button>
          </div>
        ) : null}
      </article>,
    );
    if (task) armTaskSections();
    pbody
      .querySelector("[data-card-new-chat]")
      ?.addEventListener("click", () =>
        showNewChat({ result: id, index: i, title: c.text }),
      );
    if (pendingChoice && c.decision && !decisionLocked(c))
      assignPicker(
        pbody.querySelector(".pcard"),
        RAY,
        c.decision,
        () => DECISION_TOKEN,
      );
    loadDecisionSharing(c);
    drawCardChats();
    showPanel();
    if (TASK_BOARD && typeof history !== "undefined")
      history.replaceState(
        { ...history.state, boardModal: true },
        "",
        "#card=" + id + "." + i,
      );
    if (task) void fillTask(session);
  }
  async function hydrateJob(el, recovered = false) {
    try {
      const response = await fetch(
        (el.dataset.ray
          ? "/api/board/project/" + encodeURIComponent(el.dataset.ray)
          : API) +
          "/job/" +
          encodeURIComponent(el.dataset.job),
        { cache: "no-store" },
      );
      if (!response.ok) throw Error("Request details unavailable");
      const t = await response.json();
      if (!el.isConnected) return;
      const patchText = (selector, value) => {
        const node = el.querySelector(selector),
          top = node.scrollTop;
        if (node.textContent !== value) node.textContent = value;
        node.scrollTop = top;
      };
      patchText(".req", t.prompt || "No recorded request");
      patchText(".rep", t.reply || "No recorded reply");
      const base = (a) =>
        String(typeof a === "string" ? a : a?.name || a?.path || "")
          .split(String.fromCharCode(92))
          .join("/")
          .split("/")
          .pop();
      tradInto(
        el.querySelector(".attachments"),
        t.attachments?.length ? (
          <>
            <div key="lbl" class="lbl">
              Sent with the request
            </div>
            <ul key="list" class="flist">
              {t.attachments.map((a, i) => (
                <li key={"a" + i}>{base(a)}</li>
              ))}
            </ul>
          </>
        ) : null,
      );
      const isImg = (f) =>
        /[.](png|jpe?g|gif|webp|svg)$/i.test(
          decodeURIComponent(f.href) + " " + (f.label || ""),
        ) && f.href.includes("/board/doc-asset");
      tradInto(
        el.querySelector(".artifacts"),
        t.files?.length ? (
          <>
            <div key="lbl" class="lbl">
              Returned files
            </div>
            <ul key="list" class="flist">
              {t.files.map((f, i) => (
                <li key={"f" + i}>
                  {linkNode(f)}
                  {isImg(f) ? (
                    <a
                      class="thumb"
                      href={f.href}
                      target="_blank"
                      rel="noopener"
                    >
                      <img loading="lazy" src={f.href} alt="" />
                    </a>
                  ) : null}
                </li>
              ))}
            </ul>
          </>
        ) : null,
      );
      if (t.appliedCommit && (recovered || !el.querySelector(".diff a"))) {
        const url =
          "/board/diff?ray=" +
          encodeURIComponent(RAY) +
          "&hash=" +
          encodeURIComponent(t.appliedCommit);
        // The header line already links the applied commit; don't repeat it.
        tradInto(
          el.querySelector(".diff"),
          /Applied commit/.test(el.querySelector(".links")?.textContent || "")
            ? null
            : linkNode({
                href: url,
                label: "Applied commit " + t.appliedCommit.slice(0, 7),
              }),
        );
      } else if (t.overlayLink && (recovered || !el.querySelector(".diff a")))
        tradInto(el.querySelector(".diff"), diffFrameNode(t.overlayLink));
    } catch (err) {
      if (el.isConnected)
        el.querySelector(".artifacts").textContent = err.message;
    }
  }
  pbody.addEventListener("click", (e) => {
    const d = e.target.closest && e.target.closest("button[data-dismiss]");
    if (!d) return;
    const form = d.closest("form");
    if (!form) return;
    form.dataset.dismiss = "1";
    form.noValidate = true; // a dismissal needs no text (owner 27 Nov)
    form.dispatchEvent(
      new Event("submit", { cancelable: true, bubbles: true }),
    );
  });
  function saveCardQuestionnaire(e) {
    const field = e.target.closest?.("#card-decision-form fieldset");
    if (field) {
      const custom = field.querySelector("textarea[data-custom-answer]"),
        own = field.querySelector("[data-custom-choice]");
      if (custom && e.target === custom && custom.value.trim()) {
        if (own) own.checked = true;
        else {
          const chosen = field.querySelector("input:checked");
          if (chosen) chosen.checked = false;
        }
      } else if (e.target === own && own.checked && e.type === "change") {
        field.querySelector("textarea")?.focus();
      } else if (
        custom &&
        e.target.type === "radio" &&
        e.target.value &&
        e.target.checked
      )
        custom.value = "";
    }
    const form = e.target.closest?.("form[data-questionnaire]");
    if (!form) return;
    const r = P?.results.find((r) => r.id === panelCard?.id),
      c = panelCard?.c || r?.cards.find((c) => c.index === panelCard?.i);
    if (!form.dataset.change && c?.decisionItem?.decision)
      saveQuestionnaireDraft(
        c.decisionRay || RAY,
        c.decision,
        c.decisionItem.decision,
        form,
      );
  }
  pbody.addEventListener("click", (e) => {
    const button = e.target.closest?.("[data-dictate-answer]");
    if (!button) return;
    const box = button.closest(".dictation-field"),
      field = box.querySelector("textarea");
    dictation.toggle({
      field,
      button,
      status: box.querySelector(".dictation-status"),
      idle: "Dictate answer",
      full: "",
    });
  });
  pbody.addEventListener("input", saveCardQuestionnaire);
  pbody.addEventListener("change", saveCardQuestionnaire);
  for (const type of ["input", "change"])
    pbody.addEventListener(type, (e) => {
      const form = e.target.closest?.("#card-decision-form");
      if (form) {
        growAnswerField(e.target);
        checkAnswerLength(form);
      }
    });
  pbody.addEventListener("click", (e) => {
    const button = e.target.closest?.(
      "[data-change-answer], [data-cancel-change]",
    );
    if (!button) return;
    const r = P?.results.find((r) => r.id === panelCard?.id),
      c = panelCard?.c || r?.cards.find((c) => c.index === panelCard?.i);
    if (c?.decisionItem)
      drawDecisionSection(
        button.closest(".card-decision"),
        c,
        button.hasAttribute("data-change-answer"),
      );
  });
  // A chosen option clears when clicked again, where a note alone is also an answer.
  pbody.addEventListener("pointerdown", (e) => {
    const i = e.target
      .closest?.(".question-option")
      ?.querySelector("input[type=radio]");
    if (i) i.dataset.was = i.checked ? "1" : "";
  });
  pbody.addEventListener("click", (e) => {
    const i = e.target.closest?.(".question-option input[type=radio]");
    if (
      !i ||
      i.dataset.was !== "1" ||
      !i.closest("fieldset")?.querySelector("textarea")
    )
      return;
    i.checked = false;
    i.dataset.was = "";
    saveCardQuestionnaire({ target: i });
  });
  pbody.addEventListener("submit", async (e) => {
    if (e.target.id !== "card-decision-form") return;
    e.preventDefault();
    const form = e.target,
      button =
        form.querySelector("button[type=submit]") ||
        form.querySelector("button"),
      output = form.querySelector("output:not(.dictation-status)");
    // Submitted while speaking: the last words belong to the answer.
    if (
      !form.dataset.dismiss &&
      form.contains(dictation.target()?.field ?? null)
    ) {
      if (form.dataset.finishing) return;
      form.dataset.finishing = "1";
      const whole = await dictation.finish();
      delete form.dataset.finishing;
      if (whole && form.isConnected) form.requestSubmit();
      return;
    }
    const dismissed = !!form.dataset.dismiss,
      change = !!form.dataset.change;
    delete form.dataset.dismiss;
    form.noValidate = false; // a dismissal that failed must not turn the next answer into one
    const r = P?.results.find((r) => r.id === panelCard?.id),
      c = panelCard?.c || r?.cards.find((c) => c.index === panelCard?.i);
    if (decisionLocked(c) || !c?.decisionItem || form.dataset.sending) return;
    if (!dismissed && checkAnswerLength(form)) return;
    cancelAnswerDictation();
    const data = new FormData(form),
      ray = c.decisionRay || RAY;
    form.dataset.sending = "1";
    button.disabled = true;
    output.textContent = "";
    try {
      const payload = JSON.stringify({
        ray,
        id: c.decision,
        ...(change ? { change: true } : {}),
        ...(form.dataset.questionnaire
          ? {
              answers: form.dataset.retry
                ? c.decisionItem.answer.answers
                : questionnaireAnswers(c.decisionItem.decision, form),
            }
          : {
              key: dismissed ? "dismissed" : data.get("key") || "",
              note: dismissed ? "" : data.get("note") || "",
            }),
      });
      const response = await withPageToken(
        "/api/decisions/answer",
        payload,
      ).catch(() => {
        throw Error(
          "The board did not answer. Your text is still here; try again.",
        );
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || !result.answer)
        throw Error(
          result.error ||
            "The answer was not saved (" +
              response.status +
              "). Your text is still here; try again.",
        );
      if (form.dataset.questionnaire) clearQuestionnaireDraft(ray, c.decision);
      c.decisionItem.answer = result.answer;
      c.decisionItem.state = "answered";
      // A first answer comes back without an error only once it is applied too.
      if (!change) c.decisionItem.applicationPending = false;
      const inboxItem =
        ray === RAY && P?.decisionInbox?.find((x) => x.id === c.decision);
      if (inboxItem) Object.assign(inboxItem, c.decisionItem);
      drawDecisionCount();
      if (change && form.isConnected)
        drawDecisionSection(form.closest(".card-decision"), c);
      refreshBoardActivity();
      document.dispatchEvent(new Event("decision-answered"));
      // Owner 1 Dec "pressed submit and now what, modal didn't even close": the window closes and the chat shows the
      // answer waiting for the session's next turn. A changed answer stays open, showing the new one and the earlier ones.
      // Owner 1 Jan: an answer never reloads the page. Workspace setup opens its next questions in the same window.
      if (!change && (panelCard?.c === c || (r && panelCard?.id === r.id))) {
        if (result.next && !c.fromChat) void openDecision(ray, result.next);
        else closePanel();
      }
      if (typeof chatStatus !== "undefined" && chatStatus)
        chatStatus.textContent = dismissed
          ? "Dismissed"
          : !change
            ? "Answer saved"
            : result.saved
              ? "Answer changed"
              : "Answer not changed";
      if (typeof loadChat === "function") {
        loadChat();
        setTimeout(() => loadChat(), 1500);
      }
    } catch (err) {
      output.textContent = err.message;
    } finally {
      delete form.dataset.sending;
      button.disabled = !!form.dataset.over;
    }
  });
  // Conversation links open in the Chrome profile signed in to ChatGPT when this machine sets one; else a normal tab.
  pbody.addEventListener("click", async (e) => {
    const a = e.target.closest("a.chat-link");
    if (!a || e.ctrlKey || e.metaKey) return;
    e.preventDefault();
    const r = await fetch("/api/open-chat", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ url: a.href }),
    }).catch(() => null);
    if (!r || !r.ok) window.open(a.href, "_blank", "noopener");
  });
  pbody.addEventListener("click", async (e) => {
    const button = e.target.closest(".rescue");
    if (!button) return;
    const el = button.closest(".job"),
      status = el.querySelector(".rescue-status");
    button.disabled = true;
    status.textContent = "Recovering…";
    try {
      const result = await post(
        "/api/rays/" +
          encodeURIComponent(el.dataset.ray || RAY) +
          "/jobs/" +
          encodeURIComponent(el.dataset.job) +
          "/rescue",
        {},
      );
      status.textContent = result.message;
      await hydrateJob(el, true);
    } catch (err) {
      status.textContent = err.message;
    } finally {
      button.disabled = false;
    }
  });
  // One history entry per modal session; opening another item replaces its content.
  function beginPanel(card) {
    document.querySelectorAll("dialog[open]").forEach((d) => d.close());
    ++docRequest;
    panelCard = card;
    panel.classList.toggle("wide", false);
    panel.classList.toggle("card-modal", false);
    if (typeof history !== "undefined" && cardHash())
      history.replaceState(
        { ...history.state },
        "",
        location.pathname + location.search,
      );
    if (typeof history !== "undefined" && !history.state?.boardModal)
      history.pushState({ ...history.state, boardModal: true }, "");
  }
  // Owner 31 Dec: the workspace's page has its right side free. Documents, decisions and the details of a change stand there, beside
  // the page. A project has its history there and a branch its chat, so on them, and on a narrow screen, they open in the window
  // over the page.
  let dockWanted = false,
    panelFull = false;
  const expandButton = document.createElement("button");
  const dockFits = () =>
    ONE_CHAT &&
    workspaceView &&
    VIEW === "project" &&
    !itemOpen() &&
    !personalOpen &&
    !agentWide &&
    branchWide();
  function paintDock() {
    const on = !panel.hidden && dockWanted && dockFits(),
      full = on && panelFull;
    document.body.classList.toggle("docked", on && !full);
    document.body.classList.toggle("docked-full", full);
    workspaceLayout.classList.toggle("panel-beside", on && !full);
    pveil.hidden = panel.hidden || on;
    panel.setAttribute("aria-modal", String(!on));
    expandButton.hidden = !on;
    expandButton.textContent = full ? "Beside the page" : "Expand";
    if (!on) return;
    const box = workspaceLayout.getBoundingClientRect(),
      width = full
        ? box.width
        : parseFloat(getComputedStyle(workspaceLayout).paddingRight),
      top = full
        ? workspaceLayout.querySelector(".project-top").getBoundingClientRect()
            .bottom
        : box.top;
    for (const [name, px] of Object.entries({
      left: box.right - width,
      page: box.left,
      top,
      width,
    }))
      document.body.style.setProperty("--dock-" + name, px + "px");
  }
  /** A document fills the page under an address of its own. One of a project has such a page already, with its agent's log. */
  function expandPanel() {
    const ref =
        panelCard?.source || (panelCard?.doc ? "doc:" + panelCard.doc : ""),
      [, project, file] = /^repo:([^/]+)[/](.+)$/.exec(ref) || [],
      item = "document:" + file;
    if (
      file &&
      !panelCard.editing &&
      !panelFull &&
      itemsOfProject(project).some((one) => one.id === item)
    )
      return openPlace(
        { ray: RAY, project, card: "", item },
        { pane: "overview" },
      );
    panelFull = !panelFull;
    const url = new URL(location.href);
    for (const [key, value] of [
      ["doc", ref],
      ["page", ref && "1"],
    ])
      if (panelFull && value) url.searchParams.set(key, value);
      else url.searchParams.delete(key);
    history.replaceState(history.state, "", url);
    paintDock();
  }
  expandButton.type = "button";
  expandButton.id = "pexpand";
  expandButton.hidden = true;
  expandButton.onclick = expandPanel;
  /** The page beside an open document can be used, so what it opens never drops unsaved words without asking. */
  function dropsEdits() {
    const text = pbody.querySelector(".document-edit textarea");
    if (
      panel.hidden ||
      !text ||
      text.disabled ||
      text.value === text.defaultValue.replace(/\r\n?/g, "\n")
    )
      return true;
    if (!confirm("Close this document without saving your changes?"))
      return false;
    // The following navigation can pass through more than one guard.
    text.defaultValue = text.value;
    return true;
  }
  function markOpenRecord() {
    if (!workspaceView) return;
    const grid = rpm.querySelector(".workspace-records");
    if (!grid) return;
    grid.querySelector("[aria-current]")?.removeAttribute("aria-current");
    if (panel.hidden) return;
    const decision = panelCard?.c?.decision || panelCard?.decisionLoading;
    const ref = panelCard?.source || (panelCard?.doc && "doc:" + panelCard.doc);
    if (decision && (panelCard.c?.decisionRay || RAY) === RAY)
      grid
        .querySelector(`[data-overview-decision="${CSS.escape(decision)}"]`)
        ?.setAttribute("aria-current", "true");
    else if (ref)
      grid
        .querySelector(`[data-overview-document="${CSS.escape(ref)}"]`)
        ?.setAttribute("aria-current", "true");
  }
  function showPanel(dock = false) {
    panel.hidden = false;
    markOpenRecord();
    dockWanted = dock;
    if (!dock) panelFull = false;
    paintDock();
    discussButton.hidden = !canTalk();
    panel.scrollTop = 0;
    prepareAnswerForm();
  }
  // A part of a window drawn by the renderer; what was there before is dropped on its first draw.
  function tradInto(el, vnode) {
    if (!el) return;
    if (!el.tradOwned) {
      el.replaceChildren();
      el.tradOwned = true;
    }
    tradRender(vnode, el);
  }
  // Owner 10 Dec: a window's content is drawn with the TradJS renderer and then placed in the window as it is.
  function panelRender(vnode) {
    cancelAnswerDictation();
    const host = document.createElement("div");
    tradRender(vnode, host);
    pbody.replaceChildren(...host.childNodes);
  }
  // Nodes drawn by the renderer, handed over to be placed by the caller (a form's fields, a row of buttons).
  function tradNodes(...vnodes) {
    const host = document.createElement("div");
    tradRender(<div>{vnodes.filter(Boolean)}</div>, host);
    return [...host.firstElementChild.childNodes];
  }
  // What a list of drawn nodes says, to tell whether a part of the page needs drawing again.
  function nodesSignature(nodes) {
    const serializer = new XMLSerializer();
    return nodes
      .map((node) =>
        node.nodeType === 1
          ? serializer.serializeToString(node)
          : node.textContent,
      )
      .join("");
  }
  function panelDocNode(title) {
    return (
      <div class="pcard">
        <h2 key="title">{String(title ?? "")}</h2>
        <div key="doc" class="board-document">
          Loading…
        </div>
      </div>
    );
  }
  function tableNode(key, head, rows) {
    return (
      <table key={key}>
        <tbody key="body">
          <tr key="head">
            {head.map((text, i) => (
              <th key={"h" + i}>{text}</th>
            ))}
          </tr>
          {rows.map((row, i) => (
            <tr key={"r" + i} class={row.miss ? "miss" : undefined}>
              {row.cells.map((cell, j) => (
                <td key={"c" + j}>{String(cell ?? "")}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    );
  }
  function panelNoteNode(title, text, kind) {
    return (
      <div class={"pcard " + (kind || "trace")}>
        <h2 key="title">{title}</h2>
        <p key="note" class="mute">
          {text}
        </p>
      </div>
    );
  }
  // Owner 27 Nov: see the context the session sends with every call, and what it costs; from the usage proxy's records.
  const kTok = (n) =>
    n >= 1e6
      ? (n / 1e6).toFixed(1) + "M"
      : n >= 1e3
        ? Math.round(n / 1e3) + "k"
        : String(n);
  const usd = (n) => "$" + (n >= 10 ? n.toFixed(0) : n.toFixed(2));
  const WHY = {
    normal_growth: "only the new messages were new",
    ttl_expired: "cache expired (idle over an hour)",
    system_changed: "instructions changed (rules, tools or memory)",
    history_rewritten: "earlier messages changed",
    model_changed: "model changed",
    first_call: "first call of the session",
  };
  function usageTabsNode(start) {
    return (
      <div key="tabs" class="card-tabs ctx-tabs">
        <button
          key="now"
          type="button"
          aria-selected={start ? undefined : "true"}
          data-ctx-now={start ? "1" : undefined}
        >
          Now
        </button>
        <button
          key="start"
          type="button"
          aria-selected={start ? "true" : undefined}
          data-start-ctx={start ? undefined : "1"}
        >
          At start
        </button>
      </div>
    );
  }
  async function usageModal(kind) {
    const request = { usage: kind };
    const note = (text) =>
      panelRender(
        <div class="pcard usage">
          <p key="note">{text}</p>
        </div>,
      );
    beginPanel(request);
    note("Loading…");
    showPanel();
    let u;
    try {
      u = await (
        await fetch("/api/rays/" + encodeURIComponent(RAY) + "/usage", {
          cache: "no-store",
        })
      ).json();
    } catch {
      u = null;
    }
    if (panelCard !== request) return;
    if (!u || u.error) {
      note("No usage records" + (u?.error ? ": " + u.error : ""));
      return;
    }
    if (kind === "context") {
      const l = u.last;
      if (!l) {
        note("No calls recorded for the live session.");
        return;
      }
      const total = l.sysChars + l.toolsChars + l.msgsChars || 1;
      const part = (key, n, c) => (
        <i
          key={key}
          style={
            "width:" + ((100 * n) / total).toFixed(1) + "%;background:" + c
          }
        />
      );
      panelRender(
        <div class="pcard usage" data-view="now">
          {usageTabsNode(false)}
          <h2 key="title">Context</h2>
          <div key="big" class="big">
            {kTok(l.contextTokens) + " tokens"}
          </div>
          <p key="about">
            {"sent with every call · " +
              l.msgCount +
              " messages · " +
              l.toolCount +
              " tools · " +
              l.model}
          </p>
          <div key="bar" class="ctxbar">
            {part("sys", l.sysChars, "var(--busy)")}
            {part("tools", l.toolsChars, "var(--mute)")}
            {part("msgs", l.msgsChars, "var(--done)")}
          </div>
          {tableNode(
            "parts",
            ["Part", "Characters", "Share"],
            [
              ["Instructions", l.sysChars],
              ["Tools", l.toolsChars],
              ["Conversation", l.msgsChars],
            ].map(([n, c]) => ({
              cells: [n, kTok(c), ((100 * c) / total).toFixed(0) + "%"],
            })),
          )}
          <h3 key="calls">Last calls</h3>
          {tableNode(
            "last",
            ["Time", "From cache", "Written", "Why", "Cost"],
            u.calls.slice(0, 15).map((c) => ({
              miss: !!c.reason && c.reason !== "normal_growth",
              cells: [
                new Date(c.at).toLocaleTimeString([], {
                  hour: "2-digit",
                  minute: "2-digit",
                }),
                kTok(c.cacheRead),
                kTok(c.cacheWrite + c.uncached),
                WHY[c.reason] || c.reason,
                usd(c.usd),
              ],
            })),
          )}
        </div>,
      );
    } else {
      const s = u.session24h,
        r = u.ray24h;
      panelRender(
        <div class="pcard usage">
          <h2 key="title">Spend, last 24 hours</h2>
          <div key="big" class="big">
            {usd(r.usd)}
          </div>
          <p key="about">
            {r.calls +
              " calls for this project at API prices · this session " +
              usd(s.usd) +
              " in " +
              s.calls +
              " calls"}
          </p>
          {tableNode(
            "session",
            ["", "This session"],
            [
              { cells: ["Read from cache", kTok(s.cacheRead) + " tokens"] },
              { cells: ["Written to cache", kTok(s.cacheWrite) + " tokens"] },
            ],
          )}
          <h3 key="misses">Cache misses, whole project</h3>
          {u.misses.length ? (
            tableNode(
              "missed",
              ["Why", "Calls", "Tokens rebuilt"],
              u.misses.map((m) => ({
                cells: [WHY[m.reason] || m.reason, m.calls, kTok(m.wasted)],
              })),
            )
          ) : (
            <p key="none">None.</p>
          )}
        </div>,
      );
    }
  }
  // Owner 28 Nov: the exact context the session started with, and the tools it has.
  document.addEventListener("click", async (e) => {
    const b = e.target.closest && e.target.closest("[data-start-ctx]");
    if (!b) return;
    if (!pbody.querySelector(".usage")) return;
    const request = panelCard;
    const draw = (...children) => {
      if (panelCard === request)
        panelRender(
          <div class="pcard usage">
            {usageTabsNode(true)}
            {children}
          </div>,
        );
    };
    draw(<p key="note">Loading…</p>);
    let c;
    try {
      c = await (
        await fetch("/api/rays/" + encodeURIComponent(RAY) + "/start-context", {
          cache: "no-store",
        })
      ).json();
    } catch {
      c = null;
    }
    if (!c || c.error || !c.at) {
      draw(<p key="note">The start of this session is not in the records.</p>);
      return;
    }
    draw(
      <h2 key="title">At start</h2>,
      <p key="when">{new Date(c.at).toLocaleString() + " · " + c.model}</p>,
      <h3 key="tools">{"Tools (" + c.tools.length + ")"}</h3>,
      <p key="names">
        {c.tools.flatMap((t, i) => [
          i ? " " : null,
          <code key={"tool:" + i} title={t.description}>
            {t.name}
          </code>,
        ])}
      </p>,
      c.system.map((t, i) =>
        tracePayloadNode(
          "system:" + i,
          "Instructions " + (i + 1) + " · " + t.length + " characters",
          t,
        ),
      ),
      tracePayloadNode("first", "First message", c.firstMessage),
    );
  });
  document.addEventListener("click", (e) => {
    if (e.target.closest && e.target.closest("[data-ctx-now]"))
      usageModal("context");
  });
  // Owner 1 Dec: on a harness project, Context shows exactly what the model reads each turn, section by section.
  async function harnessContext() {
    const session = { usage: "harness-context" };
    beginPanel(session);
    const draw = (...children) =>
      panelRender(
        <article class="pcard planner-context">
          <h2 key="title">What the agent can see</h2>
          {children}
        </article>,
      );
    draw(
      <p key="note" class="mute">
        Loading…
      </p>,
    );
    showPanel();
    let d;
    try {
      const response = await fetch(
        "/api/rays/" + encodeURIComponent(RAY) + "/harness-context",
        { cache: "no-store" },
      );
      if (response.ok) d = await response.json();
      else if (response.status === 404 && panelCard === session)
        return usageModal("context");
    } catch {}
    if (panelCard !== session) return;
    if (!d) {
      draw(
        <p key="note" class="mute">
          The agent's context is unavailable. Reopen it to retry.
        </p>,
      );
      return;
    }
    const sources = [
      [
        "This board",
        "The project goal, cards, acceptance criteria, and recorded evidence.",
        "GOALS.md",
      ],
      [
        "Your input",
        "New messages and decisions awaiting an answer.",
        "Next message",
      ],
      [
        "Worker progress",
        "Task status and validation results. The planner can open the detailed logs when needed.",
        "Worker tasks",
      ],
      [
        "Project notes",
        "The project README, the latest resume note, and the status saved from earlier turns.",
        "README.md",
      ],
    ].filter(([, , title]) =>
      d.sections.some((section) => section.title === title),
    );
    const automation = P?.editEnabled && activity?.state === "idle";
    draw(
      <p key="note" class="mute">
        A snapshot for its next turn. Open Details on a reply to inspect that
        past turn.
      </p>,
      <dl key="summary" class="context-summary">
        {sources.map(([title, explanation]) => (
          <div key={title}>
            <dt key="title">{title}</dt>
            <dd key="about">{explanation}</dd>
          </div>
        ))}
      </dl>,
      <section key="technical" class="context-technical">
        <h3 key="title">Prompt details and usage</h3>
        {Number.isSafeInteger(lastUsage?.todayTokens) ? (
          <p key="usage">
            {fmtN(lastUsage.todayTokens) +
              " tokens across agent turns today (UTC), including cached input."}
          </p>
        ) : null}
        {d.sections.map((section, i) =>
          tracePayloadNode("section:" + i, section.title, section.text),
        )}
      </section>,
      automation ? (
        <button key="automation" type="button" data-context-automation="1">
          {activity.paused ? "Resume automatic work" : "Pause automatic work"}
        </button>
      ) : null,
      automation ? (
        <output key="status" data-automation-status="1" aria-live="polite" />
      ) : null,
    );
  }

  document.addEventListener("board-layer-replaced", () => {
    if (panelCard) {
      if (typeof history !== "undefined" && cardHash())
        history.replaceState(
          { ...history.state },
          "",
          location.pathname + location.search,
        );
      hidePanel();
    } else ++docRequest;
  });
  function hidePanel() {
    cancelAnswerDictation();
    ++docRequest;
    panel.classList.toggle("wide", false);
    panel.classList.toggle("card-modal", false);
    panel.hidden = true;
    document.body.classList.remove("beside");
    markOpenRecord();
    dockWanted = panelFull = false;
    paintDock();
    panelCard = null;
    pbody.replaceChildren();
    load(true);
  }
  function closePanel() {
    if (panel.hidden || !dropsEdits()) return;
    if (typeof history !== "undefined" && history.state?.boardModal)
      history.back();
    else hidePanel();
  }
  if (typeof window !== "undefined" && typeof history !== "undefined") {
    // Reloading a modal history entry must not leave an invisible modal entry behind.
    if (history.state?.boardModal)
      history.replaceState({ ...history.state, boardModal: false }, "");
    window.addEventListener("popstate", () => {
      const wanted = cardHash();
      if (
        wanted &&
        P?.results.some(
          (r) =>
            r.id === wanted.id && r.cards.some((c) => c.index === wanted.i),
        )
      ) {
        if (!(
          panelCard?.c &&
          panelCard.id === wanted.id &&
          panelCard.i === wanted.i
        ))
          openCard(wanted.id, wanted.i);
      } else if (!panel.hidden) {
        if (!dropsEdits()) {
          history.pushState({ ...history.state, boardModal: true }, "");
          return;
        }
        hidePanel();
        // A closed document does not come back with a reload.
        const url = new URL(location.href);
        if (url.searchParams.has("doc")) {
          for (const key of ["doc", "page", "line", "editDoc"])
            url.searchParams.delete(key);
          history.replaceState(history.state, "", url);
        }
      }
    });
  }
  document.getElementById("pclose").onclick = closePanel;
  const pveil = document.getElementById("pveil");
  pveil.onclick = closePanel;
  // Owner 10 Dec: every window closes on a click outside it. A window that is busy saving keeps itself open through its cancel handler.
  let dialogPress = null;
  document.addEventListener("mousedown", (e) => {
    dialogPress = e.target;
  });
  document.addEventListener("click", (e) => {
    const d = e.target;
    if (!(d instanceof HTMLDialogElement) || !d.open || dialogPress !== d)
      return;
    const r = d.getBoundingClientRect();
    if (
      e.clientX >= r.left &&
      e.clientX <= r.right &&
      e.clientY >= r.top &&
      e.clientY <= r.bottom
    )
      return;
    if (d.dispatchEvent(new Event("cancel", { cancelable: true }))) d.close();
  });

  /** A decision with no card on this project (or another project's): same modal, decision only. */
  // Owner 1 Dec "clicking on decision still doesn't work": the click did nothing while the project data was still
  // loading (or the decision was not in it). The window now opens at once and the one decision is fetched by itself.
  async function openDecision(
    ray,
    id,
    shareNow = false,
    changing = false,
    fromChat = false,
  ) {
    if (!dropsEdits()) return;
    const beside = ray === RAY && workspaceView && !fromChat && !listKind;
    const local =
      ray === RAY && P
        ? (P.decisionInbox || []).find((x) => x.id === id) ||
          P.results.flatMap((r) => r.cards).find((c) => c.decision === id)
            ?.decisionItem
        : null;
    const show = (x, canAnswer = false) => {
      const c = {
        canAnswer,
        text: x.decision.title,
        decision: id,
        decisionItem: x,
        decisionRay: ray,
        fromChat,
        jobs: [],
      };
      if (panelCard?.decisionLoading === id) panelCard = { c };
      else beginPanel({ c });
      panelRender(
        <div class="pcard">
          {decisionSharingNode(c)}
          {decisionNode(c, changing)}
          <div class="dec-links">
            {ray === RAY ? null : <span key="ray">{ray + " · "}</span>}
            {decisionLinksNode(ray, id)}
          </div>
        </div>,
      );
      if (x.state === "pending" && !decisionLocked(c))
        assignPicker(
          pbody.querySelector(".pcard"),
          ray,
          id,
          () => DECISION_TOKEN,
        );
      loadDecisionSharing(c, shareNow);
      showPanel(beside);
    };
    if (local?.decision && !fromChat) return show(local);
    if (ray === RAY && P?.decisionEnabled === false) return;
    beginPanel({ decisionLoading: id });
    const request = docRequest;
    panelRender(
      <div class="pcard">
        <p class="mute">Loading…</p>
      </div>,
    );
    showPanel(beside);
    let x = null,
      canAnswer = false;
    try {
      const r = await fetch(
        "/api/board/project/" +
          encodeURIComponent(ray) +
          "/decision?format=json&id=" +
          encodeURIComponent(id),
        { cache: "no-store" },
      );
      if (r.ok) {
        x = await r.json();
        canAnswer = r.headers.has("x-decision-token");
      }
    } catch {}
    if (request !== docRequest || panelCard?.decisionLoading !== id) return;
    if (!x?.decision) {
      panelRender(
        <div class="pcard">
          <p>{id + " not found"}</p>
        </div>,
      );
      return;
    }
    show(x, canAnswer);
  }
  window.__openDecision = openDecision;
  // Decision ids in the chat open the decision window in place instead of reloading the page.
  document.getElementById("log")?.addEventListener("click", (e) => {
    const d = e.target.closest && e.target.closest("a[href]");
    if (
      !d ||
      e.button !== 0 ||
      e.ctrlKey ||
      e.metaKey ||
      e.shiftKey ||
      e.altKey
    )
      return;
    openChatLink(e, d);
  });
  document.addEventListener("keydown", (e) => {
    if (
      e.key === "Escape" &&
      !panel.hidden &&
      !(
        document.body.classList.contains("beside") &&
        document.activeElement?.closest(".chat")
      )
    ) {
      e.preventDefault();
      closePanel();
    }
  });
  // Chat: the ray's live session transcript, newest at the bottom.
  let tokenRefresh;
  function refreshPageToken() {
    tokenRefresh ??= fetch("/api/board/page-token", {
      method: "POST",
      cache: "no-store",
      signal: AbortSignal.timeout(5000),
    })
      .then(async (response) => {
        if (!response.ok)
          throw Error("Could not refresh this tab’s connection.");
        const { token } = await response.json();
        if (typeof token !== "string" || !token)
          throw Error("Could not refresh this tab’s connection.");
        DECISION_TOKEN = token;
      })
      .finally(() => {
        tokenRefresh = undefined;
      });
    return tokenRefresh;
  }
  async function withPageToken(url, body, signal, keepalive = false) {
    const send = () =>
      fetch(url, {
        method: "POST",
        signal,
        keepalive,
        body,
        headers: {
          "content-type": "application/json",
          "x-decision-token": DECISION_TOKEN,
        },
      });
    const token = DECISION_TOKEN;
    const first = await send();
    if (first.status !== 403 || signal?.aborted) return first;
    // These board routes reject a stale token before processing the request.
    if (token === DECISION_TOKEN) await refreshPageToken();
    return send();
  }
  const log = document.getElementById("log"),
    olderBtn = document.getElementById("older");
  let chat = { end: 0, before: null, signature: "" };
  let chatLoading = false;
  const compose = document.getElementById("chat-compose"),
    chatText = document.getElementById("chat-text"),
    // The whole message box: its text fields and the quotes between them. chatText is the last of those fields.
    chatBox = createMessageBox(chatText, {
      shown: (quote) => quoteShown(quote),
      open: (quote) => openQuoted(quote),
      changed: () => boxChanged(),
    }),
    sendBtn = document.getElementById("chat-send"),
    chatStatus = document.getElementById("chat-status");
  compose.onsubmit = async (e) => {
    e.preventDefault();
    if (
      workspaceView &&
      !personalOpen &&
      !TASK_BOARD &&
      !workspaceAgentChat &&
      !workspaceTarget &&
      chatBox.value.trim() &&
      !compose.dataset.routing
    ) {
      const text = chatBox.value;
      compose.dataset.routing = "1";
      sendBtn.disabled = true;
      chatStatus.classList.remove("err");
      chatStatus.textContent = "Choosing the project\u2026";
      let picked;
      try {
        const response = await fetch(
          "/api/rays/" +
            encodeURIComponent(RAY) +
            "/route?" +
            new URLSearchParams({ text, last: lastRouted }),
          { cache: "no-store", signal: AbortSignal.timeout(30000) },
        );
        picked = await response.json();
        if (!response.ok)
          throw Error(picked.error || "Could not choose the project.");
      } catch (error) {
        delete compose.dataset.routing;
        paintComposer();
        chatStatus.textContent = error.message;
        chatStatus.classList.add("err");
        return;
      }
      delete compose.dataset.routing;
      lastRouted = picked.project.id;
      if (picked.project.id !== selectedProject) {
        chatBox.value = "";
        selectBoardProject(picked.project.id);
        if (activeChat) await loadParallelChat();
        chatBox.value = text;
        renderDeliveryBoard();
      }
      paintComposer();
    }
    const id = activeChat,
      project = selectedProject,
      text = chatBox.value,
      state = composerState(),
      images = state.images;
    if (sendBtn.disabled || (!text.trim() && !images?.length)) return;
    state.sending = true;
    state.error = false;
    state.status = "Sending…";
    state.text = text;
    const quotes = (state.sendingQuotes = state.quotes);
    // Owner 19 Dec: sending is instant: the box empties at once and gets the text back if the send fails.
    if (id && chatBox.value === text) chatBox.value = "";
    paintComposer();
    try {
      if (id) {
        await sendParallelMessage(
          id,
          text,
          state,
          images,
          workspaceView && !personalOpen && !access
            ? { via: "workspace" }
            : undefined,
        );
      } else if (!TASK_BOARD && selectedCard) {
        await sendFirstCardMessage(selectedCard, project, text, state, images);
      } else if (!TASK_BOARD) {
        await sendFirstProjectMessage(
          project,
          text,
          state,
          images,
          workspaceView && !access ? { via: "workspace" } : undefined,
        );
      } else {
        // Preserve the draft if waiting for the planner endpoint times out.
        await Promise.race([
          modelSave,
          new Promise((r) => setTimeout(r, 1500)),
        ]);
        const settings = { model: modelSel?.value || "default" };
        const message = images?.length
          ? await chatMessageFor(state, text, images, settings)
          : { ...settings, text };
        let response;
        try {
          response = await withPageToken(
            "/api/rays/" + encodeURIComponent(RAY) + "/chat",
            JSON.stringify(message),
            AbortSignal.timeout(60000),
          );
        } catch {
          throw Error("Could not confirm delivery. Your draft is still here.");
        }
        const result = await response.json().catch(() => ({}));
        if (!response.ok)
          throw Error(
            response.status === 403
              ? "This tab could not connect to the board. Your draft is still here."
              : result.message || result.error || "Send failed",
          );
        const lean = document.getElementById("lean-reply");
        if (result.mode === "lean") {
          lean.hidden = false;
          lean.replaceChildren(
            Object.assign(document.createElement("p"), {
              className: "q",
              textContent: text,
            }),
            Object.assign(document.createElement("p"), {
              textContent: result.reply,
            }),
          );
        }
        state.status =
          result.mode === "lean"
            ? "Answered from the board" +
              (result.costUsd ? " · $" + result.costUsd.toFixed(4) : "")
            : result.mode === "fallback"
              ? "Not sent to session. Saved to " +
                result.file +
                " (" +
                result.reason +
                ")."
              : result.mode === "inbox"
                ? "Sent · the session gets it after the command it is running"
                : result.message;
        await loadChat();
      }
      state.retry = null;
      clearSentImages(state, images);
      state.quotes = withoutQuotes(state.quotes, quotes);
      keepQuotes(state);
      if (state.text === text) state.text = "";
      keepDraft(state.id, state.text, state.ray);
      if (activeChat === id && chatBox.value === text) chatBox.value = "";
    } catch (err) {
      if (id && activeChat === id && !chatBox.value.trim())
        chatBox.value = text;
      else if (id && quotes && state.text !== text)
        // Other words were written meanwhile: the quotes stand above them.
        state.quotes = state.quotes?.map((quote) =>
          quotes.includes(quote) ? { ...quote, pos: 0 } : quote,
        );
      state.status = err.message;
      state.error = true;
    } finally {
      state.sending = false;
      state.sendingQuotes = undefined;
      if (
        activeChat === id &&
        (id || TASK_BOARD || selectedProject === project)
      )
        paintComposer();
    }
  };
  // Owner 10 Dec: the board's pages draw with the TradJS renderer (h builds a node, tradRender patches a container).

  const markdownItModule = await import(
    new URL("/board/vendor/markdown-it.js", location.href).href
  ).catch(() => null);
  const chatMd = markdownItModule
    ? createChatMarkdown(markdownItModule.default, {
        ownerPage:
          window.__arpehMe?.guest || access
            ? undefined
            : new URL(location.href),
        imageSources: chatImageSources,
      })
    : (text) => "<p>" + esc(text) + "</p>";
  // Owner 20 Dec: a picture in a reply shows when its file is in the chat's checkout (where its agent saves screenshots),
  // the project (repository or Result) or the workspace, tried in that order; when none loads its alt text stays as plain text.
  function chatImageSources(src, env) {
    const ray = env?.ray || RAY;
    if (/^(https?:|data:image\/)/i.test(src) || /^\/(board|api)\//.test(src))
      return [src];
    let file;
    try {
      file = decodeURI(src).split(/[?#]/, 1)[0].replace(/^\.\//, "");
    } catch {
      return [];
    }
    if (
      !file ||
      file.startsWith("/") ||
      /^[a-z][\w+.-]*:/i.test(file) ||
      file.split("/").includes("..")
    )
      return [];
    const project = env?.project || selectedProject,
      chat = env?.chat || activeChat;
    return [
      chat
        ? "/api/decisions/image?" +
          new URLSearchParams({ ray: ray, chat, path: file })
        : "",
      project
        ? "/api/rays/" +
          encodeURIComponent(ray) +
          "/projects/" +
          encodeURIComponent(project) +
          "/preview/" +
          file.split("/").map(encodeURIComponent).join("/")
        : "",
      "/api/decisions/image?" + new URLSearchParams({ ray: ray, path: file }),
    ].filter(Boolean);
  }
  document.addEventListener(
    "error",
    (event) => {
      const img = event.target;
      if (
        !(img instanceof HTMLImageElement) ||
        !img.classList.contains("md-image")
      )
        return;
      const [next, ...rest] = (img.dataset.fallback || "")
        .split(" ")
        .filter(Boolean);
      if (next) {
        img.dataset.fallback = rest.join(" ");
        img.src = next;
        return;
      }
      const words = document.createElement("span");
      words.className = "md-image-alt";
      words.textContent = img.alt;
      img.replaceWith(words);
    },
    true,
  );

  // Owner 28 Nov: tool input and output read as code blocks, one per input field, strings as written (real line breaks).
  function toolInputBlocks(input) {
    const block = (v, key) => (
      <pre key={key} class="codeblock">
        <code>
          {typeof v === "string" ? v : JSON.stringify(v ?? null, null, 2)}
        </code>
      </pre>
    );
    if (!input || typeof input !== "object" || Array.isArray(input))
      return [block(input, "input")];
    return Object.entries(input).flatMap(([k, v]) => [
      <h4 key={"k:" + k} class="codekey">
        {k}
      </h4>,
      block(v, "v:" + k),
    ]);
  }
  const chatTools = new Map(),
    workerTools = new Map();
  let chatToolSeq = 0;
  document.addEventListener("click", (e) => {
    const button = e.target.closest && e.target.closest("[data-read-tool]");
    if (!button) return;
    const key = button.dataset.readTool;
    const tool =
      chatTools.get(key) || workerTools.get(key) || parallelTools.get(key);
    if (tool) void openToolDetails(key, tool, panelCard?.activity);
  });
  async function openToolDetails(key, tool, activityBack) {
    const request = { tool: key, activityBack };
    beginPanel(request);
    const active = () => !panel.hidden && panelCard === request;
    const unavailable = (error) => {
      if (!active()) return;
      panelRender(
        <div class="pcard pdoc">
          <p role="status">{"Tool unavailable: " + error.message}</p>
          <button
            type="button"
            onClick={() => void openToolDetails(key, tool, activityBack)}
          >
            Retry
          </button>
        </div>,
      );
    };
    if (tool.location) {
      pbody.textContent = "Loading tool details…";
      panel.classList.toggle("wide", true);
      showPanel();
      try {
        const q = new URLSearchParams({
          toolSession: tool.location.session,
          offset: tool.location.offset,
          ordinal: tool.location.ordinal,
          tool: tool.location.tool,
        });
        const r = await fetch(
          "/api/rays/" + encodeURIComponent(RAY) + "/chat?" + q,
          { cache: "no-store" },
        );
        if (!r.ok) throw Error("HTTP " + r.status);
        tool = await r.json();
        if (!active()) return;
      } catch (error) {
        unavailable(error);
        return;
      }
    }
    // The chat carries one short row per step; the step's input and output load when it is opened.
    let toolUrl;
    if (tool.turn) {
      pbody.textContent = "Loading tool details…";
      panel.classList.toggle("wide", true);
      showPanel();
      try {
        toolUrl =
          thisChatUrl(tool.chat) +
          "/turns/" +
          encodeURIComponent(tool.turn) +
          "?" +
          new URLSearchParams({ tool: tool.id });
        const r = await fetch(toolUrl, {
          cache: "no-store",
          signal: AbortSignal.timeout(15000),
        });
        const full = await r.json();
        if (!r.ok) throw Error(full.error || "HTTP " + r.status);
        if (!active()) return;
        tool = { ...tool, ...full };
      } catch (error) {
        unavailable(error);
        return;
      }
    }
    const status =
      tool.exitCode != null
        ? "Exit " + tool.exitCode
        : tool.ok === null
          ? "Running"
          : tool.ok === true
            ? "Completed"
            : tool.ok === false
              ? "Failed"
              : "";
    const timing = tool.startedAt
      ? plainTime(tool.startedAt) +
        (tool.endedAt ? " to " + plainTime(tool.endedAt) : "")
      : "";
    panelRender(
      <div class="pcard pdoc">
        {activityBack ? (
          <button key="back" type="button" data-activity-back="1">
            Back to activity
          </button>
        ) : null}
        <h2 key="title">{String(tool.name)}</h2>
        <p key="meta" class="tool-detail-meta">
          <code>
            {String(tool.tool || tool.location?.tool || tool.name || "Unknown")}
          </code>
          {tool.runningCommand ? (
            <span>
              {" "}
              ·{" "}
              <span data-clock="1">
                {clock(Date.parse(tool.startedAt), tool.input)}
              </span>
            </span>
          ) : status ? (
            " · " + status
          ) : null}
        </p>
        <h3 key="in">Input</h3>
        {toolInputBlocks(tool.input)}
        <h3 key="out">Output</h3>
        <pre
          key="result"
          class="codeblock"
          data-output="1"
          style="max-height:45vh;overflow:auto"
        >
          <code>
            {String(
              tool.runningCommand
                ? tool.liveOutput || silent
                : (tool.result ??
                    (tool.ok === null
                      ? "Waiting for output"
                      : "No output recorded")),
            )}
          </code>
        </pre>
        <p key="time">
          {[timing, spanMs(tool.durationMs)].filter(Boolean).join(" · ")}
        </p>
      </div>,
    );
    panel.classList.toggle("wide", true);
    showPanel();
    if (tool.runningCommand && toolUrl) {
      watchCommand(
        toolUrl,
        tool,
        pbody.querySelector("[data-clock]"),
        pbody.querySelector("pre[data-output]"),
        active,
      );
    }
  }
  // Owner 27 Nov 16:40: at most two sentences show; the rest opens in the modal, "Read +N words" on the same line.
  function plainTime(iso) {
    if (!iso) return "unknown";
    const d = new Date(iso);
    return isNaN(d)
      ? String(iso)
      : d.toLocaleString([], {
          day: "numeric",
          month: "short",
          hour: "2-digit",
          minute: "2-digit",
          second: "2-digit",
        });
  }
  let chatTurns = [];
  const openMessages = new Set();
  function replaceScrollNodes(root, ...vnodes) {
    keepScroll(root, () => root.replaceChildren(...tradNodes(...vnodes)));
  }
  function keepScroll(root, place) {
    // Owner 8 Dec: a pane marked follow (the steps list, a running command's output) keeps to its newest line, like a
    // terminal, unless the owner scrolled it up; a new one starts at its newest line.
    const atEnd = (pane) =>
      pane.scrollHeight - pane.scrollTop - pane.clientHeight < 8;
    const positions = new Map(
      [...root.querySelectorAll("[data-scroll-key]")].map((pane) => [
        pane.dataset.scrollKey,
        [
          pane.scrollTop,
          pane.scrollLeft,
          pane.classList.contains("follow") && atEnd(pane),
        ],
      ]),
    );
    place();
    for (const pane of root.querySelectorAll("[data-scroll-key]")) {
      const pos = positions.get(pane.dataset.scrollKey);
      if (pane.classList.contains("follow") && (!pos || pos[2]))
        pane.scrollTop = pane.scrollHeight;
      else if (pos) {
        pane.scrollTop = pos[0];
        pane.scrollLeft = pos[1];
      }
      if (openMessages.has(pane.dataset.scrollKey)) pane.classList.add("open");
    }
  }
  // A folded older message opens on click and stays open across refreshes.
  document.addEventListener("click", (e) => {
    const msg = e.target.closest?.(".ex:not(:last-child) .msg:not(.open)");
    if (!msg || e.target.closest("a,button")) return;
    msg.classList.add("open");
    if (msg.dataset.scrollKey) openMessages.add(msg.dataset.scrollKey);
  });
  function exchangeNodes() {
    const groups = [];
    let group = null;
    for (const t of chatTurns) {
      if (t.role === "break") {
        groups.push({ breakTurn: t });
        group = null;
        continue;
      }
      if (t.role === "owner" || t.role === "peer" || !group) {
        group = { turns: [] };
        groups.push(group);
      }
      group.turns.push(t);
    }
    return groups
      .map((entry) => {
        if (entry.breakTurn) return plannerTurnNode(entry.breakTurn);
        const body = entry.turns.map(plannerTurnNode).filter(Boolean);
        return body.length ? <div class="ex">{body}</div> : null;
      })
      .filter(Boolean);
  }
  function drawChatLog() {
    chatTools.clear();
    replaceScrollNodes(log, ...exchangeNodes());
  }
  // The first meaningful line of a tool's output, cut short, shown muted after its title.
  function toolGist(x) {
    const r = String(x.result == null ? "" : x.result);
    if (!r || /^\(output not kept/.test(r)) return "";
    const lines = r
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    let first = lines[0] || "";
    if (/^exit \d+$/.test(first))
      first =
        first === "exit 0"
          ? lines[1] || "done"
          : first + (lines[1] ? ": " + lines[1] : "");
    return first.length > 90 ? first.slice(0, 89) + "…" : first;
  }
  function spanMs(ms) {
    if (ms == null) return "";
    if (ms < 1) return "<1 ms";
    if (ms < 1000) return Math.round(ms) + " ms";
    const s = ms / 1000;
    return s < 10
      ? s.toFixed(1) + " s"
      : s < 60
        ? Math.round(s) + " s"
        : Math.floor(s / 60) + " min " + Math.round(s % 60) + " s";
  }
  function plannerToolRow(x, registry = chatTools) {
    const key = "t" + ++chatToolSeq;
    registry.set(key, x);
    const label =
      rawCmd() && x.input && typeof x.input.command === "string"
        ? x.input.command.split(String.fromCharCode(10))[0].slice(0, 160)
        : x.name;
    const tool = x.tool || x.name;
    const gist = toolGist(x);
    const status =
      x.ok === null
        ? runningLabel(x.startedAt)
        : x.ok === false
          ? "Failed"
          : spanMs(x.durationMs);
    // Owner 7 Dec: a running tool's time ticks (tickRunning), so a long command never looks frozen.
    return (
      <button
        type="button"
        class={"trow" + (x.ok === false ? " bad" : "")}
        data-read-tool={key}
        title={String(label ?? "")}
      >
        <code>{String(tool)}</code>
        {label && label !== tool ? (
          <span class="tt">{String(label)}</span>
        ) : gist ? (
          <span class="tg">{gist}</span>
        ) : null}
        {status ? (
          <span
            class="tm2"
            data-since={x.ok === null && x.startedAt ? x.startedAt : undefined}
          >
            {String(status)}
          </span>
        ) : null}
      </button>
    );
  }
  function runningLabel(at) {
    const t = Date.parse(at || "");
    if (!Number.isFinite(t)) return "Running";
    const s = Math.max(0, Math.floor((Date.now() - t) / 1000));
    return (
      "Running · " +
      (s < 60
        ? s + " s"
        : Math.floor(s / 60) + " min " + String(s % 60).padStart(2, "0") + " s")
    );
  }
  function tickRunning() {
    // The text node itself is updated, so an element drawn by the renderer keeps the node the renderer patches.
    for (const el of document.querySelectorAll("[data-since]")) {
      const text = runningLabel(el.dataset.since);
      if (el.textContent === text) continue;
      if (el.childNodes.length === 1 && el.firstChild.nodeType === 3)
        el.firstChild.nodeValue = text;
      else el.textContent = text;
    }
  }
  setInterval(tickRunning, 1000);
  // Owner 8 Dec: a running tool shows its whole command (heredocs included) in a block, and under it the last lines
  // of its output, labelled, in the same block style; the output block follows its newest line.
  // Owner 10 Dec: a running turn shows one command and output, the tool running now (or the last one that finished),
  // not every tool of the step.
  function plannerToolActivity(t, registry = chatTools) {
    const steps = (t.steps || [{ tools: t.tools }]).filter(
      (s) => s.tools?.length,
    );
    const tools = steps.flatMap((s) => s.tools);
    if (!tools.length) return null;
    const names = [...new Set(tools.map((x) => x.tool || x.name))];
    const namesLabel =
      names.slice(0, 3).join(", ") +
      (names.length > 3 ? " +" + (names.length - 3) : "");
    const n = tools.length,
      bad = tools.filter((x) => x.ok === false).length,
      id = t.activityId || "tools:" + (t.turnId || t.at);
    const rows = steps.flatMap((s) => {
      const list = s.tools.map((x) => plannerToolRow(x, registry));
      return steps.length === 1
        ? list
        : [
            <div class="tstep">
              <span class="mute">
                {String(s.label || "Step " + (s.index + 1))}
              </span>
              {list}
            </div>,
          ];
    });
    return (
      <section class="tool-activity">
        <div>
          {n + (n === 1 ? " tool" : " tools") + " · "}
          <span class="tool-names">{namesLabel}</span>
          {bad ? " · " : null}
          {bad ? <span class="bad">{bad + " failed"}</span> : null}
        </div>
        <div
          class="tsteps scroll-pane follow"
          tabindex="0"
          aria-label="Tool activity"
          data-scroll-key={String(id)}
        >
          {rows}
        </div>
      </section>
    );
  }
  // Owner 1 Dec: what a turn changed (cards, decisions, tasks, insights) shows under the answer, not as answer lines.
  function factsNodes(facts) {
    if (!facts || !facts.length) return [];
    const verb = {
      "card-added": "added",
      "card-started": "started",
      "card-done": "done",
      "card-open": "reopened",
      "cards-edited": "",
      decision: "asked",
      task: "sent",
      insight: "insight",
    };
    const decisions = facts.filter((f) => f.kind === "decision");
    const changes = facts.filter((f) => f.kind !== "decision");
    const row = (f) => {
      const v = verb[f.kind] ? [<i>{verb[f.kind]}</i>, " "] : [];
      if (f.kind === "decision" && f.ref)
        return (
          <a
            data-decision={f.ref}
            href={"?decision=" + encodeURIComponent(f.ref)}
          >
            {v}
            {String(f.label || f.ref)}
          </a>
        );
      return (
        <span class={f.kind === "card-done" ? "ok" : undefined}>
          {v}
          {String(f.label ?? "")}
        </span>
      );
    };
    return [
      decisions.length ? <div class="facts">{decisions.map(row)}</div> : null,
      changes.length ? (
        <section class="chat-changes">
          <div class="mute">Board changes</div>
          <div
            class="facts scroll-pane"
            tabindex="0"
            aria-label="Board changes"
          >
            {changes.map(row)}
          </div>
        </section>
      ) : null,
    ].filter(Boolean);
  }
  let chatWaiting = [],
    chatDecisionTitles = {};
  const dqWait = document.getElementById("dq-wait");
  function drawWaiting() {
    const n = chatWaiting.length;
    dqWait.hidden = !n;
    const decisionTitle =
      chatDecisionTitles[chatWaiting[0]]?.title ||
      P?.decisionInbox?.find((d) => d.id === chatWaiting[0])?.decision?.title;
    const label =
      n > 1
        ? (decisionTitle || "Open decision") + " (1 of " + n + ")"
        : decisionTitle || "Open decision";
    if (dqWait.querySelector("[data-decision-title]").textContent !== label)
      dqWait.querySelector("[data-decision-title]").textContent = label;
  }
  dqWait.onclick = () => {
    const id = chatWaiting[0];
    if (id) openDecision(RAY, id);
  };
  function takeDecisions(page) {
    chatWaiting = page?.waiting || [];
    Object.assign(chatDecisionTitles, page?.decisions || {});
    drawWaiting();
  }
  function plannerTurnNode(t) {
    if (t.role === "system") return <div class="turn system" hidden={true} />;
    if (t.role === "break")
      return (
        <div class="turn break">
          <span>
            {"new session" +
              (t.at
                ? " · " +
                  new Date(t.at).toLocaleString([], {
                    month: "short",
                    day: "numeric",
                    hour: "2-digit",
                    minute: "2-digit",
                  })
                : "")}
          </span>
        </div>
      );
    const who =
      t.role === "owner"
        ? "you"
        : t.role === "peer"
          ? t.from || "peer"
          : t.role === "system"
            ? "system"
            : "session";
    const time = t.at
      ? new Date(t.at).toLocaleTimeString([], {
          hour: "2-digit",
          minute: "2-digit",
        })
      : "";
    const tools = plannerToolActivity(t);
    // Owner 28 Nov: hook and system texts (wake-ups, reminders) never show; the work the session did after one
    // shows as the session's own tool lines, in the same place and style as every other turn.
    if (t.role === "system")
      return tools ? <div class="turn session">{tools}</div> : null;
    // Owner 26 Nov: only the time, on the same line; colour tells you from the session. Peers keep their name.
    const label =
      t.role === "peer"
        ? who + " · " + time
        : t.role === "owner" && t.source && t.source !== "harness"
          ? t.source + " · " + time
          : time;
    const events = (t.events || []).filter(
      (x) => x.kind === "decision" || x.kind === "handoff" || x.kind === "peer",
    );
    const ev = events.length ? (
      <div class="ev">
        {events.map((x) => (
          <span class={/failed/.test(x.label) ? "bad" : undefined}>
            {String(x.label)}
          </span>
        ))}
      </div>
    ) : null;
    const ref = t.at
      ? "message in " +
        RAY +
        " at " +
        plainTime(t.at) +
        (t.text
          ? ' "' +
            String(t.text)
              .split(String.fromCharCode(10))
              .join(" ")
              .slice(0, 60) +
            '"'
          : "")
      : "";
    const inspect = ref && t.role === "session" && !t.live;
    const tm = inspect ? (
      <button
        type="button"
        class="tm"
        title="Inspect this turn"
        data-at={t.at}
        data-turn-id={t.turnId || ""}
        data-ref={ref}
      >
        {label + " · Details"}
      </button>
    ) : (
      <span class="tm">{label}</span>
    );
    const meta = label ? <div class="turn-meta">{tm}</div> : null;
    let body = t.text ? chatMd(t.text) : "";
    // Owner 1 Dec: a decision named in a message opens when clicked.
    body = body
      .split(/(<pre>[\s\S]*?<\/pre>)/)
      .map((part, i) =>
        i % 2
          ? part
          : part.replace(
              /(<code>)?\b(d-\d{8}T\d{6}-[\w-]+|oa-[a-z0-9-]+-[0-9a-f]{10,})\b(<\/code>)?/g,
              (_m, _open, id) => {
                const title =
                  chatDecisionTitles[id]?.title ||
                  P?.decisionInbox?.find((d) => d.id === id)?.decision?.title ||
                  "Open decision";
                return (
                  '<a class="dec" data-decision="' +
                  id +
                  '" title="' +
                  esc(id) +
                  '" href="?decision=' +
                  encodeURIComponent(id) +
                  '">' +
                  esc(title) +
                  "</a>"
                );
              },
            ),
      )
      .join("");
    body = body
      .split(/(<pre>[\s\S]*?<\/pre>|<a\b[^>]*>[\s\S]*?<\/a>)/)
      .map((part, i) =>
        i % 2
          ? part
          : part.replace(
              /(<code>)?\b(\d{8}-\d{4}-[a-z0-9][a-z0-9-]*)\b(<\/code>)?/g,
              (match, _open, id) => {
                const task = projectTask(id);
                if (!task) return match;
                return (
                  '<a data-worker-chat="' +
                  esc(id) +
                  '" data-worker-title="' +
                  esc(task.title) +
                  '" href="/board/p/' +
                  encodeURIComponent(RAY) +
                  "?worker=" +
                  encodeURIComponent(id) +
                  '">' +
                  esc(task.title) +
                  "</a>"
                );
              },
            ),
      )
      .join("");
    body += chatImagesHtml(t.images);
    if (!body)
      return tools || ev || inspect ? (
        <div class={"turn " + t.role}>
          {meta}
          {ev}
          {tools}
        </div>
      ) : null;
    return (
      <div class={"turn " + t.role}>
        {meta}
        {ev}
        {tools}
        <div
          class="msg"
          data-scroll-key={"message:" + t.role + ":" + t.at}
          ref={rawHtml(body)}
        />
        {factsNodes(t.facts)}
      </div>
    );
  }
  // Owner 28 Nov: one live line under the chat: what the session is doing, or a countdown to its next wake-up.
  let activity = null;
  const nowEl = document.getElementById("chat-now"),
    usageEl = document.getElementById("chat-usage"),
    pauseBtn = document.getElementById("wake-pause");
  let lastUsage = null;
  function drawUsage(usage) {
    lastUsage = usage;
    usageEl.hidden = !usage;
    usageEl.onclick = harnessContext;
  }
  function firstOpenCard() {
    const results = (P?.results || []).filter((result) => !result.off);
    for (const lane of ["failing", "running", "planned"]) {
      for (const result of results) {
        if (
          lane === "planned" &&
          result.cards.some(
            (item) => item.mark === "~" && colOf(result.id, item) === "waiting",
          )
        )
          continue;
        const card = result.cards.find(
          (item) => colOf(result.id, item) === lane,
        );
        if (card) return { result, card };
      }
    }
    return null;
  }
  function plannerCardLinkNode({ result, card }, suffix = "") {
    return (
      <a
        href={
          "/board/p/" +
          encodeURIComponent(RAY) +
          "#card=" +
          result.id +
          "." +
          card.index
        }
        data-planner-result={result.id}
        data-planner-card={String(card.index)}
      >
        {card.text + suffix}
      </a>
    );
  }
  function drawNow() {
    const a = activity;
    let label = "",
      detail = "";
    if (a?.state === "worker") {
      const linked = findTaskCard(projectTask(a.taskId), RAY);
      label =
        { running: "In progress", validating: "Checking", fixing: "Retrying" }[
          a.status
        ] || "In progress";
      detail = linked ? (
        plannerCardLinkNode(linked)
      ) : (
        <a
          data-worker-chat={a.taskId}
          data-worker-title={a.title}
          href={
            "/board/p/" +
            encodeURIComponent(RAY) +
            "?worker=" +
            encodeURIComponent(a.taskId)
          }
        >
          {String(a.title)}
        </a>
      );
    } else if (
      a?.state === "running" ||
      a?.state === "thinking" ||
      a?.state === "looking"
    ) {
      label = "Agent";
      detail = "Working";
    } else {
      const work = firstOpenCard();
      if (work) {
        label = "Open work";
        detail = plannerCardLinkNode(
          work,
          work.card.acceptance && !linkedTask(work.card)
            ? " · Needs verification"
            : "",
        );
      } else if (a?.paused) {
        label = "Agent";
        detail = "Paused";
      }
    }
    tradInto(
      nowEl,
      label ? (
        <>
          <span key="label" class="brief-label">
            {label}
          </span>
          <span key="detail">{detail}</span>
        </>
      ) : null,
    );
    nowEl.hidden = !label;
    pauseBtn.hidden = !a?.paused || !P?.editEnabled;
    pauseBtn.textContent = a?.paused
      ? "Resume automatic work"
      : "Pause automatic work";
  }
  nowEl.addEventListener("click", (e) => {
    const link = e.target.closest("a[data-planner-card]");
    if (!link || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    openCard(link.dataset.plannerResult, Number(link.dataset.plannerCard));
  });
  async function toggleAutomaticWork(button, output) {
    if (!activity || button.disabled) return;
    const paused = !activity.paused;
    button.disabled = true;
    if (output) output.textContent = "";
    try {
      const r = await withPageToken(
        "/api/rays/" + encodeURIComponent(RAY) + "/wake",
        JSON.stringify({ paused }),
      );
      if (!r.ok) throw Error("Could not update automatic work.");
      activity.paused = paused;
      drawNow();
      if (button !== pauseBtn)
        button.textContent = paused
          ? "Resume automatic work"
          : "Pause automatic work";
    } catch (error) {
      (output || chatStatus).textContent = error.message;
    } finally {
      button.disabled = false;
    }
  }
  pauseBtn.onclick = () => toggleAutomaticWork(pauseBtn);
  pbody.addEventListener("click", (e) => {
    const button = e.target.closest("[data-context-automation]");
    if (button)
      toggleAutomaticWork(
        button,
        pbody.querySelector("[data-automation-status]"),
      );
  });

  const chatUrl = (b) =>
    "/api/rays/" +
    encodeURIComponent(RAY) +
    "/chat?limit=200" +
    (b != null ? "&before=" + b : "");
  // Owner 1 Dec: coming back to the page shows the last chat at once, then refreshes it.
  function primeChat() {
    try {
      const c = JSON.parse(sessionStorage.getItem("chat-" + RAY) || "null");
      if (c && c.turns && !log.childElementCount) {
        takeDecisions(c);
        chatTurns = c.turns.slice();
        chat = {
          end: c.end,
          before: c.before,
          signature: "",
          session: c.session,
          base: c.start,
        };
        drawChatLog();
        log.scrollTop = log.scrollHeight;
      }
    } catch {}
  }
  async function loadChat() {
    if (chatLoading || loadingOlder) return;
    chatLoading = true;
    try {
      const r = await pollJson(chatUrl(null));
      if (!r.ok) {
        drawUsage(null);
        return;
      }
      const page = r.data;
      if (r.changed)
        try {
          sessionStorage.setItem("chat-" + RAY, JSON.stringify(page));
        } catch {}
      activity = page.activity || null;
      drawNow();
      // Usage can change on a stream snapshot or at midnight without a new visible turn.
      drawUsage(page.usage);
      const signature = JSON.stringify([
        page.session,
        page.end,
        page.turns,
        page.decisions || null,
      ]);
      if (signature === chat.signature && log.childElementCount) return;
      takeDecisions(page);
      const follow =
        log.scrollHeight - log.scrollTop - log.clientHeight < 60 || !chat.end;
      const top = log.scrollTop;
      if (
        !chat.end ||
        chat.session !== page.session ||
        page.start > chat.end ||
        page.end < chat.end
      ) {
        chatTurns = page.turns.slice();
        chat = {
          end: page.end,
          before: page.before,
          signature,
          session: page.session,
          base: page.start,
        };
        olderBtn.hidden = page.before == null;
        olderLabel(page);
      } else {
        // Owner 26 Nov: new messages must not reset the scroll or drop older pages.
        const base = chat.base ?? 0;
        page.turns.forEach((t, i) => {
          chatTurns[page.start + i - base] = t;
        });
        chat = { ...chat, end: page.end, signature, session: page.session };
      }
      drawChatLog();
      if (!follow) log.scrollTop = top;
      if (follow) log.scrollTop = log.scrollHeight;
    } catch {
      drawUsage(null);
    } finally {
      chatLoading = false;
    }
  }
  let loadingOlder = false;
  // Keep the explicit button as a fallback and preserve the scroll anchor on prepend.
  function olderLabel(page) {
    const total = Math.max(1, Math.ceil((page.total ?? page.end ?? 0) / 200)),
      left = Math.ceil((chat.before ?? 0) / 200);
    olderBtn.textContent =
      "Load older messages · " +
      (total - left) +
      " of " +
      total +
      " pages loaded";
  }
  olderBtn.onclick = async () => {
    if (chat.before == null || loadingOlder || chatLoading) return;
    loadingOlder = true;
    try {
      const r = await fetch(chatUrl(chat.before), { cache: "no-store" });
      if (!r.ok) return;
      const page = await r.json();
      const h = log.scrollHeight;
      Object.assign(chatDecisionTitles, page.decisions || {});
      chatTurns = page.turns.concat(chatTurns);
      chat.base = page.start;
      drawChatLog();
      log.scrollTop += log.scrollHeight - h;
      chat.before = page.before;
      olderBtn.hidden = page.before == null;
      olderLabel(page);
    } catch {
    } finally {
      loadingOlder = false;
    }
  };
  // Owner 29 Nov: the time opens every request to the model behind this message: when, how big, how much came
  // from the cache, and which tools it ran. The reference to the message is copied from there.
  const fmtN = (n) => Number(n || 0).toLocaleString();
  function tracePayload(label, text, fallback) {
    return (
      '<section class="trace-payload"><h4>' +
      esc(label) +
      "</h4>" +
      (text != null
        ? '<pre class="scroll-pane" tabindex="0" aria-label="' +
          esc(label) +
          '">' +
          esc(text) +
          "</pre>"
        : '<p class="mute">' + esc(fallback || "Unavailable") + "</p>") +
      "</section>"
    );
  }
  function tracePayloadNode(key, label, text, fallback) {
    return (
      <section key={key} class="trace-payload">
        <h4 key="label">{label}</h4>
        {text != null ? (
          <pre key="text" class="scroll-pane" tabindex="0" aria-label={label}>
            {String(text)}
          </pre>
        ) : (
          <p key="none" class="mute">
            {fallback || "Unavailable"}
          </p>
        )}
      </section>
    );
  }
  const quotaTime = (ms) =>
    new Date(ms).toLocaleString([], {
      weekday: "short",
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  /** Owner 24 Dec: one plain line in the chat says which model a turn went on with, and why. */
  const switchedLine = (s) => {
    const prefix = "Switched to " + s.toName + ": ";
    if (s.refused)
      return (
        prefix +
        s.refused.by +
        " refused this request before any work was done. Its reason: " +
        s.refused.why
      );
    if (s.down)
      return prefix + s.down.by + " did not work. It said: " + s.down.why;
    // A relay is one connection, not necessarily one subscription or a separate allowance.
    return (
      prefix +
      "quota limits blocked " +
      s.fromName +
      (s.limited > 1 ? " on " + s.limited + " connections" : "") +
      (s.guessed ? "." : ". Next reset: " + quotaTime(s.until) + ".")
    );
  };
  /** Owner 23 Dec: "Subscription changed" under a reply said too little; turn details says in plain words what happened. */
  /** Owner 26 Dec: a reply that stood still because the computer slept says so. */
  function asleepLine({ ms, again, on }) {
    return (
      "The " +
      on +
      " was asleep for " +
      (ms < 60_000 ? spanMs(ms) : Math.round(ms / 60_000) + " min") +
      " during this reply. That time does not count towards its limits." +
      (again
        ? " The step it interrupted was asked again; nothing already done was repeated."
        : "")
    );
  }
  const ULTRA_LINE =
    "ChatGPT does not accept the Ultra level, so this reply ran on Maximum, its highest level.";
  function switchExplained(reason, switched) {
    if (switched) return switchedLine(switched);
    if (/asked to wait|short wait/.test(reason))
      return "The provider asked to slow down, so the turn waited a moment and stayed on the same model.";
    if (/requested model/.test(reason))
      return "The requested model has quota again, so the turn returned to it.";
    if (/selected default/.test(reason))
      return "This request uses the selected default ChatGPT subscription.";
    if (/workspace preference/.test(reason))
      return "Back on the workspace’s preferred Claude subscription.";
    if (/previous unavailable/.test(reason))
      return "The subscription this chat used before was no longer available, so another one answered.";
    if (/not working/.test(reason))
      return "One subscription did not answer, so another one answered with the same model.";
    if (/model or sign-in unavailable/.test(reason))
      return "One subscription could not run this model or needs a new sign-in, so another one answered.";
    if (/quota reached/.test(reason))
      return "Switched subscriptions to keep the same model after one reached its quota.";
    if (/Provider changed/.test(reason))
      return "The chosen model belongs to another provider, so that provider’s subscription answered.";
    if (/at quota|quota wait/.test(reason))
      return "Every subscription that can run this model was out of quota, so the turn waited for the reset.";
    return reason;
  }
  function turnTraceNode(t, only, jump) {
    const direct =
      t.auth === "chatgpt-plan" || t.steps?.some((s) => s.responsesApi);
    const native =
      t.provider === "codex" && !direct && t.transport !== "Custom URL";
    const diagnostics = t.error && t.errorSummary && t.error !== t.errorSummary;
    const money = (v) => "$" + v.toFixed(v < 0.01 ? 4 : 3);
    const estimate = t.estimate?.map(money).join("–");
    const billing =
      t.transport === "Custom URL"
        ? "Custom URL"
        : t.provider === "codex" &&
            (t.auth === "oauth" || t.auth === "chatgpt-plan")
          ? "ChatGPT subscription"
          : t.auth === "oauth" || t.auth === "relay"
            ? "Subscription"
            : "";
    const stats = t.input
      ? [
          [
            native ? "Aggregate input tokens" : "Input tokens",
            fmtN(t.input.total),
          ],
          ["Fresh input", fmtN(t.input.fresh)],
          ["Cached input", fmtN(t.input.cached)],
          ...(t.input.written ? [["Cache writes", fmtN(t.input.written)]] : []),
          ["Output tokens", fmtN(t.output)],
          ...(t.reasoning
            ? [
                [
                  native ? "Of which reasoning" : "Reasoning tokens",
                  fmtN(t.reasoning),
                ],
              ]
            : []),
          ...(billing ? [["Billing", billing]] : []),
          ...(estimate
            ? [["API price estimate", estimate]]
            : !billing
              ? [
                  [
                    "API pricing",
                    "No rate configured for " + (t.model || "this model"),
                  ],
                ]
              : []),
        ]
      : [];
    // Owner 7 Dec: each step heads "Step N · K tool calls · duration · cost" with its elapsed time once, its tokens on the
    // line under it, and the tools that ran at the same time in one group.
    let elapsed = 0;
    const all = t.steps || [];
    const folds = all
      .flatMap((step) => step.tools || [])
      .filter((tool) => tool.name === "context_fold").length;
    const chapters = [];
    const steps = all.map((step, i) => {
      const direct =
        step.responsesApi ??
        (step.provider !== "claude" && t.auth === "chatgpt-plan");
      const native = (step.provider ?? t.provider) === "codex" && !direct;
      const runs = (step.tools || []).filter(
        (t) => !["context_fold", "no_progress"].includes(t.name),
      );
      const notes = (step.tools || []).filter((t) => t.name === "no_progress");
      const count = runs.length;
      const calls = count + (count === 1 ? " tool call" : " tool calls");
      const starts = runs
        .map((tool) => tool.startedMs)
        .filter((v) => v != null);
      const at = starts.length ? Math.min(...starts) : elapsed;
      elapsed = Math.max(elapsed, at) + (step.ms || 0);
      if (only && !only.has(i)) return null;
      const k = step.tokens;
      const modelTime =
        step.modelMs == null ? "" : spanMs(step.modelMs) + " model";
      const caption = native
        ? "Codex App Server turn " +
          (i + 1) +
          " · " +
          calls +
          (count && t.toolExecution === "after-runtime-response"
            ? " after the turn"
            : count && t.toolExecution === "inside-codex-turn"
              ? " during the turn"
              : "") +
          (step.ms ? " · " + spanMs(step.ms) : "")
        : [
            "Step " + (i + 1),
            calls,
            modelTime || (step.ms ? spanMs(step.ms) : ""),
            k?.estimate ? k.estimate.map(money).join("–") : "",
            direct
              ? step.modelStartedMs != null
                ? "+" + spanMs(step.modelStartedMs)
                : ""
              : at
                ? "+" + spanMs(at)
                : "",
          ]
            .filter(Boolean)
            .join(" · ");
      const tokenLine = k ? (
        <p key="tokens" class="trace-meta trace-tokens">
          {[
            "Read from cache " + fmtN(k.cached),
            "written to cache " + fmtN(k.written),
            "input " + fmtN(k.fresh),
            "output " + fmtN(k.output),
          ].join(" · ")}
        </p>
      ) : null;
      const toolNode = (tool, n) => {
        const shell = typeof tool.command === "string";
        const running = t.busy && tool.liveId;
        let limit = {};
        if (running)
          try {
            limit = JSON.parse(tool.args);
          } catch {}
        const start = Date.parse(t.at) + (tool.startedMs || 0);
        return (
          <div
            key={"tool:" + n}
            id={"trace-tool-" + i + "-" + runs.indexOf(tool)}
            class={"trace-tool" + (tool.error ? " bad" : "")}
          >
            <div key="head" class="trace-tool-head">
              <code key="name">{tool.name}</code>
              {tool.title || shell ? (
                <span key="title" class="tt">
                  {String(
                    tool.title ||
                      tool.command.split(String.fromCharCode(10))[0],
                  )}
                </span>
              ) : null}
              <small
                key="meta"
                data-start={running ? start : undefined}
                data-limit={
                  running
                    ? (limit.timeout_seconds ?? (limit.timeout_ms / 1000 || 60))
                    : undefined
                }
              >
                {running
                  ? clock(start, limit)
                  : [
                      tool.error
                        ? "Failed"
                        : !step.pending && tool.out == null && t.busy
                          ? "Running"
                          : "",
                      direct && tool.startedMs != null
                        ? "+" + spanMs(tool.startedMs)
                        : "",
                      tool.ms != null ? spanMs(tool.ms) : "",
                    ]
                      .filter(Boolean)
                      .join(" · ")}
              </small>
            </div>
            {step.pending ? null : (
              <div key="pair" class="trace-pair">
                <div key="in">
                  <h5 key="label">{shell ? "Command" : "Input"}</h5>
                  <pre key="text">
                    {String(shell ? tool.command : tool.args || "Unavailable")}
                  </pre>
                </div>
                <div key="out">
                  <h5 key="label">Output</h5>
                  <pre key="text" data-live-id={running || undefined}>
                    {String(
                      running
                        ? t.liveCommandsById?.[running] || silent
                        : (tool.out ??
                            (t.busy ? "Waiting for output…" : "Unavailable")),
                    )}
                  </pre>
                </div>
              </div>
            )}
            {/* Owner 20 Dec: a picture the tool returned shows in its step; a click shows it full size. */}
            {tool.images?.length ? (
              <div key="images" class="trace-images">
                {tool.images.map((image, k) => (
                  <button
                    key={"image" + k}
                    type="button"
                    class="trace-image"
                    data-trace-image={image.src}
                    title={"Show " + image.name + " full size"}
                  >
                    <img
                      key="img"
                      src={image.src}
                      alt={image.name}
                      loading="lazy"
                    />
                  </button>
                ))}
              </div>
            ) : null}
          </div>
        );
      };
      // Tools whose run times overlap ran together: one box per group.
      const groups = [];
      const ordered = [...runs].sort(
        (a, b) => (a.startedMs ?? Infinity) - (b.startedMs ?? Infinity),
      );
      for (const tool of ordered) {
        const start = tool.startedMs,
          end = start != null ? start + (tool.ms || 0) : null,
          last = groups.at(-1);
        if (last && start != null && last.end != null && start < last.end) {
          last.tools.push(tool);
          last.end = Math.max(last.end, end);
        } else groups.push({ tools: [tool], end });
      }
      const tools = groups.map((g, n) => (
        <div key={"group:" + n} class="trace-tools">
          {direct && g.tools.length > 1 ? (
            <p key="overlap" class="trace-meta">
              Overlapping tool runs
            </p>
          ) : null}
          {g.tools.map(toolNode)}
        </div>
      ));
      const capture = step.capture;
      // Owner 7 Dec: each step shows its own text (the last one is the final reply) and Raw replaces the formatted parts.
      const said = step.responseText || (i === all.length - 1 ? t.reply : "");
      const reply = said ? (
        <div
          key="reply"
          class="trace-said msg"
          data-trace-formatted="1"
          ref={rawHtml(chatMd(said))}
        />
      ) : null;
      // Owner 19 Dec: the steps are listed as chapters on the left; each step and tool jumps to its place.
      chapters.push({
        i,
        title: (native ? "Turn " : "Step ") + (i + 1),
        say: said
          ? said
              .replace(/[#*_`>]/g, "")
              .trim()
              .split(String.fromCharCode(10))[0]
          : "",
        tools: ordered.map((tool) => ({
          id: "trace-tool-" + i + "-" + runs.indexOf(tool),
          name: tool.name,
          bad: !!tool.error,
          title: String(
            tool.title ||
              (typeof tool.command === "string"
                ? tool.command.split(String.fromCharCode(10))[0]
                : ""),
          ),
        })),
      });
      // Owner 19 Dec: no folds inside the window: every step shows its tools, commands and output.
      return (
        <section
          key={"step:" + i}
          id={"trace-step-" + i}
          class="trace-step"
          data-lazy-step={step.pending ? String(i) : undefined}
        >
          <header key="caption" class="trace-step-head">
            <span key="title" class="trace-step-title">
              {caption}
            </span>
          </header>
          {tokenLine}
          {notes.map((note, n) => (
            <p key={"note:" + n} class="trace-meta" data-trace-formatted="1">
              {String(note.title || note.out || note.name)}
            </p>
          ))}
          {count && !native ? reply : null}
          <div
            key="raw"
            class="trace-pair"
            data-trace-raw="1"
            data-lazy-raw={step.rawPending ? String(i) : undefined}
            hidden={true}
          >
            {tracePayloadNode(
              "request",
              direct
                ? "Responses API request"
                : native && capture?.runtimeRequest
                  ? "Codex App Server input"
                  : native
                    ? "Apetown prompt"
                    : "Runtime input",
              capture?.request,
              step.rawPending
                ? "Loading…"
                : capture?.requestOmitted
                  ? "Capture exceeded the size limit or could not be serialized."
                  : step.restricted
                    ? "Private request."
                    : t.busy
                      ? "Waiting for request…"
                      : "Request unavailable.",
            )}
            {tracePayloadNode(
              "response",
              direct
                ? "Responses API response"
                : native
                  ? "Codex App Server output"
                  : "Runtime output",
              capture?.response,
              step.rawPending
                ? "Loading…"
                : capture?.responseOmitted
                  ? "Capture exceeded the size limit or could not be serialized."
                  : step.restricted
                    ? "Private response."
                    : t.busy
                      ? "Waiting for response…"
                      : "Response unavailable.",
            )}
          </div>
          {tools.length ? (
            <div key="groups" class="trace-groups">
              {tools}
            </div>
          ) : null}
          {step.pending ? (
            <p key="pending" class="mute" data-lazy-note="1">
              Loading…
            </p>
          ) : null}
          {!count || native ? reply : null}
        </section>
      );
    });
    // Owner 6 Dec: Copy reference comes first; the formatted view is the default and the runtime payloads show only in Raw.
    const chapterNav =
      chapters.length > 1 || chapters[0]?.tools.length > 2 ? (
        <nav key="chapters" class="trace-chapters" aria-label="Steps">
          <ol key="list">
            {chapters.map((c) => (
              <li key={"c" + c.i} data-chapter={"trace-step-" + c.i}>
                <button
                  key="step"
                  type="button"
                  class="chap-step"
                  data-trace-jump={"trace-step-" + c.i}
                  title={c.say || c.title}
                >
                  <span key="title">
                    {c.title +
                      (c.tools.length
                        ? " · " +
                          c.tools.length +
                          (c.tools.length === 1 ? " tool" : " tools")
                        : "")}
                  </span>
                  {c.say ? (
                    <span key="say" class="chap-say">
                      {c.say}
                    </span>
                  ) : null}
                </button>
                {c.tools.map((tool) => (
                  <button
                    key={tool.id}
                    type="button"
                    class={"chap-tool" + (tool.bad ? " bad" : "")}
                    data-trace-jump={tool.id}
                    title={tool.title || tool.name}
                  >
                    <code key="name">{tool.name}</code>
                    {tool.title ? <span key="title">{tool.title}</span> : null}
                  </button>
                ))}
              </li>
            ))}
          </ol>
        </nav>
      ) : null;
    return (
      <div class={"pcard trace" + (chapterNav ? " has-chapters" : "")}>
        {chapterNav}
        <div key="main" class="trace-main">
          <h2 key="title">Turn details</h2>
          <button key="copy" class="trace-copy" type="button" id="copy-ref">
            Copy reference
          </button>
          {jump}
          {t.deletable ? (
            <button
              key="delete"
              class="trace-copy quiet"
              type="button"
              id="delete-turn"
              style="margin-left:8px"
            >
              Delete message
            </button>
          ) : null}
          <p key="meta" class="trace-meta">
            {[
              t.model,
              t.effort,
              t.transport,
              new Date(t.at).toLocaleTimeString(),
              spanMs(t.ms),
              t.estimate ? t.estimate.map(money).join("–") : "",
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
          {steps.length || diagnostics ? (
            <label key="switch" class="sk trace-switch">
              {"Raw "}
              <input
                key="input"
                type="checkbox"
                role="switch"
                data-trace-switch="1"
                aria-label="Show raw turn details"
              />
            </label>
          ) : null}
          {t.busy && steps.length ? (
            <p key="running" class="trace-meta" role="status">
              Still running. These are the steps so far.
            </p>
          ) : null}
          {t.asleep ? (
            <p key="asleep" class="trace-meta" data-turn-asleep="">
              {asleepLine(t.asleep)}
            </p>
          ) : null}
          {t.ultraAsMax ? (
            <p key="ultra" class="trace-meta">
              {ULTRA_LINE}
            </p>
          ) : null}
          {t.switchReason || t.switched ? (
            <p key="why-switched" class="trace-meta" data-switch-reason="">
              {switchExplained(t.switchReason, t.switched)}
            </p>
          ) : null}
          {folds ? (
            <p
              key="folds"
              class="trace-meta"
              data-context-folds={String(folds)}
            >
              Earlier tool output was shortened to fit the model’s context.
            </p>
          ) : null}
          {native && steps.length ? (
            <p key="native" class="trace-meta">
              Codex reports aggregate usage for each turn. Its internal model
              request count is unavailable. Tool times measure local execution.
            </p>
          ) : null}
          {stats.length ? (
            <dl key="stats">
              {stats.map(([label, value]) => (
                <div key={label}>
                  <dt key="label">{label}</dt>
                  <dd key="value">{String(value)}</dd>
                </div>
              ))}
            </dl>
          ) : null}
          {billing && estimate ? (
            <p key="prices" class="mute">
              The estimate uses API list prices.
            </p>
          ) : null}
          <div key="input" data-trace-formatted="1">
            {tracePayloadNode(
              "payload",
              "Recorded input message",
              t.inputMessage,
            )}
          </div>
          {steps.length ? (
            steps
          ) : t.reply ? (
            <section key="reply" class="trace-step">
              <h3 key="caption">Reply</h3>
              <div
                key="said"
                class="trace-said msg"
                ref={rawHtml(chatMd(t.reply))}
              />
            </section>
          ) : (
            <p key="none" class="mute">
              {t.busy ? "Turn in progress." : "No tool calls were recorded."}
            </p>
          )}
          {t.error ? (
            <p key="error" class="bad">
              {String(t.errorSummary || t.error)}
            </p>
          ) : null}
          {diagnostics ? (
            <div key="diagnostics" data-trace-raw="1" hidden={true}>
              {tracePayloadNode("payload", "Error diagnostics", t.error)}
            </div>
          ) : null}
        </div>
      </div>
    );
  }
  let traceSpy = null;
  // The chapter list jumps to a step or tool and marks the step being read.
  // Owner 20 Dec: a step's picture shows full size over the page; a click or Esc closes it and turn details stays open.
  document.addEventListener("click", (event) => {
    const button = event.target.closest?.("button[data-trace-image]");
    if (!button) return;
    const view = document.createElement("dialog"),
      img = document.createElement("img");
    view.className = "image-full";
    img.src = button.dataset.traceImage;
    img.alt = button.querySelector("img")?.alt || "";
    view.append(img);
    view.addEventListener("click", (e) => {
      e.stopPropagation();
      view.close();
    });
    view.addEventListener("keydown", (e) => {
      if (e.key === "Escape") e.stopPropagation();
    });
    view.addEventListener("close", () => view.remove());
    (button.closest("#panel") || document.body).append(view);
    view.showModal();
  });
  function wireTraceChapters(selected) {
    if (traceSpy) panel.removeEventListener("scroll", traceSpy);
    traceSpy = null;
    const nav = pbody.querySelector(".trace-chapters");
    panel.classList.toggle("wide", !!nav);
    if (!nav) return;
    const items = [...nav.querySelectorAll("li[data-chapter]")];
    let pinned =
      items.find((item) => item.dataset.chapter === selected) ?? null;
    const mark = (current) => {
      // The list follows the reader only when the current step changes, so it never moves away under the cursor while steps load.
      const moved = !!current && !current.hasAttribute("aria-current");
      for (const li of items)
        li.toggleAttribute("aria-current", li === current);
      if (
        moved &&
        (current.offsetTop < nav.scrollTop ||
          current.offsetTop > nav.scrollTop + nav.clientHeight - 40)
      )
        nav.scrollTop = current.offsetTop - 20;
    };
    // Owner 20 Dec: a click jumps at once and marks exactly the step clicked, even the last one, which cannot scroll up to the top.
    for (const button of nav.querySelectorAll("[data-trace-jump]"))
      button.onclick = () => {
        let target = document.getElementById(button.dataset.traceJump);
        if (target && !target.getClientRects().length)
          target = target.closest(".trace-step");
        if (!target) return;
        pinned = button.closest("li[data-chapter]");
        mark(pinned);
        panel.dataset.traceJump = target.id;
        target.scrollIntoView({ block: "start", behavior: "instant" });
        target.classList.remove("trace-flash");
        void target.offsetWidth;
        target.classList.add("trace-flash");
      };
    traceSpy = () => {
      const box = panel.getBoundingClientRect();
      if (pinned) {
        const r = document
          .getElementById(pinned.dataset.chapter)
          ?.getBoundingClientRect();
        if (r && r.bottom > box.top && r.top < box.bottom) return;
        pinned = null;
      }
      let current = items[0];
      if (
        panel.scrollTop > 0 &&
        panel.scrollTop + panel.clientHeight >= panel.scrollHeight - 2
      )
        current = items.at(-1);
      else
        for (const li of items) {
          const step = document.getElementById(li.dataset.chapter);
          if (step && step.getBoundingClientRect().top <= box.top + 60)
            current = li;
        }
      mark(current);
    };
    panel.addEventListener("scroll", traceSpy, { passive: true });
    if (pinned) mark(pinned);
    else traceSpy();
  }
  function wireCopyReference(ref, selected) {
    wireTraceChapters(selected);
    const raw = pbody.querySelector("[data-trace-switch]");
    if (raw)
      raw.onchange = () => {
        const chapter = pbody.querySelector("[data-chapter][aria-current]")
          ?.dataset.chapter;
        const anchor = document.getElementById(chapter);
        const top = anchor?.getBoundingClientRect().top;
        for (const part of pbody.querySelectorAll("[data-trace-raw]"))
          part.hidden = !raw.checked;
        for (const part of pbody.querySelectorAll("[data-trace-formatted]"))
          part.hidden = raw.checked;
        if (anchor) {
          panel.scrollTop += anchor.getBoundingClientRect().top - top;
          wireTraceChapters(chapter);
        }
      };
    pbody.querySelector("#copy-ref").onclick = async (ev) => {
      try {
        await navigator.clipboard.writeText(ref);
        ev.target.textContent = "Copied";
      } catch {
        ev.target.textContent = "Copy failed";
      }
    };
  }
  document.addEventListener("click", async (e) => {
    const el = e.target.closest && e.target.closest(".tm[data-ref]");
    if (!el) return;
    if (el.dataset.turnId) {
      const request = { req: el.dataset.turnId };
      beginPanel(request);
      panelRender(panelNoteNode("Turn details", "Loading…"));
      showPanel();
      try {
        const response = await withPageToken(
          "/api/rays/" + encodeURIComponent(RAY) + "/requests",
          JSON.stringify({ turnId: request.req }),
        );
        const { turn, error } = await response.json();
        if (!response.ok) throw Error(error || "Turn unavailable");
        if (panelCard !== request) return;
        panelRender(turnTraceNode(turn));
        wireCopyReference(el.dataset.ref);
      } catch (error) {
        if (panelCard === request)
          panelRender(panelNoteNode("Turn details", error.message));
      }
      return;
    }

    const all = [...log.querySelectorAll(".tm[data-at]")],
      next = all[all.indexOf(el) + 1];
    const q =
      "from=" +
      encodeURIComponent(el.dataset.at) +
      (next ? "&to=" + encodeURIComponent(next.dataset.at) : "");
    beginPanel({ req: el.dataset.at });
    panelRender(
      <div class="pcard reqs">
        <p class="mute">Loading…</p>
      </div>,
    );
    panel.classList.toggle("wide", true);
    showPanel();
    let rows = [];
    try {
      rows =
        (
          await (
            await fetch(
              "/api/rays/" + encodeURIComponent(RAY) + "/requests?" + q,
              { cache: "no-store" },
            )
          ).json()
        ).requests || [];
    } catch {}
    const sum = (k) => rows.reduce((a, r) => a + (r[k] || 0), 0);
    const total = sum("total"),
      cached = sum("cacheRead");
    const money = (v, known) =>
      known === false
        ? "price unknown"
        : "$" + (v < 0.01 ? v.toFixed(4) : v.toFixed(2));
    panelRender(
      <div class="pcard reqs">
        <h3 key="head">
          {rows.length +
            (rows.length === 1 ? " request" : " requests") +
            " · " +
            money(
              sum("price"),
              rows.every((r) => r.priceKnown !== false),
            )}
        </h3>
        <p key="sum" class="mute">
          {fmtN(total) +
            " tokens sent in all, " +
            (total ? Math.round((100 * cached) / total) : 0) +
            "% read from the cache · " +
            fmtN(sum("output")) +
            " tokens back · list prices"}
        </p>
        {rows.length ? (
          <table key="table" class="req-table">
            <thead key="head">
              <tr key="row">
                {[
                  "Time",
                  "Sent",
                  "From cache",
                  "New to cache",
                  "Fresh",
                  "Back",
                  "Price",
                  "Ran",
                ].map((text) => (
                  <th key={text}>{text}</th>
                ))}
              </tr>
            </thead>
            <tbody key="body">
              {rows.flatMap((r, i) => [
                <tr key={"r" + i}>
                  {[
                    new Date(r.at).toLocaleTimeString([], {
                      hour: "2-digit",
                      minute: "2-digit",
                      second: "2-digit",
                    }),
                    fmtN(r.total),
                    fmtN(r.cacheRead),
                    fmtN(r.cacheWrite),
                    fmtN(r.input),
                    fmtN(r.output),
                    money(r.price || 0, r.priceKnown),
                    r.tools.length ? r.tools.join(", ") : r.text ? "reply" : "",
                  ].map((cell, j) => (
                    <td key={"c" + j}>{cell}</td>
                  ))}
                </tr>,
                r.reply || (r.toolInputs || []).length ? (
                  <tr key={"d" + i} class="req-detail">
                    <td key="cell" colspan="8">
                      {r.reply ? (
                        <div key="reply" class="req-reply">
                          {String(r.reply)}
                        </div>
                      ) : null}
                      {(r.toolInputs || []).map((x, j) => (
                        <div key={"tool" + j} class="req-tool">
                          <b key="name">{x.name}</b>
                          {" " + String(x.summary ?? "")}
                        </div>
                      ))}
                    </td>
                  </tr>
                ) : null,
              ])}
            </tbody>
          </table>
        ) : (
          <p key="none" class="mute">
            No requests recorded for this message.
          </p>
        )}
        <p key="copy">
          <button key="button" type="button" id="copy-ref">
            Copy reference
          </button>
        </p>
      </div>,
    );

    pbody.querySelector("#copy-ref").onclick = async (ev) => {
      try {
        await navigator.clipboard.writeText(el.dataset.ref);
        ev.target.textContent = "Copied";
      } catch {
        ev.target.textContent = "Copy failed";
      }
    };
  });
  // Owner 28 Nov: model switch beside Tools. Shows the model the session runs now; a different choice is saved for the
  // project and used from its next session start (the option then reads "next session").
  const modelSel = document.getElementById("model"),
    plannerEffort = document.getElementById("effort");
  // Owner 29 Nov "where is model selection?": the list takes seconds to load; show the box at once and retry on failure.
  try {
    if (modelSel && !modelSel.options.length) {
      const o = document.createElement("option");
      o.value = "default";
      o.textContent = "Model…";
      modelSel.append(o);
    }
  } catch {}
  const modelName = (m) =>
    m
      ? m
          .replace(/^claude-/, "")
          .replace(/-[0-9]{8}$/, "")
          .replace(/-([0-9]+)-([0-9]+)$/, " $1.$2")
      : "";
  async function loadModel(post) {
    if (!modelSel) return;
    try {
      const url = "/api/rays/" + encodeURIComponent(RAY) + "/model";
      const r = post
        ? await withPageToken(url, JSON.stringify(post))
        : await fetch(url, { cache: "no-store" });
      if (!r.ok) {
        modelLoaded = false;
        setTimeout(ensureModel, 15000);
        return;
      }
      const m = await r.json();
      const choices = (m.models || []).map((x) => [x.id, x.name || x.id]);
      const defaultName =
        choices.find(([id]) => id === m.defaultModel)?.[1] ||
        modelName(m.defaultModel) ||
        "Provider default";
      const options = [
        ["default", defaultName + (choices.length > 1 ? " (default)" : "")],
        ...choices.filter(([id]) => id !== m.defaultModel),
      ];
      const selected = m.saved === m.defaultModel ? "default" : m.saved;
      if (!options.some(([id]) => id === selected))
        options.push([selected, selected]);
      modelSel.replaceChildren(
        ...options.map(([value, label]) => new Option(label, value)),
      );
      modelSel.disabled = options.length === 1;
      modelSel.title =
        options.length === 1
          ? "Only one model is available for this provider"
          : "Model for the next turn";
      modelSel.value = selected;
      populateEfforts(
        plannerEffort,
        (m.models || []).find(
          (x) => x.id === (selected === "default" ? m.defaultModel : selected),
        ),
        m.effort,
      );
    } catch {
      modelLoaded = false;
      setTimeout(ensureModel, 15000);
    }
  }
  let modelLoaded = false,
    modelSave = Promise.resolve();
  if (modelSel) {
    const saveChoice = (effort) => {
      const choice = { model: modelSel.value, effort };
      modelSave = modelSave.then(() => loadModel(choice));
    };
    modelSel.onchange = () => saveChoice("");
    plannerEffort.onchange = () => saveChoice(plannerEffort.value);
  }
  // Loaded once the chat tab is first shown, not on page load.
  function ensureModel() {
    if (!modelLoaded && modelSel) {
      modelLoaded = true;
      loadModel();
    }
  }

  function rawCmd() {
    return false;
  }

  let docRequest = 0;
  async function openDocument(relative, edit = false) {
    if (!dropsEdits()) return;
    const session = { doc: relative };
    beginPanel(session);
    const request = docRequest;
    const item = ["documents", "notes", "plans", "insights", "decisions"]
      .flatMap((key) => P?.library?.[key] || [])
      .find((x) => x.path === relative) || {
      path: relative,
      title: relative.split("/").pop(),
    };
    panelRender(
      <div class="pcard pdoc">
        <h2 key="title">{String(item.title)}</h2>
        {modalLinksNode(docLink(item), docPdf(item))}
        <div key="body" class="doc-body">
          Loading document…
        </div>
      </div>,
    );
    panel.classList.toggle("wide", true);
    showPanel(true);
    const docContent = pbody.querySelector(".doc-body");
    try {
      const response = await fetch(
        API + "/doc?path=" + encodeURIComponent(relative),
        { cache: "no-store" },
      );
      // A chat link names a project document as doc:docs/x.md; when the workspace has no such file, open it from the project in view.
      if (response.status === 404 && selectedProject && request === docRequest)
        return void openSourceInPanel(
          "repo:" + selectedProject + "/" + relative,
          0,
          edit,
        );
      if (!response.ok)
        throw Error("Document unavailable (" + response.status + ")");
      const html = await response.text();
      if (request !== docRequest) return;
      const fragment = new DOMParser().parseFromString(html, "text/html");
      const data = JSON.parse(fragment.getElementById("doc-data").textContent);
      docContent.replaceChildren();
      addDocumentControls(
        session,
        docContent,
        "doc:" + relative,
        () => openDocument(relative),
        {
          edit,
          parts: data.map((part) => ({
            ref: "rays:" + part.rel,
            title: part.rel.split("/").pop(),
          })),
        },
      );
    } catch (err) {
      if (request === docRequest) docContent.textContent = err.message;
    }
  }
  pbody.addEventListener("click", (e) => {
    const a = e.target.closest(
      ".doc-body a[href], .mdoc a[href], .plinks a[href]",
    );
    if (!a || a.target || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey)
      return;
    const u = new URL(a.href, location.href);
    if (
      u.origin === location.origin &&
      (u.pathname === API + "/doc" || u.pathname === "/board/doc") &&
      u.searchParams.get("path")?.startsWith(RAY + "/")
    ) {
      e.preventDefault();
      openDocument(u.searchParams.get("path"));
    }
  });

  // Owner 2 Dec: the side tabs are only what belongs to the project: Chat, Docs, Decisions. Counts show only what
  // waits for the owner (open decisions).
  let requestedWorker = new URLSearchParams(location.search).get("worker");
  const shortDate = (v) => {
    const d = v == null ? null : new Date(v);
    return d && !isNaN(d)
      ? d.toLocaleString([], { month: "short", day: "numeric" })
      : "";
  };
  // Owner 2 Dec: "settings, skills, workers, code, and services should be in top left corner as they are shared across
  // projects". Each is a board-wide page: rows grouped by project under a plain heading; projects with nothing are left out.
  const handoffBad = (h) =>
    /fail|missing|lost|dead|stale/i.test(h.state) && !h.applied && !h.supersede;
  const TASK_LIVE = ["running", "validating", "fixing"];
  const taskFailed = (t) =>
    t.recheck ? t.recheck.exit !== 0 : t.status === "failed";
  function taskStatus(t) {
    const live = {
      planned: "Queued",
      running: "Running",
      validating: "Checking",
      fixing: "Retrying",
    }[t.status];
    if (live) return live;
    if (t.recheck)
      return t.recheck.exit === 0
        ? "Recheck passed"
        : t.recheck.exit === 2
          ? "Check could not run"
          : "Recheck failed";
    return t.status === "failed" ? "Failed" : "Complete";
  }
  function workerQueue(tasks) {
    const seen = new Set();
    const ordered = [...tasks].sort(
      (a, b) => taskPriority(a) - taskPriority(b) || taskRecency(a, b),
    );
    return ordered.map((task) => {
      const key = task.card || task.id;
      const earlier = seen.has(key);
      seen.add(key);
      return {
        task,
        earlier,
        inProgress: taskPriority(task) < 2,
        needsAttention: !earlier && taskFailed(task),
      };
    });
  }
  function modelChoice(models, sel) {
    if (/^(?:codex:)?gpt-5\.6(?:[-.]|$)/i.test(sel))
      sel = models?.find((m) => /^(?:codex:)?gpt-6\.2-sol$/.test(m.id))?.id;
    return sel;
  }
  function modelOptionNodes(models, sel) {
    sel = modelChoice(models, sel);
    const known = (models || []).some((m) => m.id === sel);
    return [
      ...(models || []).map((m) => (
        <option
          key={m.id}
          value={m.id}
          data-picked={m.id === sel ? "1" : undefined}
        >
          {m.name}
        </option>
      )),
      known || !sel ? null : (
        <option key={"own:" + sel} value={sel} data-picked="1">
          {sel}
        </option>
      ),
    ];
  }
  // A drawn select shows the option marked as picked, and remembers it as the one to go back to.
  function pickOption(select) {
    const picked = select.querySelector("option[data-picked]");
    if (picked) {
      picked.selected = true;
      picked.defaultSelected = true;
    }
  }
  // Full access: a teammate manages this workspace; the server decides what each request may do.
  function mayManage() {
    return !!P?.editEnabled || !!window.__arpehMe?.fullAccess;
  }
  const canEdit = () => !P || !!P.editEnabled;
  var SHARED = {},
    sharedBusy = {},
    codeAgain = 0;
  async function loadShared(place) {
    if (!place || place === "project" || sharedBusy[place]) return;
    sharedBusy[place] = true;
    try {
      const at = RAY;
      const r = await pollJson(
        "/api/board/shared/" + place + "?project=" + encodeURIComponent(RAY),
      );
      if (at !== RAY) return;
      const d = r.data || {};
      if (!r.ok) throw Error(d.error || "Not available");
      SHARED[place] = d;
    } catch (e) {
      SHARED[place] = { ...(SHARED[place] || {}), error: e.message };
    } finally {
      sharedBusy[place] = false;
    }
    if (place === "workers") {
      placeCounts();
      if (P && !SHARED.workers.error) {
        const tasks = projectTasksForChat(RAY, []);
        if (JSON.stringify(tasks) !== JSON.stringify(P.tasks || [])) {
          P.tasks = tasks;
          refreshBoardActivity();
        }
      }
      openRequestedActivity();
      const taskNames = JSON.stringify(
        projectTasksForChat().map((t) => [t.id, t.title]),
      );
      if (log.taskNames !== taskNames) {
        log.taskNames = taskNames;
        if (chatTurns.length) {
          const top = log.scrollTop,
            follow = log.scrollHeight - top - log.clientHeight < 60;
          drawChatLog();
          log.scrollTop = follow ? log.scrollHeight : top;
        }
      }
    }
    // Repos read their git data in the background on first ask; ask again every 5 s for a minute until it is in.
    if (
      place === "code" &&
      codeAgain < 12 &&
      (SHARED.code.projects || []).some((p) =>
        p.repos.some((r) => !r.commits.length && !r.error),
      )
    ) {
      codeAgain++;
      setTimeout(() => loadShared("code"), 5000);
    }
    if (VIEW === place) renderShared();
  }
  // Code: each project's repos with their newest commits.
  // Services: address and up/down; the row opens the service with Restart.
  function serviceState(status) {
    return (
      {
        running: "Running",
        stopped: "Stopped",
        starting: "Starting",
        crashed: "Crashed",
        unknown: "Unknown",
        unavailable: "Not answering",
        "update-pending": "Board update pending",
        "update-needed": "Needs a board update",
      }[status] || status
    );
  }
  function serviceKey(ray, s) {
    return [ray, s.host || "local", s.binding || "", s.name].join(":");
  }
  function serviceLocation(s) {
    if (s.host === "public") return "Public · live";
    if (s.binding) return "Server · live";
    if (s.forward) return "Private link to server";
    if (!s.name.startsWith("preview-")) return s.localHost || "Local";
    return (
      "Local " +
      (s.localHost && s.localHost !== "Local" ? s.localHost + " " : "") +
      "preview · for development"
    );
  }
  /** A published app that already has a server row at the same address adds its version there instead of a second row. */
  function foldPublished(services) {
    const hostOf = (s) => {
      try {
        return new URL(s.address).host;
      } catch {
        return "";
      }
    };
    const same = (a, b) =>
      a.binding &&
      b.host === "public" &&
      a.project === b.project &&
      hostOf(a) === b.name;
    return services
      .filter(
        (s) =>
          s.host !== "public" || !services.some((server) => same(server, s)),
      )
      .map((s) => {
        const app = services.find((x) => same(s, x));
        return app ? { ...s, commit: app.commit } : s;
      });
  }
  /** A port forward runs no app on this machine: it becomes the private link of the server row it leads to. */
  function foldForwards(services) {
    const target = (f) =>
      services.find(
        (s) =>
          s.binding &&
          s.port &&
          s.port === f.forward &&
          s.project === serviceProject(f)?.id,
      );
    const links = new Map(
      services
        .filter((s) => s.forward)
        .map((f) => [target(f), f])
        .filter(([s]) => s),
    );
    const folded = new Set(links.values());
    return services
      .filter((s) => !folded.has(s))
      .map((s) =>
        links.has(s)
          ? {
              ...s,
              privateLink:
                links.get(s).status === "running" ? links.get(s).address : null,
            }
          : s,
      );
  }
  /** When the newest status in the Services tab was read. */
  function servicesChecked() {
    return Math.max(
      0,
      ...[...publicApps, ...serverServices, ...(boardServices || [])].map(
        (s) => (s.checkedAt ? +new Date(s.checkedAt) : 0),
      ),
    );
  }
  function serviceInfo(s, latest = 0) {
    // The tab names the time of its check once; a row says its own only when it is older.
    const checked =
      s.checkedAt &&
      (!latest || latest - +new Date(s.checkedAt) > 60000) &&
      "Checked " + new Date(s.checkedAt).toLocaleTimeString();
    if (s.host === "public")
      return [
        s.http && "HTTP " + s.http,
        s.commit ? "Version " + s.commit.slice(0, 7) : "Version not recorded",
        s.version === "behind" &&
          (s.behindBy
            ? s.behindBy +
              (s.behindBy === 1 ? " newer commit" : " newer commits")
            : "Newer commits") + " not published",
        s.version === "differs" && "Not on main",
        s.publishedAt && "Published " + plainTime(s.publishedAt),
        checked,
      ]
        .filter(Boolean)
        .join(" · ");
    if (s.forward)
      return ["Server port " + s.forward, checked].filter(Boolean).join(" · ");
    const port = s.port || s.address?.match(/:(\d+)\/?$/)?.[1];
    return [
      port && "Port " + port,
      s.pid && "PID " + s.pid,
      s.commit && "Version " + s.commit.slice(0, 7),
      checked,
    ]
      .filter(Boolean)
      .join(" · ");
  }
  function serviceRowNodes(d) {
    return (d.projects || []).flatMap((p) =>
      p.services.map((x) => {
        const directory = (x.directory || "")
          .split(String.fromCharCode(92))
          .join("/");
        const parts = directory.split("/");
        const workspacePart = parts.lastIndexOf(p.ray);
        const relative = parts.slice(workspacePart + 1).join("/");
        const cwd =
          workspacePart >= 0 ? (relative ? "./" + relative : ".") : directory;
        const address =
          x.address && x.address.replace("https://", "").replace("http://", "");
        const host = address?.endsWith("/") ? address.slice(0, -1) : address;
        if (x.host) {
          const key = serviceKey(p.ray, x),
            location = serviceLocation(x),
            name = String(x.label || x.name);
          return (
            <div
              key={key}
              class={
                "lrow srow host-service" +
                (x.status === "running"
                  ? " up"
                  : ["crashed", "unavailable"].includes(x.status)
                    ? " bad"
                    : "")
              }
              data-host={x.host}
            >
              <div key="details" class="host-details">
                <div key="name" class="host-name">
                  {x.address && host === name ? (
                    <a
                      href={x.address}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      {name}
                    </a>
                  ) : (
                    <strong>{name}</strong>
                  )}
                  <span class="host-place">{location}</span>
                </div>
                <div key="facts" class="host-facts">
                  {serviceInfo(x, servicesChecked())}
                  {x.controls || x.backend === "bgrun"
                    ? " · bgrun"
                    : x.binding && !x.issue
                      ? " · Read only"
                      : ""}
                </div>
                {x.issue ? (
                  <div key="issue" class="host-issue">
                    {x.outdated
                      ? "Check the saved name and manager for " + x.name + "."
                      : x.issue}
                  </div>
                ) : null}
                {x.dashboard &&
                ["localhost", "127.0.0.1", "[::1]"].includes(
                  window.location.hostname,
                ) ? (
                  <a
                    key="dashboard"
                    class="addr"
                    href={x.dashboard}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    Private server project
                  </a>
                ) : null}
                {x.address && host !== name ? (
                  <a
                    key="url"
                    class="addr"
                    href={x.address}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {String(host)}
                  </a>
                ) : null}
                {x.privateLink &&
                ["localhost", "127.0.0.1", "[::1]"].includes(
                  window.location.hostname,
                ) ? (
                  <span key="private">
                    {x.address ? " · " : null}
                    <a
                      class="addr"
                      href={x.privateLink}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      Private link
                    </a>
                  </span>
                ) : null}
              </div>
              <span key="state" class="hs">
                {x.outdated
                  ? "Outdated link"
                  : x.forward
                    ? x.status === "running"
                      ? "Connected"
                      : "Disconnected"
                    : x.host === "public" && x.status === "running"
                      ? "Live"
                      : serviceState(x.status)}
              </span>
              {x.logs === false ? null : (
                <button
                  key="logs"
                  type="button"
                  data-svc={key}
                  aria-label={
                    (x.controls ? "Manage · " : "Logs · ") +
                    location +
                    " · " +
                    (x.label || x.name)
                  }
                >
                  {x.controls ? "Manage" : "Logs"}
                </button>
              )}
            </div>
          );
        }
        // Board design: a service row is its name, address and state; the command, folder and PID are in the opened service.
        return (
          <div
            key={p.ray + ":" + x.name}
            class={
              "lrow srow" +
              (x.status === "running"
                ? " up"
                : x.status === "crashed"
                  ? " bad"
                  : "")
            }
          >
            <button
              key="open"
              type="button"
              class="service-summary"
              data-svc={x.name}
              data-ray={p.ray}
            >
              <span
                key="name"
                class="service-name"
                title={[x.command, cwd].filter(Boolean).join(" in ")}
              >
                {String(x.label || x.name)}
              </span>
              {x.command ? (
                <code key="cmd" data-no-translate="">
                  {String(x.command).slice(0, 60)}
                </code>
              ) : null}
              {x.pid ? (
                <span key="pid" class="service-cwd">
                  {"PID " + x.pid}
                </span>
              ) : null}
            </button>
            {x.address ? (
              <a
                key="addr"
                class="addr"
                href={x.address}
                target="_blank"
                rel="noopener"
              >
                {String(host)}
              </a>
            ) : null}
            <span key="state" class="hs">
              {String(serviceState(x.status))}
            </span>
          </div>
        );
      }),
    );
  }
  function updateServiceControls(session, state) {
    if (panelCard !== session || !session.controls) return;
    session.state = state;
    for (const button of pbody.querySelectorAll("[data-remote-action]")) {
      const start = button.dataset.remoteAction === "start";
      button.hidden = start !== (state === "stopped");
      button.disabled =
        !!session.pending || !["running", "stopped"].includes(state);
    }
  }
  async function remoteServiceAction(session, action) {
    if (session.pending || !session.controls) return;
    if (
      action !== "start" &&
      !confirm(
        (action === "stop" ? "Stop " : "Restart ") +
          session.service +
          " on the live server?",
      )
    )
      return;
    session.pending = true;
    session.revision++;
    updateServiceControls(session, session.state);
    const out = pbody.querySelector("#svc-out");
    out.textContent = "Waiting for server…";
    try {
      const response = await fetch(session.url + "/" + action, {
        method: "POST",
        headers: { "x-arpeh-service": session.controls },
        signal: AbortSignal.timeout(60000),
      });
      const data = await response.json();
      if (!response.ok)
        throw Error(data.error || "Could not confirm service state.");
      if (panelCard !== session) return;
      session.state = data.status.status;
      pbody.querySelector("[data-service-state]").textContent = [
        serviceState(session.state),
        serviceInfo(data.status),
      ]
        .filter(Boolean)
        .join(" · ");
      out.textContent =
        action === "restart" ? "Restarted" : serviceState(session.state);
    } catch (error) {
      session.state = "unknown";
      out.textContent = error.message || "Refresh status before trying again.";
    } finally {
      session.pending = false;
      updateServiceControls(session, session.state);
      void loadServices();
      void loadServiceLog(session);
    }
  }
  async function loadServiceLog(session) {
    if (panelCard !== session || session.loading || session.pending) return;
    const revision = session.revision;
    session.loading = true;
    const stream = session.stream;
    const pre = pbody.querySelector("[data-service-log]");
    const notice = pbody.querySelector("[data-service-log-notice]");
    try {
      const response = await fetch(session.url + "/logs?stream=" + stream, {
        cache: "no-store",
        signal: AbortSignal.timeout(session.remote ? 25000 : 6000),
      });
      const data = await response.json();
      if (!response.ok) throw Error(data.error || "Could not read the logs.");
      if (
        panelCard !== session ||
        stream !== session.stream ||
        revision !== session.revision
      )
        return;
      if (session.remote && data.status) {
        if (data.status.controls !== session.controls)
          throw Error("Service link changed. Refresh status.");
        updateServiceControls(session, data.status.status);
        pbody.querySelector("[data-service-state]").textContent = [
          serviceState(data.status.status),
          serviceInfo(data.status),
        ]
          .filter(Boolean)
          .join(" · ");
      }
      const keepTail = pre.scrollHeight - pre.scrollTop - pre.clientHeight < 30;
      const next =
        data.output ||
        (stream === "history"
          ? "No output recorded."
          : "No " + stream + " output recorded.");
      if (pre.textContent !== next) pre.textContent = next;
      notice.textContent = data.notice || "";
      notice.hidden = !data.notice;
      if (keepTail) pre.scrollTop = pre.scrollHeight;
    } catch (error) {
      if (
        panelCard === session &&
        stream === session.stream &&
        revision === session.revision
      ) {
        if (session.remote) {
          pre.textContent = "Server logs unavailable.";
          updateServiceControls(session, "unknown");
          pbody.querySelector("[data-service-state]").textContent =
            "Unknown · Checked " + new Date().toLocaleTimeString();
        }
        notice.textContent = error.message;
        notice.hidden = false;
      }
    } finally {
      session.loading = false;
      if (
        panelCard === session &&
        (stream !== session.stream || revision !== session.revision)
      )
        void loadServiceLog(session);
    }
  }
  function openService(ray, name, selected) {
    const p = ((SHARED.services || {}).projects || []).find(
      (x) => x.ray === ray,
    );
    const s = selected || p?.services.find((x) => x.name === name);
    if (!s) return;
    const remote = !!s.binding;
    const route = remote
      ? "/remote-services/" + encodeURIComponent(s.binding)
      : "/services/" + encodeURIComponent(name);
    const session = {
      service: name,
      remote,
      controls: remote && s.controls,
      revision: 0,
      url: "/api/rays/" + encodeURIComponent(ray) + route,
      stream: (s.managed || remote) && !s.separateLogs ? "history" : "stdout",
      managed: !remote && s.managed,
      restarts: !remote && (s.managed || s.approved),
    };
    beginPanel(session);
    panel.classList.add("wide");
    const status = [
      serviceState(s.status),
      s.pid ? "PID " + s.pid : "",
      s.since ? "Started " + plainTime(s.since) : "",
      s.restarts
        ? s.restarts + (s.restarts === 1 ? " restart" : " restarts")
        : "",
    ].filter(Boolean);
    const tabs = [
      ["stdout", "Output (stdout)"],
      ["stderr", "Errors (stderr)"],
      ["history", "History"],
    ];
    const title = s.host
      ? (session.controls ? "Manage · " : "Logs · ") +
        serviceLocation(s) +
        " · " +
        (s.label || s.name)
      : String(s.label || s.name);
    panelRender(
      <div class="pcard service-detail">
        <h2 key="title">{title}</h2>
        <p key="status" class="ctx" data-service-state="1">
          {remote
            ? [serviceState(s.status), serviceInfo(s)]
                .filter(Boolean)
                .join(" · ")
            : status.join(" · ")}
        </p>
        {s.host ? (
          <code key="identity" class="host-facts">
            {session.controls || s.name}
          </code>
        ) : null}
        {s.address ? (
          <p key="addr">
            <a href={s.address} target="_blank" rel="noopener">
              {s.address}
            </a>
          </p>
        ) : null}
        {s.command ? (
          <pre key="cmd" class="codeblock service-command">
            {s.command}
          </pre>
        ) : null}
        {s.directory ? (
          <p key="dir" class="ctx">
            <code>{s.directory}</code>
          </p>
        ) : null}
        {s.lastExit ? (
          <p key="exit" class="ctx">
            {"Last exit · " + s.lastExit}
          </p>
        ) : null}
        <div
          key="controls"
          class="service-log-controls"
          role="group"
          aria-label="Log stream"
        >
          {tabs.map(([stream, label]) => (
            <button
              key={stream}
              type="button"
              data-log-stream={stream}
              aria-pressed={String(stream === session.stream)}
            >
              {label}
            </button>
          ))}
          <button key="refresh" type="button" data-log-refresh="1">
            Refresh
          </button>
        </div>
        <p
          key="notice"
          class="service-log-notice"
          data-service-log-notice="1"
        />
        <pre
          key="log"
          class="service-log"
          data-service-log="1"
          tabindex="0"
          aria-label="Service log"
        >
          Loading…
        </pre>
        {session.controls ? (
          <div key="remote" class="service-log-controls">
            <output id="svc-out" aria-live="polite" />
            {...["Start", "Stop", "Restart"].map((label) => (
              <button
                type="button"
                key={label}
                data-remote-action={label.toLowerCase()}
              >
                {label}
              </button>
            ))}
          </div>
        ) : null}
        {session.restarts ? (
          <div key="row" class="row">
            <output key="out" id="svc-out" aria-live="polite" />
            <button key="restart" type="button" id="svc-restart">
              Restart
            </button>
          </div>
        ) : null}
      </div>,
    );
    pbody.querySelector("[data-service-log-notice]").hidden = true;
    updateServiceControls(session, s.status);
    if (P && !mayManage())
      pbody.querySelector("#svc-restart")?.setAttribute("disabled", "");
    showPanel();
    void loadServiceLog(session);
    if (session.managed || remote) {
      const interval = session.controls ? 10000 : 3000;
      const poll = () => {
        if (panelCard !== session) return;
        if (!document.hidden) void loadServiceLog(session);
        setTimeout(poll, interval);
      };
      setTimeout(poll, interval);
    }
  }
  pbody.addEventListener("click", async (e) => {
    const session = panelCard;
    if (!session?.service) return;
    const stream = e.target.closest("[data-log-stream]");
    if (stream && stream.dataset.logStream !== session.stream) {
      session.stream = stream.dataset.logStream;
      pbody
        .querySelectorAll("[data-log-stream]")
        .forEach((button) =>
          button.setAttribute("aria-pressed", String(button === stream)),
        );
      pbody.querySelector("[data-service-log]").textContent = "Loading…";
      pbody.querySelector("[data-service-log-notice]").hidden = true;
      void loadServiceLog(session);
      return;
    }
    if (e.target.closest("[data-log-refresh]")) {
      void loadServiceLog(session);
      return;
    }
    const action = e.target.closest("[data-remote-action]");
    if (action && session.controls) {
      void remoteServiceAction(session, action.dataset.remoteAction);
      return;
    }
    const b = e.target.closest("#svc-restart");
    if (!b || !session.restarts) return;
    const out = document.getElementById("svc-out");
    b.disabled = true;
    out.textContent = "Restarting…";
    try {
      const r = await fetch(session.url + "/restart", { method: "POST" });
      const d = await r.json();
      if (!r.ok) throw Error(d.error || "Restart failed");
      out.textContent = "Restarted";
      void loadShared("services");
      void loadServiceLog(session);
    } catch (error) {
      out.textContent = error.message;
    } finally {
      b.disabled = false;
    }
  });
  // Workers: per project its roles (with the model each runs on), its tasks, live first, and today's ChatGPT jobs.
  const jobWord = (h) =>
    h.applied
      ? "applied"
      : h.supersede
        ? "set aside"
        : handoffBad(h)
          ? "failed"
          : h.state === "done"
            ? "done"
            : /queue|wait|shelf|plan/.test(h.state)
              ? "planned"
              : h.state;
  async function postRole(ray, body) {
    const err = document.getElementById("roles-err");
    if (err) err.textContent = "";
    try {
      const r = await fetch("/api/rays/" + encodeURIComponent(ray) + "/roles", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      const d = await r.json();
      if (!r.ok) throw Error(d.error || "Not saved");
      const p = ((SHARED.workers || {}).projects || []).find(
        (x) => x.ray === ray,
      );
      if (p) p.roles = d.roles || p.roles;
      return true;
    } catch (e) {
      if (err) err.textContent = e.message;
      return false;
    }
  }
  async function flipSkill(c) {
    const name = c.dataset.skill,
      on = c.checked,
      err = document.getElementById("skills-err");
    if (err) err.textContent = "";
    c.disabled = true;
    try {
      const r = await fetch(
        "/api/rays/" + encodeURIComponent(RAY) + "/skills",
        {
          method: "PUT",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ skills: { [name]: on } }),
        },
      );
      const x = await r.json();
      if (!r.ok) throw Error(x.error || "Not saved");
      const project = SHARED.skills?.projects?.find((p) => p.ray === RAY);
      if (project) project.on[name] = on;
    } catch (x) {
      c.checked = !on;
      if (err) err.textContent = x.message;
    } finally {
      c.disabled = false;
    }
  }
  function codeRowNodes(d) {
    return (d.projects || []).flatMap((p) =>
      p.repos.map((r) => (
        <div class="repo">
          <b>{String(r.name)}</b>{" "}
          <small>
            {(r.branch || "") +
              (r.dirty ? " · " + r.dirty + " uncommitted" : "") +
              (r.error ? " · " + r.error : "")}
          </small>
          {(r.commits || []).slice(0, 5).map((c) => (
            <div class="lrow">
              <a
                class="t"
                title={c.hash}
                href={
                  "/board/diff?hash=" +
                  encodeURIComponent(c.hash) +
                  "&ray=" +
                  encodeURIComponent(p.ray) +
                  "&repo=" +
                  encodeURIComponent(r.name)
                }
                data-commit="1"
              >
                {String(c.subject)}
              </a>
              <time title={c.hash}>{String(shortDate(c.at))}</time>
            </div>
          ))}
        </div>
      )),
    );
  }
  function workerRowNodes(d) {
    const edit = canEdit();
    const sections = (d.projects || []).flatMap((p) => {
      const queue = workerQueue(p.tasks);
      const roles = p.roles.map((r) => (
        <div class="lrow">
          <span class="t">{String(r.role)}</span>
          <select
            data-role={r.role}
            data-ray={p.ray}
            aria-label={"Model for " + r.role}
            disabled={edit ? undefined : true}
          >
            {modelOptionNodes(d.models, r.model)}
          </select>
        </div>
      ));
      const taskRow = ({ task: t, earlier, needsAttention }) => (
        <button
          type="button"
          class={
            "lrow trow" +
            (needsAttention
              ? " bad"
              : TASK_LIVE.includes(t.status)
                ? " live"
                : "")
          }
          data-task={t.id}
          data-ray={p.ray}
          data-earlier-task={earlier ? "1" : undefined}
        >
          <span class="t">
            {String(t.title)}
            <small>{" · " + t.role}</small>
          </span>
          <span class="hs">{String(taskStatus(t))}</span>
        </button>
      );
      const active = queue.filter((x) => x.inProgress || x.needsAttention);
      const earlier = queue.filter((x) => !x.inProgress && !x.needsAttention);
      const jobs = p.handoffs.map((job) => (
        <div
          class={"lrow hrow" + (jobWord(job) === "failed" ? " bad" : "")}
          data-job={job.name}
          data-ray={p.ray}
        >
          <span class="t">
            {String(job.name)}
            <small>{" · chatgpt"}</small>
          </span>
          <span class="hs" title={String(job.failureReason || job.state || "")}>
            {jobWord(job) +
              (job.minutes ? " · " + Math.round(job.minutes) + "m" : "")}
          </span>
          <time>
            {String(job.finishedAt || job.startedAt || "").slice(11, 16)}
          </time>
        </div>
      ));
      return [
        ...(active.length
          ? active.map(taskRow)
          : [<p class="empty">No active tasks.</p>]),
        earlier.length ? (
          <section class="worker-history content-group">
            <h3>{"Task history (" + earlier.length + ")"}</h3>
            <div
              class="scroll-pane"
              tabindex="0"
              aria-label="Task history"
              data-scroll-key={"tasks:" + p.ray}
            >
              {earlier.map(taskRow)}
            </div>
          </section>
        ) : null,
        ...jobs,
        roles.length ? (
          <div class="roles">
            <h3>Worker models</h3>
            {roles}
          </div>
        ) : null,
      ];
    });
    const add =
      edit && (d.projects || []).length ? (
        <form id="role-add" class="role-add">
          <input
            name="role"
            aria-label="Role name"
            placeholder="Role"
            maxlength="40"
            pattern="[A-Za-z0-9][A-Za-z0-9_-]*"
            required={true}
          />
          <button type="submit">Add</button>
        </form>
      ) : null;
    return [...sections, add, <p class="err" id="roles-err" />];
  }
  function skillRowNodes(d) {
    const edit = canEdit(),
      enabled = d.projects?.find((p) => p.ray === RAY)?.on || {};
    return [
      <div class="skills">
        {(d.skills || []).map((s) => (
          <label class="lrow sk">
            <span class="t">
              {String(s.name)}
              <small>
                {String(
                  s.description ||
                    (s.missing ? "Missing from the skills folder" : ""),
                )}
              </small>
            </span>
            <input
              type="checkbox"
              data-skill={s.name}
              checked={enabled[s.name] ? true : undefined}
              disabled={edit ? undefined : true}
              aria-label={s.name}
            />
          </label>
        ))}
      </div>,
      <p class="err" id="skills-err" />,
    ];
  }
  const SHARED_RENDER = {
    skills: skillRowNodes,
    workers: workerRowNodes,
    code: codeRowNodes,
    services: serviceRowNodes,
  };
  function renderShared() {
    const list = document.getElementById("shared-list");
    if (!list || VIEW === "project") return;
    const d = SHARED[VIEW];
    if (!d) {
      if (!list.dataset.view || list.dataset.view !== VIEW)
        list.replaceChildren(...tradNodes(<p class="empty">Loading…</p>));
      list.dataset.view = VIEW;
      return;
    }
    // A model select the owner is using is not redrawn under them.
    if (
      list.dataset.view === VIEW &&
      list.contains(document.activeElement) &&
      document.activeElement.matches("select,input")
    )
      return;
    const top = list.scrollTop;
    const content = (SHARED_RENDER[VIEW]?.(d) || []).filter(Boolean);
    replaceScrollNodes(
      list,
      d.error ? <p class="err">{String(d.error)}</p> : null,
      ...(content.length
        ? content
        : d.error
          ? []
          : [
              <p class="empty">
                {String(
                  {
                    services: "No services",
                    code: "No repositories",
                    workers: "No workers",
                  }[VIEW] || "",
                )}
              </p>,
            ]),
    );
    for (const select of list.querySelectorAll("select")) pickOption(select);
    if (list.dataset.view === VIEW) list.scrollTop = top;
    list.dataset.view = VIEW;
  }
  function placeCounts() {
    const d = SHARED.workers,
      i = document.getElementById("workers-count");
    if (!i || !d || !d.projects) return;
    i.textContent =
      d.projects.reduce(
        (n, p) =>
          n +
          workerQueue(p.tasks).filter((task) => task.needsAttention).length +
          p.handoffs.filter(handoffBad).length,
        0,
      ) || "";
  }
  const sharedList = document.getElementById("shared-list");
  sharedList.addEventListener("change", async (e) => {
    const c = e.target.closest("input[data-skill]");
    if (c) {
      flipSkill(c);
      return;
    }
    const s = e.target.closest("select[data-role]");
    if (s) {
      const was = [...s.options].find((o) => o.defaultSelected);
      if (
        !(await postRole(s.dataset.ray, {
          role: s.dataset.role,
          model: s.value,
        })) &&
        was
      )
        s.value = was.value;
    }
  });
  sharedList.addEventListener("submit", async (e) => {
    if (e.target.id !== "role-add") return;
    e.preventDefault();
    const f = e.target,
      role = f.elements.role.value.trim();
    if (!role) return;
    if (
      await postRole(RAY, {
        role,
        model:
          SHARED.workers?.projects?.[0]?.roles?.find((r) => r.builtIn)?.model ||
          SHARED.workers?.models?.[0]?.id,
      })
    ) {
      f.reset();
      renderShared();
    }
  });
  function openCommitDiff(commit) {
    if (!dropsEdits()) return;
    const url = new URL(commit.href);
    url.searchParams.set("embed", "1");
    beginPanel({ diff: url.href });
    panel.classList.add("wide");
    const frame = document.createElement("iframe");
    frame.className = "commit-diff-frame";
    frame.title = commit.textContent;
    frame.setAttribute("sandbox", "allow-scripts");
    frame.src = url.pathname + url.search;
    pbody.replaceChildren(frame);
    showPanel(!commit.closest(".project-history"));
  }
  sharedList.addEventListener("click", (e) => {
    if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
    const commit = e.target.closest("a[data-commit]");
    if (commit) {
      e.preventDefault();
      openCommitDiff(commit);
      return;
    }
    if (e.target.closest("a")) return;
    const row = e.target.closest("[data-task]");
    if (row) {
      const task = projectTask(row.dataset.task, row.dataset.ray);
      if (task) {
        if (
          findTaskCard(task, row.dataset.ray) ||
          row.hasAttribute("data-earlier-task")
        )
          openWorkerActivity(task.id, row.dataset.ray, task.title);
        else openTaskCard(task, row.dataset.ray);
      }
      return;
    }
    const j = e.target.closest(".hrow[data-job]");
    if (j) {
      const p = (SHARED.workers.projects || []).find(
          (x) => x.ray === j.dataset.ray,
        ),
        h = p && p.handoffs.find((x) => x.name === j.dataset.job);
      if (h) openJob(h.name, p.ray, h);
      return;
    }
    const s = e.target.closest("button[data-svc]");
    if (s) openService(s.dataset.ray, s.dataset.svc);
  });
  // The workspace library shows short previews and loads the full document when opened.
  const workspaceLibrary = document.getElementById("workspace-library");
  var DOCS = null,
    docsBusy = false,
    docsShown = 60;
  var docsOf = "",
    docsAsked = { ray: "", at: 0 };
  /** The workspace repository's own documents, beside those in its projects' repositories. */
  function workspaceDocuments() {
    if (docsOf !== RAY || !Array.isArray(DOCS)) return [];
    const line = String.fromCharCode(10);
    return DOCS.map((doc) => ({
      // A book is a folder, which only the document page opens.
      key: (/[.]md$/i.test(doc.path) ? "rays:" : "doc:") + doc.path,
      source: "rays:" + doc.path,
      name: doc.path,
      title: doc.title,
      text: "# " + doc.title + line + line + doc.preview,
      size: doc.size,
      mtime: doc.mtime,
    }));
  }
  function keepWorkspaceDocuments() {
    if (access || !workspaceView) return;
    if (docsAsked.ray === RAY && Date.now() - docsAsked.at < 15000) return;
    void loadDocs();
  }
  async function loadDocs() {
    if (docsBusy) return;
    docsBusy = true;
    const at = RAY;
    docsAsked = { ray: at, at: Date.now() };
    try {
      const r = await fetch("/api/rays/" + encodeURIComponent(RAY) + "/docs", {
        cache: "no-store",
      });
      const d = await r.json();
      if (at !== RAY) return;
      if (!r.ok) throw Error(d.error || "Documents unavailable");
      DOCS = d.items || [];
      docsOf = at;
    } catch (e) {
      if (!DOCS) DOCS = { error: e.message };
    } finally {
      docsBusy = false;
    }
    renderLibrary();
    if (workspaceView && docsOf === RAY) {
      renderDeliveryBoard();
      renderProjectDetails();
    }
  }
  const itemTime = (x) => (x.mtime != null ? x.mtime : Date.parse(x.date) || 0);
  const newest = (items) =>
    [...items].sort(
      (a, b) =>
        itemTime(b) - itemTime(a) ||
        String(b.path).localeCompare(String(a.path)),
    );
  const KIND_WORD = { note: "note", plan: "plan", insight: "insight" };
  // Owner 11 Dec: the Documents list sorts by date (default) or by size; the choice is remembered per browser.
  var docsSort = "date",
    docsFind = "",
    docsPlace;
  try {
    if (localStorage.getItem("board-docs-sort") === "size") docsSort = "size";
  } catch {}
  const docSizeText = (n) =>
    n < 1024
      ? n + " B"
      : n < 1048576
        ? (n / 1024).toFixed(n < 10240 ? 1 : 0) + " KB"
        : (n / 1048576).toFixed(1) + " MB";
  const dayOf = (x) =>
    x.mtime != null
      ? shortDate(x.mtime)
      : /^\d{4}-\d{2}-\d{2}$/.test(x.date || "")
        ? shortDate(x.date + "T12:00:00")
        : x.date || "";
  function docRowNode(x) {
    return foldRowNode(
      x,
      String(x.text || "")
        .replace(/\s+/g, " ")
        .trim(),
      "",
    );
  }
  const decisionOpen = (x) =>
    !!x?.decision &&
    (x.applicationPending || (x.state === "pending" && !x.answer));
  /** Still needs an answer: open, and not a choice the agent already took and left for review. */
  const decisionWaits = (x) => decisionOpen(x) && !choiceTaken(x.decision);
  function foldRowNode(x, preview, kind, size) {
    return (
      <a class="fold" data-doc={x.path} href={docLink(x)}>
        <span class="ft">
          {String(x.title)}
          {kind ? <i>{String(kind)}</i> : null}
        </span>
        <time>{String(dayOf(x)) + (size ? " · " + size : "")}</time>
        {preview ? <p>{String(preview)}</p> : null}
      </a>
    );
  }
  function docsRowNodes(items) {
    const sorted =
      docsSort === "size"
        ? [...items].sort((a, b) => (b.size || 0) - (a.size || 0))
        : items;
    return [
      ...sorted
        .slice(0, docsShown)
        .map((x) =>
          foldRowNode(
            x,
            x.preview,
            KIND_WORD[x.kind] || "",
            x.size != null ? docSizeText(x.size) : "",
          ),
        ),
      items.length > docsShown ? (
        <button type="button" class="quiet more" data-more="docs">
          More
        </button>
      ) : null,
    ];
  }
  function decisionRowNodes(resultId, decisions, records) {
    const row = (x) => {
      const answer = x.answer;
      const label = (options, value) =>
        options?.find((o) => o.key === value?.key)?.label ||
        value?.note ||
        value?.key ||
        "";
      const summary =
        !answer || decisionOpen(x)
          ? ""
          : answer.key === "dismissed"
            ? "Dismissed"
            : answer.answers
              ? (x.decision?.questions || [])
                  .map((q) => label(q.options, answer.answers[q.key]))
                  .filter(Boolean)
                  .join(" · ")
              : label(x.decision?.options, answer);
      return (
        <a
          class="decision-row"
          data-decision={x.id}
          href={
            placeHref("decisions") + "&decision=" + encodeURIComponent(x.id)
          }
        >
          <span class="decision-title">
            {String(x.decision?.title || "Unavailable decision")}
          </span>
          {summary ? (
            <span class="decision-choice" title={String(summary)}>
              {String(summary)}
            </span>
          ) : null}
        </a>
      );
    };
    const open = decisions.filter(decisionOpen),
      done = decisions.filter((x) => !decisionOpen(x));
    return [
      open.length ? <h3>Decisions to answer</h3> : null,
      open.length ? (
        <div
          class="scroll-pane"
          tabindex="0"
          aria-label="Decisions to answer"
          data-scroll-key={"pending:" + resultId}
        >
          {open.map(row)}
        </div>
      ) : null,
      done.length || records.length ? (
        <section class="decision-history">
          <h3>{"Decision history (" + (done.length + records.length) + ")"}</h3>
          <div
            class="scroll-pane"
            tabindex="0"
            aria-label="Decision history"
            data-decision-history={resultId}
            data-scroll-key={"decisions:" + resultId}
          >
            {done.map(row)}
            {records.map(docRowNode)}
          </div>
        </section>
      ) : null,
    ];
  }
  function renderLibrary() {
    const showDocs = VIEW === "docs";
    if (!showDocs && VIEW !== "decisions") return;
    const update = (...vnodes) => {
      const nodes = tradNodes(...vnodes),
        drawn = nodesSignature(nodes);
      if (workspaceLibrary.rendered !== drawn) {
        keepScroll(workspaceLibrary, () =>
          workspaceLibrary.replaceChildren(...nodes),
        );
        workspaceLibrary.rendered = drawn;
      }
    };
    if (!P || (showDocs && !DOCS)) return update(<p class="empty">Loading…</p>);
    if (showDocs && DOCS.error)
      return update(<p class="err">{String(DOCS.error)}</p>);
    const results = P.results || [];
    const groups =
      !showDocs && !TASK_BOARD
        ? deliveryData?.projects || results
        : results.length
          ? results
          : [{ id: "workspace", title: "" }];
    const primary = groups[0]?.id ?? "workspace";
    // Every decision belongs to a project (owner 6 Dec; older ones were moved by migrate-decisions.ts).
    const ownerOf = (x) =>
      String(x.decision?.project || decisionOwners.get(x.id) || primary);
    const docOwners = new Map(),
      decisionOwners = new Map();
    for (const result of results)
      for (const card of result.cards) {
        for (const proof of card.proofLinks || []) {
          const relative = new URL(proof.href, location.href).searchParams.get(
            "path",
          );
          if (relative)
            docOwners.set(
              relative.startsWith(RAY + "/") ? relative : RAY + "/" + relative,
              result.id,
            );
        }
        if (card.decision) decisionOwners.set(card.decision, result.id);
      }
    const docs = Array.isArray(DOCS) ? DOCS : [];
    const decisions = P.decisionInbox || [];
    const records = newest(P.library?.decisions || []);
    const content = groups
      .map(({ id, title }) => {
        const rows = (
          showDocs
            ? docsRowNodes(
                docs.filter((x) => (docOwners.get(x.path) ?? primary) === id),
              )
            : decisionRowNodes(
                String(id),
                decisions.filter((x) => ownerOf(x) === String(id)),
                id === primary ? records : [],
              )
        ).filter(Boolean);
        if (!rows.length) return null;
        return (
          <section class="library-group">
            {title ? <h2>{String(title)}</h2> : null}
            <div class={showDocs ? "library-strip" : "decision-list"}>
              {rows}
            </div>
          </section>
        );
      })
      .filter(Boolean);
    const tools =
      showDocs && docs.length > 1
        ? [
            <div class="library-tools" role="group" aria-label="Sort documents">
              {["date", "size"].map((key) => (
                <button
                  type="button"
                  data-docs-sort={key}
                  aria-pressed={String(docsSort === key)}
                >
                  {key === "date" ? "Newest" : "Largest"}
                </button>
              ))}
            </div>,
          ]
        : [];
    update(
      ...tools,
      ...(content.length
        ? content
        : [
            <p class="empty">
              {showDocs ? "No documents yet." : "No decisions yet."}
            </p>,
          ]),
    );
  }
  // Owner 27 Nov: the chat's edge can be dragged, or moved with the arrow keys; the width is remembered per browser.
  function dragEdge(grip, chat, size, kept) {
    const proj = grip?.closest?.(".proj");
    if (!grip || !proj) return;
    new ResizeObserver(() => {
      if (!grip.getClientRects().length) return;
      grip.setAttribute("aria-valuemin", "340");
      grip.setAttribute("aria-valuemax", String(proj.clientWidth - 400));
      grip.setAttribute("aria-valuenow", String(chat.offsetWidth));
      grip.setAttribute("aria-valuetext", chat.offsetWidth + " pixels");
    }).observe(chat);
    const set = (width) => {
      const px = Math.round(
        Math.max(340, Math.min(width, proj.clientWidth - 400)),
      );
      proj.style.setProperty(size, px + "px");
    };
    const keep = () => {
      const px = parseInt(proj.style.getPropertyValue(size));
      try {
        if (px) localStorage.setItem(kept, String(px));
      } catch {}
    };
    try {
      const saved = Number(localStorage.getItem(kept));
      if (saved >= 280) proj.style.setProperty(size, saved + "px");
    } catch {}
    grip.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      grip.setPointerCapture(e.pointerId);
      grip.classList.add("on");
      const move = (ev) => set(proj.getBoundingClientRect().right - ev.clientX);
      const up = () => {
        grip.classList.remove("on");
        grip.removeEventListener("pointermove", move);
        grip.removeEventListener("pointerup", up);
        grip.removeEventListener("pointercancel", up);
        keep();
      };
      grip.addEventListener("pointermove", move);
      grip.addEventListener("pointerup", up);
      grip.addEventListener("pointercancel", up);
    });
    grip.addEventListener("keydown", (e) => {
      const step = { ArrowLeft: 24, ArrowRight: -24 }[e.key];
      if (!step) return;
      e.preventDefault();
      set(chat.offsetWidth + step);
      keep();
    });
  }
  {
    const grip = document.getElementById("chat-resize"),
      dock = document.createElement("div");
    dragEdge(grip, grip?.parentElement, "--chatw", "board-chat-width");
    dock.className = "dock-resize";
    dock.tabIndex = 0;
    dock.title = "Drag to resize";
    for (const [name, value] of [
      ["role", "separator"],
      ["aria-orientation", "vertical"],
      ["aria-label", "Width of the right side"],
    ])
      dock.setAttribute(name, value);
    document.getElementById("project-layout")?.append(dock);
    dragEdge(dock, panel, "--dockw", "board-dock-width");
  }
  function projectTasksForChat(
    ray = RAY,
    fallback = ray === RAY ? P?.tasks : null,
  ) {
    return (
      SHARED.workers?.projects?.find((p) => p.ray === ray)?.tasks ||
      fallback ||
      []
    );
  }
  function projectTask(id, ray = RAY) {
    return projectTasksForChat(ray).find((t) => t.id === id);
  }
  function findTaskCard(task, ray) {
    if (ray !== RAY || !task?.card) return null;
    for (const result of P?.results || []) {
      const card = result.cards.find((c) => c.text.startsWith(task.card));
      if (card) return { result, card };
    }
    return null;
  }
  function openWorkerActivity(id, ray = RAY, title = "", view = "updates") {
    const task = projectTask(id, ray);
    const session = {
      activity: { id, ray, title },
      taskUrl:
        "/api/rays/" +
        encodeURIComponent(ray) +
        "/tasks/" +
        encodeURIComponent(id),
    };
    beginPanel(session);
    panel.classList.add("wide");
    workerTools.clear();
    const linked = findTaskCard(task, ray);
    panelRender(
      <article class="pcard worker-activity">
        <h2 key="title">{String(task?.title || title || "Worker activity")}</h2>
        {linked ? (
          <button
            key="card"
            type="button"
            class="quiet"
            data-activity-card={linked.result.id}
            data-card-index={String(linked.card.index)}
          >
            View board card
          </button>
        ) : null}
        <div key="progress" id="worker-progress" />
      </article>,
    );
    showPanel();
    startProgress(session, document.getElementById("worker-progress"), view);
  }
  pbody.addEventListener("click", (e) => {
    const card = e.target.closest("[data-activity-card]");
    if (card) {
      openCard(card.dataset.activityCard, Number(card.dataset.cardIndex));
      return;
    }
    const back = panelCard?.activityBack;
    if (back && e.target.closest("[data-activity-back]"))
      openWorkerActivity(back.id, back.ray, back.title, "tools");
  });
  function openRequestedActivity() {
    if (!requestedWorker || !projectTask(requestedWorker) || panelCard) return;
    const id = requestedWorker;
    requestedWorker = null;
    openWorkerActivity(id);
  }
  document.addEventListener("click", (e) => {
    const link = e.target.closest("a[data-worker-chat]");
    if (!link || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    openWorkerActivity(
      link.dataset.workerChat,
      link.dataset.workerRay || RAY,
      link.dataset.workerTitle,
    );
  });
  function openJob(name, ray, job) {
    const hand = job || (P.handoffs || []).find((x) => x.name === name);
    if (!hand) return;
    beginPanel({ job: name });
    const rescue = hand.state === "done-zip-missing" && P?.editEnabled;
    panelRender(
      <div class="pcard">
        <h2 key="title">{String(name)}</h2>
        <div key="ctx" class="ctx">
          {hand.state +
            (hand.minutes ? " · " + Math.round(hand.minutes) + " min" : "") +
            (hand.failureReason ? " · " + hand.failureReason : "") +
            (hand.applied
              ? " · applied " + String(hand.applied).slice(0, 7)
              : "")}
        </div>
        <div
          key="job"
          class="job"
          data-job={name}
          data-ray={ray && ray !== RAY ? ray : undefined}
        >
          <div key="l1" class="lbl">
            Request
          </div>
          <pre key="req" class="req">
            Loading request…
          </pre>
          <div key="att" class="attachments" />
          <div key="l2" class="lbl">
            Reply
          </div>
          <pre key="rep" class="rep" />
          <div key="art" class="artifacts" />
          <div key="diff" class="diff" />
          {rescue ? (
            <button key="rescue" class="rescue">
              Retry download
            </button>
          ) : null}
          {rescue ? <output key="rs" class="rescue-status" /> : null}
        </div>
      </div>,
    );
    showPanel();
    hydrateJob(pbody.querySelector(".job"));
  }
  workspaceLibrary.addEventListener("click", (e) => {
    if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
    if (e.target.closest("button[data-more]")) {
      docsShown += 60;
      renderLibrary();
      return;
    }
    const sort = e.target.closest("button[data-docs-sort]");
    if (sort) {
      docsSort = sort.dataset.docsSort;
      try {
        localStorage.setItem("board-docs-sort", docsSort);
      } catch {}
      renderLibrary();
      return;
    }
    const decision = e.target.closest("a[data-decision]");
    if (decision) {
      e.preventDefault();
      openDecision(RAY, decision.dataset.decision);
      return;
    }
    const doc = e.target.closest("a[data-doc]");
    if (doc) {
      e.preventDefault();
      openDocument(doc.dataset.doc);
    }
  });
  rpm.addEventListener("click", (e) => {
    const a = e.target.closest("a[data-doc]");
    if (a && !e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey) {
      e.preventDefault();
      openDocument(a.dataset.doc);
    }
  });
  chatBox.lines.addEventListener("keydown", (e) => {
    if (
      e.target.matches("textarea") &&
      e.key === "Enter" &&
      !e.shiftKey &&
      !e.isComposing &&
      !enterAddsLine()
    ) {
      e.preventDefault();
      compose.requestSubmit();
    }
  });
  chatBox.lines.addEventListener("input", () => {
    growChatText();
    readBox();
    paintComposer();
  });
  /** The draft whose quotes stand in the message box now. */
  let boxShows = null;
  /** Keeps what stands in the message box: the text, and the line of each quote in it. */
  function readBox() {
    const state = composerState();
    state.text = chatBox.value;
    keepDraft(state.id, state.text);
    if (boxShows !== state) return;
    const own = chatBox.quotes;
    if (!state.quotes && !own.length) return;
    state.quotes = state.sendingQuotes?.length
      ? [...state.sendingQuotes, ...own]
      : own.length
        ? own
        : undefined;
    keepQuotes(state);
  }
  function boxChanged() {
    readBox();
    const state = composerState();
    state.retry = null;
    state.status = "";
    state.error = false;
    growChatText();
    paintComposer();
  }
  // The shared places switch in place (no reload); the address follows, so Back and a pasted link work.
  const placeHref = (v) =>
    v === "project"
      ? "/board/p/" + encodeURIComponent(RAY) + (TASK_BOARD ? "?tasks=1" : "")
      : "/board/" +
        v +
        "?p=" +
        encodeURIComponent(RAY) +
        (TASK_BOARD ? "&tasks=1" : "");
  const placeTitle = {
    skills: "Skills",
    workers: "Workers",
    code: "Code",
    services: "Services",
    docs: "Documents",
    decisions: "Decisions",
    settings: "Settings",
  };
  function showView(v, push) {
    VIEW = v;
    const board = v === "project",
      showSettings = v === "settings";
    const library = v === "docs" || v === "decisions";
    rpm.hidden = !board;
    settings.hidden = !showSettings;
    document.getElementById("shared").hidden = board || showSettings || library;
    workspaceLibrary.hidden = !library;
    if (library) workspaceLibrary.setAttribute("aria-label", placeTitle[v]);
    for (const a of document.querySelectorAll("#places a[data-place]")) {
      if (a.dataset.place === v) a.setAttribute("aria-current", "page");
      else a.removeAttribute("aria-current");
    }
    document.title = (board ? RAY : placeTitle[v]) + " · board";
    if (push) {
      history.pushState({ view: v }, "", placeHref(v));
      rpm.parentElement.scrollTop = 0;
    }
    if (showSettings) loadSettings();
    else if (library) {
      if (v === "docs") loadDocs();
      renderLibrary();
    } else if (!board) {
      renderShared();
      loadShared(v);
    }
  }
  document.getElementById("places").addEventListener("click", (e) => {
    const a = e.target.closest("a[data-place]");
    if (!a || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey || e.button)
      return;
    e.preventDefault();
    showView(a.dataset.place, VIEW !== a.dataset.place);
  });
  window.addEventListener("popstate", () => {
    const v = location.pathname.split("/").at(-1);
    const place =
      Object.hasOwn(placeTitle, v) && location.pathname === "/board/" + v
        ? v
        : "project";
    if (place !== VIEW) showView(place, false);
  });
  const rowMenu = mountRowMenu();

  const chatAttachmentInput = document.getElementById("chat-image-file");
  const chatAttachButton = document.getElementById("chat-attach-image");
  const chatImageDrafts = document.getElementById("chat-image-drafts");
  const voiceFilesNote = document.getElementById("voice-files-note");
  let legacyChatAttachments = false;
  let renderedDraftImages, renderedDraftSending, renderedDraftOwner;
  const imageFormats = CHAT_IMAGE_TYPES;
  const imageCountLimit = MAX_CHAT_IMAGES;
  const imageExtensions = {
    png: "image/png",
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    gif: "image/gif",
    webp: "image/webp",
  };
  const chatFileType = (file) =>
    file.type ||
    imageExtensions[file.name.split(".").at(-1).toLowerCase()] ||
    "application/octet-stream";
  const isChatPicture = (file) => imageFormats.includes(chatFileType(file));
  const canAttachImages = () =>
    !personalOpening &&
    (!!access || !TASK_BOARD || !!activeChat || legacyChatAttachments);
  function paintChatImages(state) {
    chatAttachButton.hidden = !canAttachImages();
    chatAttachButton.disabled = state.sending;
    if (voiceFilesNote)
      voiceFilesNote.textContent = state.error
        ? state.status
        : state.images?.length
          ? "Goes with what you say next."
          : "";
    if (
      renderedDraftOwner === state &&
      renderedDraftImages === state.images &&
      renderedDraftSending === state.sending
    )
      return;
    renderedDraftOwner = state;
    renderedDraftImages = state.images;
    renderedDraftSending = state.sending;
    chatImageDrafts.hidden = !state.images?.length;
    chatImageDrafts.replaceChildren(
      ...(state.images || []).map((item) => {
        const preview = document.createElement("div");
        preview.className = "chat-image-draft";
        const shown = isChatPicture(item.file);
        const image = document.createElement(shown ? "img" : "span");
        if (shown) image.src = item.url;
        else {
          image.textContent = item.file.name;
          preview.classList.add("file");
        }
        image.alt = item.file.name || "Attached file";
        preview.title = image.alt;
        const remove = document.createElement("button");
        remove.type = "button";
        remove.textContent = "×";
        remove.onclick = () => {
          item.upload.cancel();
          state.images = state.images.filter((other) => other !== item);
          state.retry = null;
          URL.revokeObjectURL(item.url);
          paintComposer();
        };
        const bar = document.createElement("progress"),
          told = document.createElement("small");
        const paint = (item.upload.changed = () => {
          const at = item.upload.state,
            share = Math.min(1, item.upload.sent / item.file.size),
            percent = Math.floor(share * 100) + "%";
          bar.hidden = told.hidden = at === "ready";
          bar.value = share;
          bar.setAttribute("aria-label", "Uploading " + image.alt);
          told.textContent =
            at === "failed"
              ? "Not uploaded"
              : at === "waiting"
                ? "Reconnecting · " + percent
                : percent;
          preview.classList.toggle("failed", at === "failed");
          // What is still uploading can be cancelled also after Send.
          remove.disabled = state.sending && at === "ready";
          remove.setAttribute(
            "aria-label",
            (at === "ready" || at === "failed"
              ? "Remove "
              : "Cancel the upload of ") + image.alt,
          );
        });
        paint();
        preview.append(image, told, bar, remove);
        return preview;
      }),
    );
  }
  function addChatImages(files) {
    const state = composerState(),
      selected = Array.from(files);
    if (!selected.length || state.sending) return;
    const previous = state.images || [];
    let error = "";
    if (!canAttachImages()) error = "Open an agent chat to attach files.";
    else if (selected.some((file) => !file.size))
      error = "An empty file cannot be attached.";
    else if (selected.some((file) => file.size > MAX_CHAT_FILE_BYTES))
      error = tooLarge(
        selected.find((file) => file.size > MAX_CHAT_FILE_BYTES).name,
      );
    else if (previous.length + selected.length > imageCountLimit)
      error = "Attach up to four files.";
    if (!error) {
      const added = selected.map((file) => ({
        file,
        url: URL.createObjectURL(file),
        upload: uploadFile(file, chatFileType(file)),
      }));
      state.images = [...previous, ...added];
      for (const item of added)
        item.upload.ready().catch((failure) => {
          // While the message is being sent, sending tells it.
          if (state.sending || !state.images?.includes(item)) return;
          state.error = true;
          state.status = failure.message;
          if (composerState() === state) paintComposer();
        });
      state.retry = null;
      chatBox.focus();
    }
    state.error = !!error;
    state.status = error;
    paintComposer();
  }
  function clearSentImages(state, images) {
    if (state.images !== images) return;
    state.images = undefined;
    for (const item of images || []) URL.revokeObjectURL(item.url);
  }
  /** Files as a message names them, once the board has them whole. */
  async function encodeChatImages(images = []) {
    const sent = await Promise.all(
      images.map(async ({ file, upload }) => ({
        name: file.name,
        upload: await upload.ready(),
      })),
    );
    for (const { upload } of images) upload.goes();
    return sent;
  }
  // Files attached but never sent do not wait on the board for a day.
  window.addEventListener("pagehide", (event) => {
    if (event.persisted) return;
    for (const state of composerStates.values())
      for (const { upload } of state.images || []) upload.cancel();
  });
  async function chatMessageFor(state, text, images, settings = {}) {
    // Freeze the destination before awaiting a slow file upload.
    const seen = personalOpen ? seenNow() : undefined;
    if (
      seen &&
      !privateInstead &&
      !settings.resumeTurnId &&
      following &&
      !following.hidden &&
      following.dataset.following &&
      following.dataset.following === replyTarget()?.id
    )
      seen.turn = following.dataset.following;
    const quotes = state.sendingQuotes;
    if (
      state.retry?.message.text === text &&
      state.retry.images === images &&
      JSON.stringify(state.retry.quotes) ===
        JSON.stringify(state.sendingQuotes) &&
      state.retry.message.seen?.turn === seen?.turn &&
      state.retry.message.resumeTurnId === settings.resumeTurnId
    )
      return state.retry.message;
    const encoded = await encodeChatImages(images);
    const message = {
      id: crypto.randomUUID(),
      text,
      ...settings,
      ...(encoded.length ? { images: encoded } : {}),
      ...(seen ? { seen } : {}),
      ...(quotes?.length ? { quotes } : {}),
    };
    state.retry = { message, images, quotes };
    return message;
  }
  chatAttachButton.onclick = () => {
    conversation.choosing(true);
    chatAttachmentInput.click();
  };
  chatAttachmentInput.addEventListener("cancel", () =>
    conversation.choosing(false),
  );
  chatAttachmentInput.onchange = () => {
    conversation.choosing(false);
    addChatImages(chatAttachmentInput.files);
    chatAttachmentInput.value = "";
  };
  // Files can be dropped or pasted on the message box and on the voice screen.
  for (const area of [compose, document.getElementById("voice-screen")]) {
    if (!area) continue;
    area.addEventListener("dragover", (event) => {
      if (!Array.from(event.dataTransfer?.types || []).includes("Files"))
        return;
      event.preventDefault();
      const acceptsFiles = canAttachImages() && !composerState().sending;
      event.dataTransfer.dropEffect = acceptsFiles ? "copy" : "none";
      area.classList.toggle("image-drop", acceptsFiles);
    });
    area.addEventListener("dragleave", (event) => {
      if (!area.contains(event.relatedTarget))
        area.classList.remove("image-drop");
    });
    area.addEventListener("drop", (event) => {
      area.classList.remove("image-drop");
      if (!Array.from(event.dataTransfer?.types || []).includes("Files"))
        return;
      event.preventDefault();
      addChatImages(event.dataTransfer.files);
    });
    area.addEventListener("paste", (event) => {
      const files = Array.from(event.clipboardData?.files || []).filter(
        (file) => chatFileType(file)?.startsWith("image/"),
      );
      if (!files.length) return;
      event.preventDefault();
      addChatImages(files);
    });
  }
  function chatImagesHtml(images) {
    if (!images?.length) return "";
    return (
      '<div class="chat-image-message">' +
      images
        .map((image) => {
          const href =
            image.url ||
            (personalOpen
              ? "/api/personal"
              : "/api/rays/" + encodeURIComponent(RAY)) +
              "/chat-images/" +
              encodeURIComponent(image.file);
          if (!/\.(png|jpg|gif|webp)$/.test(image.file))
            return (
              '<a class="chat-file" href="' +
              esc(href) +
              '" download="' +
              esc(image.name) +
              '">' +
              esc(image.name) +
              "</a>"
            );
          return (
            '<a href="' +
            esc(href) +
            '" data-chat-image="' +
            esc(image.name) +
            '" target="_blank" rel="noopener">' +
            '<img src="' +
            esc(href) +
            '" alt="' +
            esc(image.name) +
            '" loading="lazy"></a>'
          );
        })
        .join("") +
      "</div>"
    );
  }
  document.addEventListener("click", (event) => {
    const image = event.target.closest("a[data-chat-image]");
    if (
      !image ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    )
      return;
    event.preventDefault();
    beginPanel({ chatImage: image.href });
    panel.classList.add("wide");
    panelRender(
      <div class="pcard">
        <h2 key="title">{String(image.dataset.chatImage)}</h2>
        <img
          key="image"
          class="chat-image-full"
          src={image.href}
          alt={String(image.dataset.chatImage)}
        />
      </div>,
    );
    showPanel();
  });

  const dictateButton = document.getElementById("chat-dictate");
  const dictationStatus = document.getElementById("chat-dictation-status");
  const chatDictating = () => dictation.target()?.button === dictateButton;
  function cancelChatDictation(message = "") {
    if (chatDictating()) dictation.cancel(message);
    else showDictation(dictationStatus, message);
  }
  function paintChatDictation(state) {
    dictateButton.disabled = state.sending || !!state.resetting;
    if (
      chatDictating() &&
      (dictation.target().owner !== state ||
        compose.hidden ||
        dictateButton.disabled)
    )
      cancelChatDictation();
  }
  const dictationTarget = () => {
    const owner = composerState();
    return {
      // Spoken words go where the cursor is; a conversation keeps to one field.
      field: conversation.on() ? chatText : chatBox.at(),
      button: dictateButton,
      status: dictationStatus,
      idle: "Dictate message",
      full: "The draft reached its character limit.",
      owner,
      current: () => composerState() === owner,
      written: () => {
        owner.text = chatBox.value;
        owner.retry = null;
      },
    };
  };
  const talkButton = document.getElementById("chat-talk");
  const conversation = createConversation({
    dictation,
    target: dictationTarget,
    dictating: chatDictating,
    button: talkButton,
    post: async (body, signal) => {
      const r = await withPageToken(
          "/api/personal/talk",
          JSON.stringify("text" in body ? { ...body, seen: seenNow() } : body),
          signal,
          "heard" in body,
        ),
        data = await r.json().catch(() => ({}));
      if (!r.ok) throw Error(data.error || "The board did not answer.");
      return data;
    },
    files: () => {
      const state = composerState(),
        images = state.images;
      if (!personalOpen || !images?.length) return;
      return {
        images: encodeChatImages(images),
        sent() {
          clearSentImages(state, images);
          state.retry = null;
          paintComposer();
        },
      };
    },
    saved: () => {
      if (personalOpen) void loadParallelChat();
    },
  });
  talkButton.onclick = () => conversation.toggle();
  const personalScreen = TASK_BOARD
    ? null
    : mountPersonalScreen({
        conversation,
        beside: FRAMED,
        attach: chatAttachButton,
        drafts: chatImageDrafts,
        canTalk: dictation.available,
        status: dictationStatus,
        field: chatText,
        textShown() {
          growChatText();
          requestAnimationFrame(followLatest);
          chatBox.focus();
        },
      });
  dictateButton.onclick = () => {
    if (conversation.on()) conversation.stop("", "press");
    else dictation.toggle(dictationTarget());
  };
  // Send pressed while speaking waits for the last words, then sends the whole message.
  let sendAfterDictation = false;
  compose.addEventListener(
    "submit",
    (e) => {
      if (conversation.on() && chatDictating()) {
        e.preventDefault();
        e.stopImmediatePropagation();
        void conversation.answer();
        return;
      }
      if (!chatDictating()) {
        cancelChatDictation();
        return;
      }
      e.preventDefault();
      e.stopImmediatePropagation();
      if (sendAfterDictation) return;
      sendAfterDictation = true;
      const owner = dictation.target().owner;
      void dictation.finish().then((whole) => {
        sendAfterDictation = false;
        if (whole && composerState() === owner && chatBox.value.trim())
          compose.requestSubmit();
      });
    },
    true,
  );

  // 6 Dec idle CPU: a poll sends back the ETag of the answer it holds; 304 means unchanged (no body to send or parse),
  // and the held answer is given again with changed: false.
  // Owner 23 Dec ("null is not an object"): an answer cut off partway is a failed load. It is never returned or kept.
  // With stallMs a load may take as long as it needs while data keeps arriving; it ends after that long without any.
  async function pollJson(url, { stallMs, ...init } = {}) {
    const held = (pollJson.held ??= new Map()),
      last = held.get(url);
    const stall = stallMs ? new AbortController() : null;
    let timer;
    const alive = () => {
      if (stall) {
        clearTimeout(timer);
        timer = setTimeout(() => stall.abort(), stallMs);
      }
    };
    if (stall) init.signal = stall.signal;
    try {
      alive();
      const headers = new Headers(init.headers || {});
      if (last) headers.set("if-none-match", last.tag);
      const response = await fetch(url, {
        cache: "no-store",
        ...init,
        headers,
      });
      if (response.status === 304 && last)
        return { ok: true, status: 200, data: last.data, changed: false };
      if (response.status === 304) {
        held.delete(url);
        return await pollJson(url, { stallMs, ...init });
      }
      const parts = [],
        reader = response.body?.getReader();
      for (let part; reader && !(part = await reader.read()).done;) {
        alive();
        parts.push(part.value);
      }
      let data = null;
      try {
        data = JSON.parse(await new Blob(parts).text());
      } catch (error) {
        if (response.ok) throw error;
      }
      if (response.ok && data === null) throw Error("Empty answer.");
      const tag = response.headers.get("etag");
      if (response.ok && tag) held.set(url, { tag, data });
      else held.delete(url);
      return { ok: response.ok, status: response.status, data, changed: true };
    } catch (error) {
      throw Error("Could not finish loading. Trying again.", { cause: error });
    } finally {
      clearTimeout(timer);
    }
  }
  let chatListUrl = "/api/rays/" + encodeURIComponent(RAY) + "/chats";
  const chatPicker = document.getElementById("workspace-chats");
  const workspaceLayout = document.getElementById("project-layout");
  const phoneLayout = matchMedia("(max-width:900px)");
  const newChatButton = document.getElementById("new-chat");
  const newChatDialog = document.getElementById("new-chat-dialog");
  const newChatForm = newChatDialog.querySelector("form");
  const parallelLog = document.getElementById("parallel-log");
  const parallelMeta = document.getElementById("parallel-meta");
  const parallelModel = document.getElementById("parallel-model");
  const parallelEffort = document.getElementById("parallel-effort");
  const parallelModelLabel = document.getElementById("parallel-model-label");
  const contextButton = document.getElementById("parallel-context");
  // Owner 10 Dec: the Claude subscription's 5-hour and weekly usage sits next to Context; a click opens the details.
  const quotaButton = Object.assign(document.createElement("button"), {
    type: "button",
    className: "chat-usage",
    id: "subscription-quota",
    hidden: true,
    title: "Subscriptions and usage",
  });
  // The label is the way to the subscriptions, so whoever may manage them always sees it, also without a reading.
  const seesQuota = !access && !window.__arpehMe?.guest,
    seesSubscriptions =
      seesQuota || (!access && !!window.__arpehMe?.fullAccess);
  let quotaRequest = 0,
    quotaData = null,
    quotaProvider = "",
    quotaChat = "",
    quotaModel = "",
    // Until the page knows which chat is open it reads nothing: the workspace's own figures can be the other provider's.
    quotaKnown = TASK_BOARD;
  // A window whose reset time has passed starts again from zero.
  const quotaNow = (w) =>
    !w ? null : w.resetsAt && w.resetsAt <= Date.now() ? 0 : w.percent;
  const quotaPct = (w) => (w ? Math.round(quotaNow(w)) + "%" : "–");
  function quotaReset(ms) {
    if (!ms) return "";
    const mins = Math.round((ms - Date.now()) / 60000);
    if (mins <= 0) return "has reset";
    const d = Math.floor(mins / 1440),
      h = Math.floor((mins % 1440) / 60),
      m = mins % 60;
    const left = d
      ? d + " d " + h + " h"
      : h
        ? h + " h " + m + " min"
        : m + " min";
    return (
      "resets in " +
      left +
      " · " +
      new Date(ms).toLocaleString([], {
        weekday: "short",
        hour: "2-digit",
        minute: "2-digit",
      })
    );
  }
  function drawQuotaButton() {
    // The order the board asks the subscriptions in comes with the reading.
    if (
      document.querySelector("#subscription-window[open]") &&
      workspaceSubscriptionData &&
      workspaceConnection
    )
      drawWorkspaceSubscriptions();
    else drawSubscriptionLimits();
    quotaButton.hidden = !seesSubscriptions;
    // Owner 11 Dec: a chat running on ChatGPT shows the ChatGPT subscription's limits (one weekly window on most plans).
    const q = quotaData;
    if (!q || q.pending || q.error || !(q.fiveHour || q.weekly)) {
      quotaButton.textContent =
        seesQuota && (!q || q.pending) ? "5h … · week …" : "Subscriptions";
      quotaButton.classList.remove("warn");
      return;
    }
    const label =
      q.provider === "codex"
        ? [
            q.fiveHour && "5h " + quotaPct(q.fiveHour),
            q.weekly && "week " + quotaPct(q.weekly),
          ]
            .filter(Boolean)
            .join(" · ")
        : "5h " + quotaPct(q.fiveHour) + " · week " + quotaPct(q.weekly);
    if (quotaButton.textContent !== label) quotaButton.textContent = label;
    quotaButton.classList.toggle(
      "warn",
      Math.max(quotaNow(q.fiveHour) ?? 0, quotaNow(q.weekly) ?? 0) >= 80,
    );
  }
  async function loadQuota(refresh) {
    if (!seesQuota) return drawQuotaButton();
    if (!quotaData) drawQuotaButton();
    if (!quotaKnown) return quotaData;
    const request = ++quotaRequest,
      // Empty without an open chat: the board then answers for the provider this workspace uses.
      asked = quotaProvider,
      at = RAY;
    try {
      const response = await fetch(
        "/api/board/subscription-usage?workspace=" +
          encodeURIComponent(RAY) +
          (asked ? "&provider=" + asked : "") +
          (quotaChat
            ? "&chat=" + encodeURIComponent(quotaChat)
            : quotaModel
              ? "&model=" + encodeURIComponent(quotaModel)
              : "") +
          (refresh ? "&refresh=1" : ""),
        { cache: "no-store" },
      );
      const data = await response.json();
      if (request !== quotaRequest || at !== RAY) return;
      quotaData = data;
    } catch {
      if (request !== quotaRequest || at !== RAY) return;
      if (!quotaData || quotaData.pending) {
        quotaData = { error: "Could not read the subscription usage." };
        drawQuotaButton();
      }
      return quotaData;
    }
    drawQuotaButton();
    return quotaData;
  }
  // Owner 1 Jan: each branch has its own model, so the label follows the open branch and the model chosen for it.
  function followBranch(chat, provider, model) {
    if (
      quotaKnown &&
      quotaChat === chat &&
      quotaProvider === provider &&
      quotaModel === model
    )
      return;
    quotaKnown = true;
    quotaChat = chat;
    quotaProvider = provider;
    quotaModel = model;
    quotaData = null;
    void loadQuota();
  }
  // Owner 10 Dec: after a subscription switch the label is cleared at once, then shows the new subscription's usage.
  // A reading asked for before the switch is dropped, and an open chat says first which provider it uses now.
  async function refreshSubscriptionQuota(chat) {
    quotaRequest++;
    quotaData = { pending: true };
    drawQuotaButton();
    await chat;
    return loadQuota(true);
  }
  function quotaNode(q) {
    if (q?.custom && !q.windows) return null;
    if (!q || q.pending || q.error)
      return (
        <div class="usage">
          <p key="state" class="mute">
            {q?.error || "Reading usage…"}
          </p>
        </div>
      );
    const d = workspaceSubscriptionData,
      used = q.account
        ? (q.custom ? d?.customUrls : d?.accounts)?.find(
            (a) =>
              a.id === q.account && (q.custom || a.provider === q.provider),
          )?.label || (q.account === "plan" ? workspaceConnection?.email : "")
        : q.provider === "codex"
          ? ""
          : d?.accounts?.find((a) => a.provider === "claude" && a.inUse)?.label;
    const rows = (q.windows || []).map((w, i) => {
      const p = quotaNow(w);
      return (
        <div key={"window:" + i}>
          <h3 key="name">{w.label}</h3>
          <div key="used" class="big">
            {p + "% used"}
          </div>
          <div key="bar" class="ctxbar">
            <i
              key="fill"
              style={
                "width:" +
                Math.min(100, p) +
                "%;background:var(" +
                (p >= 80 ? "--busy" : "--done") +
                ")"
              }
            />
          </div>
          <p key="reset" class="mute">
            {quotaReset(w.resetsAt) +
              (w.status && w.status !== "allowed"
                ? " · " + w.status.replace(/_/g, " ")
                : "")}
          </p>
        </div>
      );
    });
    const extra = q.extraUsage?.inUse
      ? "Extra usage beyond the plan is being used."
      : q.extraUsage?.status === "allowed"
        ? "Extra usage beyond the plan is available."
        : "Extra usage beyond the plan is off" +
          (q.extraUsage?.reason === "org_level_disabled"
            ? " (disabled for the organisation)."
            : ".");
    const at = new Date(q.at).toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
    });
    return (
      <div class="usage">
        <strong key="name" data-no-translate="">
          {(used || (q.provider === "codex" ? "ChatGPT" : "Claude")) +
            (q.custom && q.email ? " · " + q.email : "") +
            (q.provider === "codex" && q.plan ? " · " + q.plan : "")}
        </strong>
        <div key="windows" class="limit-windows">
          {rows}
        </div>
        <p key="extra" class="mute">
          {(q.provider === "codex" || q.custom ? "" : extra + " ") +
            (q.failed
              ? "Could not read it again. Last read " + readTime(q.at) + "."
              : "Read at " + at + ".")}
        </p>
      </div>
    );
  }
  /** The limits of the subscription in use, above the list in the window the label opens. */
  function drawSubscriptionLimits() {
    const host = document.getElementById("subscription-limits");
    if (!host?.closest("dialog[open]")) return;
    tradRender(seesQuota ? quotaNode(quotaData) : null, host);
  }
  // Owner 1 Jan: which model at which effort is a choice for each branch: the window holds the message box's two menus.
  const choiceMenus = [
    {
      menu: document.getElementById("subscription-model"),
      source: parallelModel,
    },
    {
      menu: document.getElementById("subscription-effort"),
      source: parallelEffort,
    },
    // A project account's page has no Subscriptions window.
  ].filter(({ menu }) => menu);
  function drawBranchChoice() {
    if (!document.querySelector("#subscription-window[open]")) return;
    document.getElementById("subscription-branch").hidden =
      parallelModelLabel.hidden;
    document.getElementById("subscription-branch-name").textContent =
      selectedCard ? "This branch" : "This chat";
    for (const { menu, source } of choiceMenus) {
      if (menu.innerHTML !== source.innerHTML)
        menu.replaceChildren(
          ...[...source.childNodes].map((node) => node.cloneNode(true)),
        );
      if (menu.value !== source.value) menu.value = source.value;
      menu.disabled = source.disabled;
    }
  }
  for (const { menu, source } of choiceMenus) {
    menu.onchange = () => {
      workspaceSubscriptionsNote("");
      source.value = menu.value;
      source.dispatchEvent(new Event("change", { bubbles: true }));
      drawBranchChoice();
    };
    new MutationObserver(drawBranchChoice).observe(source, {
      attributes: true,
      childList: true,
      subtree: true,
    });
  }
  /** The model the open branch runs on. Its provider decides which subscriptions can answer. */
  function branchModel() {
    const id = parallelModel.value;
    return {
      provider: id
        ? /^claude/i.test(id)
          ? "claude"
          : "codex"
        : quotaData?.provider ||
          quotaProvider ||
          workspaceConnection?.provider ||
          "claude",
      model: id
        ? (parallelModel.selectedOptions[0]?.textContent || id).replace(
            / · (saved|unavailable)$/,
            "",
          )
        : quotaData?.model || "",
    };
  }
  quotaButton.onclick = () => openSubscriptionWindow();
  setInterval(() => {
    if (document.visibilityState === "visible" && !quotaData?.pending)
      loadQuota();
  }, 60000);
  loadQuota();
  // Owner 8 Dec: while a turn runs the chat follows its newest step like a terminal. Scrolling up stops following and
  // shows Jump to latest; scrolling back to the bottom (or Jump to latest) follows again.
  let followLog = true,
    logBusy = false;
  const jumpLatest = Object.assign(document.createElement("button"), {
    type: "button",
    className: "quiet jump-latest",
    textContent: "Jump to latest",
    hidden: true,
  });
  parallelLog.after(jumpLatest);
  const followLatest = () => {
    followLog = true;
    jumpLatest.hidden = true;
    parallelLog.scrollTop = parallelLog.scrollHeight;
  };
  jumpLatest.onclick = followLatest;
  // Owner 10 Dec: new tool output must never move the chat the owner is reading. Only the owner's own scrolling changes
  // whether the chat follows its newest line; scroll events caused by a redraw (content that shrank or grew) are ignored.
  let drawGuard = 0,
    drawnLog = { top: -1, height: -1 };
  const nearLogEnd = () =>
    parallelLog.scrollHeight -
      parallelLog.scrollTop -
      parallelLog.clientHeight <
    60;
  // A redraw leaves the chat at a known place. Found elsewhere at the same height, it was moved by the reader, however soon after.
  const readerMoved = () =>
    parallelLog.scrollHeight === drawnLog.height &&
    Math.abs(parallelLog.scrollTop - drawnLog.top) > 1;
  const logDrawn = () => {
    drawGuard = performance.now() + 250;
    drawnLog = { top: parallelLog.scrollTop, height: parallelLog.scrollHeight };
  };
  for (const type of ["wheel", "touchmove", "pointerdown", "keydown"])
    parallelLog.addEventListener(
      type,
      () => {
        drawGuard = 0;
      },
      { passive: true },
    );
  parallelLog.addEventListener(
    "scroll",
    () => {
      if (performance.now() < drawGuard && !readerMoved()) return;
      followLog = nearLogEnd();
      jumpLatest.hidden = followLog || !logBusy || parallelLog.hidden;
    },
    { passive: true },
  );
  // Owner 7 Dec: Stop ends the running turn: its model call and commands end, the turn is recorded as stopped by the
  // owner, and what it changed is merged as at the end of any turn.
  const stopTurnButton = Object.assign(document.createElement("button"), {
    type: "button",
    id: "stop-turn",
    className: "quiet",
    textContent: "Stop",
    hidden: true,
  });
  stopTurnButton.onclick = async () => {
    const id = activeChat;
    if (!id || stopTurnButton.dataset.chat) return;
    stopTurnButton.dataset.chat = id;
    stopTurnButton.disabled = true;
    stopTurnButton.textContent = "Stopping…";
    const state = composerState(id);
    try {
      const response = await withPageToken(
        thisChatUrl(id) + "/stop",
        "{}",
        AbortSignal.timeout(6 * 60_000),
      );
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw Error(data.error || "Could not stop this turn.");
      state.status = "";
      state.error = false;
    } catch (error) {
      state.status =
        error.name === "TimeoutError"
          ? "Still stopping; it ends within a few minutes."
          : error.message;
      state.error = true;
    } finally {
      delete stopTurnButton.dataset.chat;
      paintComposer();
      void loadParallelChat();
      void loadParallelChats();
    }
  };
  const resetProjectChat = document.getElementById("reset-project-chat");
  const openSkills = document.getElementById("open-project-skills");
  openSkills.onclick = () => showProjectDetails("skills");
  const newDecision = document.getElementById("new-project-decision");
  newDecision.onclick = () =>
    openProjectRecordForm(selectedProject, "decision");
  // The first note of a project that has no document yet.
  const newNote = document.getElementById("new-project-note");
  newNote.onclick = () => openNoteForm(selectedProject);
  const noProjectAgent = document.getElementById("no-project-agent");
  const chatTitle = workspaceLayout.querySelector(".chat-title");
  const sidebarProjectHeading = document.getElementById(
    "project-sidebar-heading",
  );
  const projectConnect = document.getElementById("project-connect");
  projectConnect.onclick = (event) => {
    event.preventDefault();
    openSubscriptionWindow();
  };
  const agentMenuTrigger = document.getElementById("agent-menu-trigger");
  const agentActions = document.getElementById("agent-menu");
  // On the workspace the existing header ellipsis expands the actions in
  // the page, instead of adding a second menu alongside the commit log.
  function syncPageMenu() {
    if (!agentMenuTrigger || access || TASK_BOARD) return;
    const projectPage = !workspaceView && !selectedCard && !selectedItem;
    const controls = workspaceView
      ? "workspace-contents"
      : projectPage
        ? "project-contents"
        : "";
    const summary = agentMenuTrigger.querySelector("summary");
    if ((summary.getAttribute("aria-controls") || "") === controls) return;
    rowMenu.close(agentMenuTrigger);
    agentMenuTrigger.classList.toggle("row-menu", !controls);
    agentMenuTrigger.classList.toggle("workspace-lists", workspaceView);
    agentMenuTrigger.classList.toggle("project-lists", projectPage);
    agentMenuTrigger.classList.toggle("page-tools", !!controls);
    summary.title = workspaceView
      ? "Decisions, documents, projects and repository"
      : projectPage
        ? "Branches, repository and project actions"
        : "Agent options";
    summary.setAttribute("aria-label", summary.title);
    if (controls) summary.setAttribute("aria-controls", controls);
    else {
      summary.removeAttribute("aria-controls");
      agentMenuTrigger.append(agentActions);
    }
  }
  function showProjectActions() {
    const contents = rpm.querySelector("#project-contents");
    if (!contents || access) return;
    const onProject = agentMenuTrigger.classList.contains("project-lists");
    contents.hidden = !onProject || !agentMenuTrigger.open;
    if (onProject && agentActions.parentNode !== contents)
      contents.prepend(agentActions);
  }
  const composerStates = new Map();
  // Owner 10 Dec: the message box is as tall as its text, also when the text is put back after switching project or chat.
  let grownText = null;
  // What stands in the corner of the page keeps above the message box.
  new ResizeObserver(() =>
    document.body.style.setProperty(
      "--page-box",
      (compose.offsetHeight ? compose.offsetHeight + 10 : 0) + "px",
    ),
  ).observe(compose);
  function growChatText() {
    chatBox.grow();
    if (chatText.scrollHeight) grownText = chatBox.value;
  }
  const parallelTools = new Map();
  // Owner 28 Dec: the signed-in person's own agent, above every workspace, fills both panes. The item under it stays chosen.
  let personalChat = "",
    personalOpen = false,
    personalOpening = false;
  // Owner 31 Dec: a messenger in the bottom right corner of every page; enlarged it takes the room of the page.
  let agentPane = null,
    agentWide = false;
  function setAgentWide(on) {
    if (agentWide === on) return;
    agentWide = on;
    agentPane?.widen(on);
    destinationChanged();
    tree?.paint();
  }
  function enlargePersonal(push) {
    if (agentWide) {
      if (!push) return;
      if (history.state?.personal) return history.back();
      const url = new URL(location.href);
      url.searchParams.delete("personal");
      history.replaceState(history.state, "", url);
      return setAgentWide(false);
    }
    closeList();
    const modal = !panel.hidden && history.state?.boardModal;
    if (!panel.hidden) hidePanel();
    if (push) {
      const here = new URL(location.href);
      here.searchParams.delete("doc");
      here.searchParams.set("personal", "1");
      here.hash = "";
      history[modal ? "replaceState" : "pushState"](
        { ...history.state, boardModal: false, personal: true },
        "",
        here,
      );
    }
    setAgentWide(true);
    agentPane.focus();
  }
  let parallelChats = [],
    activeChat = "",
    activeChatData = null,
    chatSignature = "";
  let cardForNewChat = null,
    chatPickerSignature = "",
    parallelRequest = 0;
  let focusedAgentTurn = "";
  let scopedChatProject = "";
  // The topic the address, a link or the picker asks for, until the chat list has it.
  let askedTopic = new URLSearchParams(location.search).get("topic") || "";
  /** The project whose Result (?project=<id>&pane=result) opens as soon as the project is loaded. */
  const initial = JSON.parse(
    document.getElementById("project-layout")?.dataset.address || "null",
  );
  let askedResult =
    !TASK_BOARD && new URLSearchParams(location.search).get("pane") === "result"
      ? initial?.project ||
        new URLSearchParams(location.search).get("project") ||
        ""
      : "";
  let pendingStart = "";
  // null until the board has said which chat is the workspace's own agent; empty when it has none.
  var workspaceAgentChat = TASK_BOARD || access ? "" : null;
  // True while another item is being opened: the message box was already put away.
  let composerKept = false;
  const held = (url) => pollJson.held?.get(url)?.data ?? null;
  let workspaceModels,
    workspaceCatalog,
    inheritedModel = "";
  const chatModelValue = (model) =>
    model && model !== "default" ? model : inheritedModel;
  const modelPlaceholder = () => new Option("Model…", "");
  const pendingModelKey = () =>
    "apetown-model:" +
    RAY +
    ":" +
    selectedProject +
    (selectedCard ? ":" + selectedCard : "");
  const thisChatUrl = (id) =>
    (id && id === personalChat ? "/api/personal/chats" : chatListUrl) +
    "/" +
    encodeURIComponent(id);
  /** `push`: a step of its own for Back. Pressed while it is open, the button returns to the page under it. */
  async function openPersonal({ push = true } = {}) {
    if (!dropsEdits()) return;
    if (agentPane?.on()) return enlargePersonal(push);
    if (personalOpen) {
      if (!push) return;
      if (history.state?.personal) history.back();
      else openPlace(place(), { pane: paneName() });
      return;
    }
    closeList();
    const modal = !panel.hidden && history.state?.boardModal;
    if (!panel.hidden) hidePanel();
    if (VIEW !== "project") showView("project", false);
    if (push && !personalOpening) {
      const here = new URL(location.href);
      here.searchParams.delete("doc");
      here.searchParams.set("personal", "1");
      here.hash = "";
      history[modal ? "replaceState" : "pushState"](
        { ...history.state, boardModal: false, personal: true },
        "",
        here,
      );
    }
    personalOpening = !personalChat;
    if (personalOpening) personalScreen.show(true, true);
    try {
      if (!personalChat) {
        const { id } = await projectAction("/api/personal", {});
        personalChat = id;
        // Another item was opened meanwhile.
        if (!personalOpening) return;
      }
      personalOpening = false;
      personalOpen = true;
      syncProjectChat();
      tree?.paint();
      if (!wideLayout.matches) showProjectDetails("chat");
      // The pane opens with the page and leaves the keyboard where it is.
      if (FRAMED) requestAnimationFrame(followLatest);
      else personalScreen.focus();
      if (wordsWaiting) takeWords(wordsWaiting);
    } catch (error) {
      personalScreen.fail(error.message);
    }
  }
  if (TASK_BOARD) {
    workspaceLayout.classList.remove("delivery-layout");
  } else {
    sidebarProjectHeading.append(agentMenuTrigger);
    document
      .querySelector(".project-top")
      .insertBefore(
        sidebarProjectHeading,
        document.getElementById("workspace-location"),
      );
    // Owner 7 Dec: the agent's state and Context (with its size) sit in a small bar right above the message box, and
    // stay when another tab is open.
    const agentBar = document.createElement("div");
    agentBar.id = "agent-bar";
    agentBar.className = "agent-bar";
    const stateEl = document.createElement("small");
    stateEl.id = "sidebar-agent-state";
    stateEl.hidden = true;
    agentBar.append(stateEl, stopTurnButton, quotaButton, contextButton);
    compose.before(agentBar);
  }
  // Owner 31 Dec: the settings button was hard to find, so the label leads to the subscriptions on every page: next to
  // Context where a chat is open, in the top bar where there is none.
  {
    const bar = document.getElementById("agent-bar"),
      gear = document.getElementById("open-workspace-settings");
    const placeQuota = () => {
      if (bar?.getClientRects().length) {
        if (quotaButton.parentElement !== bar)
          stopTurnButton.after(quotaButton);
      } else if (gear && quotaButton.nextElementSibling !== gear)
        gear.before(quotaButton);
    };
    if (bar) new ResizeObserver(placeQuota).observe(bar);
    placeQuota();
  }
  // Phone width: the board or the chat side fills the screen; the last one chosen comes back on the next visit.
  let MOBILE_PANE_KEY = "apetown-pane:" + RAY;
  // Owner 27 Dec: no tabs. The page holds what matters; a full list opens in a window over it.
  let listKind = "",
    listUnder = null;
  const paneName = () =>
    listKind
      ? listUnder.pane
      : workspaceLayout.classList.contains("agents-view")
        ? projectDetail
        : "overview";
  // Owner 26 Dec: on a wide screen the chat is a pane of its own beside the tabs, so no tab hides it.
  const wideLayout = matchMedia(ONE_CHAT ? "not all" : "(min-width:1200px)");
  /** Room for a branch's page and its chat side by side; the tree takes its part first. */
  const branchWide = () => workspaceLayout.clientWidth >= 860;
  if (ONE_CHAT)
    new ResizeObserver(() => {
      if (dockWanted) paintDock();
      const other = branchWide() ? "card-page" : "branch-beside";
      if (workspaceLayout.classList.contains(other) && branchOpen())
        renderProjectDetails();
    }).observe(workspaceLayout);
  /** What the tabs show. Beside an open chat that is the item's first tab: a card's check, otherwise the overview. */
  function shownPane() {
    const pane = TASK_BOARD ? paneName() : fitPane(paneName());
    if (TASK_BOARD || !wideLayout.matches || pane !== "chat") return pane;
    return VIEW === "project" &&
      !workspaceView &&
      (selectedCard || selectedItem)
      ? "check"
      : "overview";
  }
  /** The open tab comes back after a reload, with Back, and on the next visit. */
  function keepPane() {
    if (history.state?.pane !== paneName())
      history.replaceState({ ...history.state, pane: paneName() }, "");
    if (FRAMED) return;
    try {
      localStorage.setItem(
        MOBILE_PANE_KEY,
        paneName() === "overview" ? "board" : "agents",
      );
    } catch {}
  }
  function setMobilePane(pane) {
    if (TASK_BOARD) return;
    if (pane !== "agents" && !wideLayout.matches) cancelChatDictation();
    workspaceLayout.classList.toggle("agents-view", pane === "agents");
    renderDeliveryBoard();
    paintProjectTabs();
    keepPane();
    replySeen();
  }
  // The tabs below are not set up yet here; they are painted with the first draw of the project.
  if (!TASK_BOARD) {
    let last = history.state?.pane || "";
    // A link to a topic or a message opens its chat and a link to an item its page, whatever tab was open last.
    const linked =
      /[?&](card|item|topic)=/.test(location.search) ||
      location.hash.startsWith("#turn-");
    try {
      if (
        ONE_CHAT
          ? !linked && !last
          : !last &&
            !linked &&
            localStorage.getItem(MOBILE_PANE_KEY) === "board"
      )
        last = "overview";
    } catch {}
    if (!last && linked) last = linkedPane(new URL(location.href));
    workspaceLayout.classList.toggle("agents-view", last !== "overview");
  }
  /** What an address without a remembered pane shows: a message or topic its chat, anything else its page. Without a personal agent, a project opens its chat. */
  function linkedPane(url) {
    const asked = url.searchParams;
    return !access &&
      !window.__arpehMe?.projectId &&
      (ONE_CHAT || asked.get("card") || asked.get("item")) &&
      !asked.get("topic") &&
      !url.hash.startsWith("#turn-")
      ? "overview"
      : "chat";
  }
  function projectChatOptionsForBoard() {
    return parallelChats.filter(
      (chat) => selectedProject && chat.projectId === selectedProject,
    );
  }
  function syncProjectChat() {
    if (TASK_BOARD) return;
    personalScreen.show(personalOpen || personalOpening, personalOpening);
    talkButton.hidden = !personalOpen;
    if (!personalOpen) conversation.stop();
    if (personalOpen) {
      chatTitle.textContent = "Personal agent";
      if (activeChat !== personalChat) selectWorkspaceChat(personalChat);
      else paintComposer();
      return;
    }
    const spot = () =>
      [
        RAY,
        workspaceView ? "" : selectedProject,
        selectedCard,
        selectedItem,
      ].join("/");
    // Owner 19 Dec: on the workspace view the chat is the workspace's own agent.
    if (workspaceView && workspaceAgentChat !== "") {
      scopedChatProject = spot();
      chatTitle.textContent = "Workspace agent";
      if (activeChat !== (workspaceAgentChat || ""))
        selectWorkspaceChat(workspaceAgentChat || "");
      else {
        // What was typed elsewhere stays there: this chat starts with its own draft.
        if (composerKept && !activeChat) chatBox.value = composerState().text;
        paintComposer();
      }
      return;
    }
    const project = deliveryData?.projects.find(
      (item) => item.id === selectedProject,
    );
    const choices = projectChatOptionsForBoard();
    const primary = choices.find((chat) => !chat.topic);
    const changed = scopedChatProject !== spot();
    const retained = !changed && choices.find((chat) => chat.id === activeChat);
    const asked = askedTopic && choices.find((chat) => chat.id === askedTopic);
    const missing = !!askedTopic && !asked && choices.length > 0;
    if (choices.length) askedTopic = "";
    const selected =
      asked ||
      retained ||
      (selectedItem
        ? itemTopic(selectedItem)
        : selectedCard
          ? cardTopic(selectedCard)
          : primary || choices[0]);
    // The tree shows the card of the topic that is open.
    if (selected) {
      selectedCard = selected.topic?.card || "";
      selectedItem = itemOf(selected);
    }
    scopedChatProject = spot();
    chatTitle.textContent =
      primary && selected && selected !== primary ? selected.title : "Agent";
    noProjectAgent.querySelector("p").textContent = project
      ? "This workspace needs an AI connection."
      : "Select a project to start a chat.";
    projectConnect.hidden = !project || !P?.editEnabled;
    // The first message about a card goes to the project chat's model, so that is the one shown before it.
    const start = selectedCard
      ? JSON.stringify([primary?.model, primary?.effort])
      : "";
    if (!selected && !activeChat && (changed || start !== pendingStart))
      showPendingModel();
    pendingStart = start;
    if (changed && !activeChat) {
      // Words typed while the page was still opening are kept.
      if (composerKept || access || !chatBox.value)
        chatBox.value = composerState().text;
      chatText.placeholder = "Message";
      chatText.setAttribute("aria-label", chatText.placeholder);
      if (!selected) {
        tradRender(
          openTask() ? (
            ONE_CHAT ? null : (
              <p class="card-lead">{String(openTask().text)}</p>
            )
          ) : selectedItem ? (
            <p class="mute">Its agent has not worked on it yet.</p>
          ) : null,
          parallelLog,
        );
      }
    }
    if ((selected?.id || "") !== activeChat)
      selectWorkspaceChat(selected?.id || "");
    else {
      paintComposer();
    }
    if (selected && !personalOpening) topicAddress(selected);
    tree?.paint();
    if (missing) {
      composerState().status =
        "That chat is no longer in this project. This is the project's own chat.";
      paintComposer();
    }
  }
  /** The address names the open card and topic, so a reload or a shared link opens them again. */
  function topicAddress(chat) {
    if (access || TASK_BOARD || workspaceView) return;
    const url = new URL(location.href),
      { slug, branch } = addresses(RAY, chat.projectId, selectedCard),
      wanted = {
        project: slug,
        card: branch,
        item: selectedItem,
        topic:
          chat.topic &&
          !(selectedCard && cardTopic(selectedCard)?.id === chat.id)
            ? chat.id
            : "",
      };
    if (
      Object.entries(wanted).every(
        ([key, value]) => (url.searchParams.get(key) || "") === value,
      )
    )
      return;
    for (const [key, value] of Object.entries(wanted))
      if (value) url.searchParams.set(key, value);
      else url.searchParams.delete(key);
    history.replaceState(history.state, "", url);
  }
  const place = () => ({
    ray: RAY,
    project: workspaceView ? "" : selectedProject,
    card: workspaceView ? "" : selectedCard,
    item: workspaceView ? "" : selectedItem,
  });
  function samePlace(a, b) {
    return ["ray", "project", "card", "item"].every(
      (key) => (a[key] || "") === (b[key] || ""),
    );
  }
  /** The open chat when the tree lists it by itself: one about no card, or an older one of a card. */
  function ownRowChat() {
    const id = askedTopic || activeChat;
    return treeList
      .find((item) => item.ray === RAY)
      ?.projects.find((item) => item.id === selectedProject)
      ?.chats?.some((chat) => chat.id === id)
      ? id
      : "";
  }
  function openTask() {
    return selectedCard && !workspaceView
      ? projectCards().find((task) => task.id === selectedCard)
      : undefined;
  }
  // Owner 26 Dec: topics are structured around the project's requirement cards.
  function projectCards() {
    const project = deliveryData?.projects.find(
      (item) => item.id === selectedProject,
    );
    return (project?.tasks || []).filter((task) => !task.archived);
  }
  /** The topic of a card; the most recently used one when several are about it. */
  function cardTopic(card) {
    return parallelChats
      .filter((chat) => chat.topic?.card === card)
      .sort((a, b) =>
        String(b.updatedAt || "").localeCompare(String(a.updatedAt || "")),
      )[0];
  }
  function itemOf(chat) {
    const item = chat?.topic?.item;
    return item?.kind === "document" ? "document:" + item.path : "";
  }
  /** The chat that is the log of a document's agent. */
  function itemTopic(item, project = selectedProject) {
    return parallelChats
      .filter((chat) => chat.projectId === project && itemOf(chat) === item)
      .sort((a, b) =>
        String(b.updatedAt || "").localeCompare(String(a.updatedAt || "")),
      )[0];
  }
  function itemsOfProject(id) {
    return (
      treeList
        ?.find((item) => item.ray === RAY)
        ?.projects.find((item) => item.id === id)?.items || []
    );
  }
  function itemTitle(id) {
    return (
      itemsOfProject(selectedProject).find((item) => item.id === id)?.name ||
      id.slice(id.indexOf(":") + 1)
    );
  }
  function improveBar() {
    let bar = document.getElementById("item-agent");
    if (!bar) {
      bar = document.createElement("div");
      bar.id = "item-agent";
      bar.hidden = true;
      bar.append(...tradNodes(...improveNodes()));
      compose.after(bar);
    }
    return bar;
  }
  /** The button that starts the agent of the open item, and why it did not start. */
  function improveNodes() {
    return [
      <button key="improve" type="button" data-improve="" hidden>
        Improve
      </button>,
      <output key="improve-error" data-improve-error="" role="status" />,
    ];
  }
  function paintImprove() {
    if (TASK_BOARD) return;
    const bar = improveBar(),
      on = itemOpen() && canTalk(),
      here = [RAY, selectedProject, selectedCard, selectedItem].join("|"),
      now = bar.started?.here === here ? bar.started : null,
      chat = selectedItem ? itemTopic(selectedItem) : cardTopic(selectedCard),
      busy = !!(now?.sending || chat?.busy || chat?.queued),
      task = openTask(),
      lane = task ? taskLane(task) : "",
      step = task?.branch,
      label = busy
        ? "Working…"
        : step?.stage === "goal"
          ? step.asked
            ? "Confirm goal"
            : "Prepare"
          : step && (step.stage === "merge" || lane === "passing")
            ? "Merge"
            : lane === "failing"
              ? "Fix"
              : lane === "unbuilt"
                ? "Build"
                : "Improve";
    // Beside the page the button stands on the page itself.
    bar.hidden = !on || ONE_CHAT || wideLayout.matches;
    for (const button of document.querySelectorAll("[data-improve]")) {
      button.hidden = !on;
      button.disabled = busy;
      if (button.textContent !== label) button.textContent = label;
    }
    for (const line of document.querySelectorAll("[data-improve-error]"))
      if (line.textContent !== (now?.error || ""))
        line.textContent = now?.error || "";
  }
  async function improveOpenItem() {
    const project = selectedProject,
      card = selectedCard,
      item = selectedItem,
      cut = item.indexOf(":"),
      started = {
        here: [RAY, project, card, item].join("|"),
        sending: true,
        error: "",
      };
    improveBar().started = started;
    paintImprove();
    try {
      await projectAction(deliveryUrl + "/" + project + "/topics", {
        improve: true,
        ...(item
          ? { item: { kind: item.slice(0, cut), path: item.slice(cut + 1) } }
          : { card }),
      });
      await loadParallelChats();
      void loadParallelChat();
    } catch (error) {
      started.error = error.message;
    } finally {
      started.sending = false;
      paintImprove();
    }
  }
  document.addEventListener("click", (e) => {
    if (e.target.closest?.("[data-improve]")) void improveOpenItem();
  });
  /** A document fills the page; it is drawn again when its file changed, never while someone edits it. */
  function drawItemPage(project) {
    const item = selectedItem,
      path = item.slice("document:".length),
      file = (project.previews || []).find((one) => one.name === path),
      key = [RAY, project.id, item].join("|"),
      last = projectDetails.itemSession,
      same = last?.key === key && projectDetails.contains(last.host),
      chat = itemTopic(item),
      // A page the project list does not name is read again when its agent ends a turn.
      version = String(
        file?.version ??
          (chat?.busy ? (same ? last.version : "") : chat?.updatedAt || ""),
      );
    if (same && (last.editing || last.version === version)) return;
    const host = document.createElement("div"),
      session = { key, version, host, editing: false };
    projectDetails.itemSession = session;
    host.className = "pcard item-page";
    host.append(
      ...tradNodes(
        <div class="item-head">
          <h2>{itemTitle(item)}</h2>
          <small>{path}</small>
          {improveNodes()}
        </div>,
        <div class="board-document" />,
      ),
    );
    projectDetails.replaceChildren(host);
    const ref = "repo:" + project.id + "/" + path;
    mountDocumentTabs({
      heading: host.querySelector(".item-head"),
      documentBody: host.querySelector(".board-document"),
      workspace: RAY,
      parts: [{ ref }],
      editable: mayEditDocuments(),
      isOpen: () =>
        projectDetails.itemSession === session && projectDetails.contains(host),
      setEditing: (editing) => {
        session.editing = editing;
      },
      copyReference: (button) =>
        void copyDocumentReference(documentReference(ref).href, button),
      reference: documentReference,
      openSource: (source) => void openSourceInPanel(source, 0, true),
      openLinked: (source, line) => void openSourceInPanel(source, line),
      async saveSource(url, change) {
        await projectAction(url, change);
        documentPreviews.clear();
        projectDetails.itemSession = null;
        renderProjectDetails();
        void loadDeliveryBoard();
      },
      removable: mayEditDocuments() ? [ref] : [],
      async remove(url, change) {
        await projectAction(url, change);
        if (projectDetails.itemSession === session) {
          projectDetails.itemSession = null;
          openPlace({ ray: RAY, project: project.id }, { push: false });
        }
        await documentGone();
      },
    });
  }
  /** Owner 31 Dec: a branch has a chat of its own, so its page has a message box. One of its messages opened as a page
   * is answered from the personal agent. */
  function branchOpen() {
    return itemOpen() && !!selectedCard && !messageOpen();
  }
  /** The agent of a document is followed, not written to. */
  function logOnly() {
    return itemOpen() && !selectedCard;
  }
  /** A branch or a document is open, not a project or workspace. */
  function itemOpen() {
    return (
      !access &&
      !TASK_BOARD &&
      !personalOpen &&
      !workspaceView &&
      !window.__arpehMe?.projectId &&
      !!(selectedCard || selectedItem)
    );
  }
  /** Discuss on a card opens the card's own chat. */
  function discussCard(button, card, project) {
    button.closest("details")?.removeAttribute("open");
    openPlace({ ray: RAY, project, card });
    chatBox.focus();
  }
  const canTalk = () =>
    !access && (!!P?.editEnabled || !!window.__arpehMe?.guest);
  function loadWorkspaceModels() {
    workspaceModels ??= access
      ? access.models()
      : fetch("/api/rays/" + encodeURIComponent(RAY) + "/model", {
          cache: "no-store",
          signal: AbortSignal.timeout(7000),
        })
          .then(async (response) => {
            if (!response.ok) throw Error("Could not load models.");
            return response.json();
          })
          .catch((error) => {
            workspaceModels = undefined;
            throw error;
          });
    return workspaceModels;
  }
  function populateEfforts(select, model, saved) {
    const labels = {
      none: "None",
      minimal: "Minimal",
      low: "Low",
      medium: "Medium",
      high: "High",
      xhigh: "Extra high",
      max: "Maximum",
      ultra: "Ultra",
    };
    const efforts = model?.efforts || [];
    select.replaceChildren(
      ...efforts.map((level) => new Option(labels[level] || level, level)),
    );
    select.parentElement.hidden = !efforts.length;
    // A chat saved on Ultra runs on the highest level ChatGPT accepts.
    if (saved === "ultra" && !efforts.includes(saved)) saved = "max";
    select.value = efforts.includes(saved)
      ? saved
      : efforts.includes("low")
        ? "low"
        : efforts[0] || "";
  }
  function modelEfforts(select, model, effort) {
    populateEfforts(
      select,
      workspaceCatalog?.models?.find(
        (entry) => entry.id === chatModelValue(model),
      ),
      effort,
    );
  }
  function pendingChatChoice(state) {
    const entry = workspaceCatalog?.models?.find(
      (item) => item.id === (state.model || inheritedModel),
    );
    if (!entry) return {};
    // A card's chat starts on the project chat's model; only a choice made for the card itself is sent.
    if (state.id.startsWith("card:"))
      return state.model
        ? {
            model: entry.id,
            effort: entry.efforts?.includes(state.effort) ? state.effort : "",
          }
        : {};
    const model = entry.id !== inheritedModel ? entry.id : "";
    const effort = entry.efforts?.includes(state.effort) ? state.effort : "";
    return model || effort ? { model: model || "default", effort } : {};
  }
  function clearPendingChoice(state, project) {
    state.model = state.effort = undefined;
    const key =
      "apetown-model:" +
      state.ray +
      ":" +
      project +
      (state.id.startsWith("card:") ? state.id.slice(4) : "");
    try {
      sessionStorage.removeItem(key);
      sessionStorage.removeItem(key + ":effort");
    } catch {}
  }
  async function populateChatModels(select, model, isCurrent = () => true) {
    const catalog = await loadWorkspaceModels();
    if (!isCurrent()) return;
    workspaceCatalog = catalog;
    inheritedModel =
      catalog.saved && catalog.saved !== "default"
        ? catalog.saved
        : catalog.defaultModel || "";
    fillModelMenu(select, catalog.models || [], chatModelValue(model));
  }
  function syncChatModel(model, effort, rebuild = false) {
    const id = chatModelValue(model);
    if (workspaceCatalog && (rebuild || parallelModel.value !== id))
      fillModelMenu(parallelModel, workspaceCatalog.models, id);
    modelEfforts(parallelEffort, model, effort);
    drawBranchChoice();
  }
  async function changeChatModel() {
    const id = activeChat,
      data = activeChatData,
      state = composerState(),
      model = parallelModel.value;
    modelEfforts(parallelEffort, model, parallelEffort.value);
    const effort = parallelEffort.value;
    if (!id && !TASK_BOARD) {
      state.model = model;
      state.effort = effort;
      fillModelMenu(parallelModel, workspaceCatalog.models, model);
      try {
        sessionStorage.setItem(pendingModelKey(), model);
        sessionStorage.setItem(pendingModelKey() + ":effort", effort);
      } catch {}
      followBranch("", "", model === inheritedModel ? "" : model);
      drawBranchChoice();
      return;
    }
    if (!id || !data || state.modelSaving) return;
    state.modelSaving = true;
    if (state.error) {
      state.error = false;
      state.status = "";
    }
    parallelModel.disabled = parallelEffort.disabled = true;
    paintComposer();
    try {
      if (access) {
        await access.choose(model, effort);
        activeChatData.model = model;
        activeChatData.effort = effort;
        return;
      }
      const response = await withPageToken(
        thisChatUrl(id) + "/model",
        JSON.stringify({ model, effort }),
        AbortSignal.timeout(15000),
      );
      const body = await response.json();
      if (!response.ok) throw Error(body.error || "Could not save the model.");
      if (activeChat === id && activeChatData) {
        activeChatData.model = body.model;
        activeChatData.effort = body.effort;
      }
      state.status = "";
    } catch (error) {
      state.status = error.message;
      state.error = true;
    } finally {
      state.modelSaving = false;
      if (activeChat === id) {
        syncChatModel(activeChatData?.model, activeChatData?.effort, true);
        parallelModel.disabled = parallelEffort.disabled = false;
        paintComposer();
        if (!state.error) void loadParallelChat();
        else if (!access && subscriptionWindow.open)
          workspaceSubscriptionsNote(state.status, true);
      }
    }
  }
  parallelModel.onchange = () => changeChatModel();
  parallelEffort.onchange = () => changeChatModel(true);

  // Owner 10 Dec: an unsent message stays with its chat in this browser, so it is still there after switching workspace
  // (a page load) and coming back. Sending or emptying the box removes it.
  /** Words typed to the personal agent belong to no workspace; no workspace name can hold an @. */
  function draftRay(id) {
    return id && id === personalChat ? "@personal" : RAY;
  }
  const draftKey = (id) => "apetown-draft:" + draftRay(id) + ":" + id;
  function savedDraft(id) {
    if (access) return "";
    try {
      const text = localStorage.getItem(draftKey(id)) || "";
      // A first message is saved under its project or card; the chat that opens for it settles that one.
      return text &&
        !String(id).includes(":") &&
        sentDraft(id)?.message.text === text
        ? ""
        : text;
    } catch {
      return "";
    }
  }
  function keepDraft(id, text, ray = draftRay(id)) {
    if (access) return;
    try {
      const key = "apetown-draft:" + ray + ":" + id;
      if (text) localStorage.setItem(key, text);
      else {
        localStorage.removeItem(key);
        localStorage.removeItem(sentDraftKey(id, ray));
      }
    } catch {}
  }
  // Owner 26 Dec: a message sent just before its page closed came back as a draft although the board had it. The text
  // stays saved until the board confirms the message; a page opened before that asks the chat whether it arrived.
  const sentDraftKey = (id, ray = draftRay(id)) =>
    "apetown-draft-sent:" + ray + ":" + id;
  function sentDraft(id) {
    try {
      return JSON.parse(localStorage.getItem(sentDraftKey(id)) || "null");
    } catch {
      return null;
    }
  }
  // The quotes in the message box are kept beside its draft and leave with the message that took them.
  function quotesKey(id, ray) {
    return "apetown-draft-quotes:" + ray + ":" + id;
  }
  function storedQuotes(id, ray) {
    try {
      const list = JSON.parse(
        localStorage.getItem(quotesKey(id, ray)) || "null",
      );
      return Array.isArray(list) && list.length ? list : undefined;
    } catch {
      return undefined;
    }
  }
  function withoutQuotes(list, gone) {
    if (!gone?.length) return list?.length ? list : undefined;
    // The same quote may have moved to another line since.
    const key = (quote) => JSON.stringify({ ...quote, pos: undefined }),
      left = new Set((gone || []).map(key)),
      rest = (list || []).filter((quote) => !left.has(key(quote)));
    return rest.length ? rest : undefined;
  }
  function keepQuotes({ id, ray, quotes }) {
    if (access) return;
    try {
      if (quotes?.length)
        localStorage.setItem(quotesKey(id, ray), JSON.stringify(quotes));
      else localStorage.removeItem(quotesKey(id, ray));
    } catch {}
  }
  function savedQuotes(id) {
    if (access) return undefined;
    const stored = storedQuotes(id, draftRay(id)),
      sent = stored && sentDraft(id)?.message;
    try {
      // Sent just before the page closed: the chat says whether they arrived.
      if (sent && localStorage.getItem(draftKey(id)) === sent.text)
        return withoutQuotes(stored, sent.quotes);
    } catch {}
    return stored;
  }
  /** The page in front of the person: the place, and what is open over it. */
  function pageNow() {
    const at = place(),
      open = !panel.hidden
        ? pbody.querySelector("h1,h2")?.textContent.trim()
        : listKind
          ? listWindow.querySelector("h2").textContent.trim()
          : "";
    return {
      ray: at.ray,
      ...(at.project ? { project: at.project } : {}),
      ...(at.project && at.card ? { card: at.card } : {}),
      ...(at.project && at.item ? { item: at.item } : {}),
      ...(open ? { open: open.slice(0, 200) } : {}),
    };
  }
  const seenNow = () =>
    HOME
      ? { home: true }
      : FRAMED
        ? window.parent.__arpehPage?.page()
        : pageNow();
  /** The open message as last drawn: the conversation it belongs to, and which of its messages were opened for reading. */
  let messageThread = { id: "", root: "", ids: new Set(), keys: new Set() },
    messageMissing = "";
  function openMessageTarget() {
    const id = messageOpen();
    if (
      !id ||
      workspaceView ||
      agentWide ||
      !activeChatData?.topic?.card ||
      id !== messageThread.id ||
      !messageThread.ids.has(id)
    )
      return;
    const turn = activeChatData?.turns.find((item) => item.id === id);
    if (!turn || activeChatData.projectId !== selectedProject) return;
    const project =
      deliveryData?.projects.find((item) => item.id === selectedProject)
        ?.title || RAY;
    return {
      id,
      label: project + " · " + (messageName(turn.text) || "Attached files"),
    };
  }
  const replyTarget = () =>
    FRAMED ? window.parent.__arpehPage?.target() : undefined;
  const following = document.querySelector("[data-following]");
  let privateInstead = false;
  function showDestination() {
    if (!following || !FRAMED || !personalOpen) return;
    const target = replyTarget(),
      id = target?.id || "";
    if (following.dataset.following !== id) {
      // Opening someone else's message must never silently share an existing draft.
      privateInstead = !!(
        chatBox.value ||
        composerState().images?.length ||
        composerState().quotes?.length
      );
      following.dataset.following = id;
    }
    following.hidden = !id;
    if (!target) return;
    const label = privateInstead
      ? "Personal agent only"
      : "Reply in " + target.label;
    if (following.title !== label) {
      following.title = label;
      tradRender(
        <>
          <span>{label}</span>
          <button
            type="button"
            class="quiet"
            onClick={() => {
              privateInstead = !privateInstead;
              showDestination();
              chatBox.focus();
            }}
          >
            {privateInstead ? "Reply in project" : "Ask separately"}
          </button>
        </>,
        following,
      );
    }
  }
  function destinationChanged() {
    if (ONE_CHAT)
      document
        .querySelector("#personal-pane iframe")
        ?.contentWindow?.__arpehPersonal?.destination();
  }
  let wordsWaiting = null;
  /** Puts words and quotes from a page into the personal agent, at the cursor of its message box. */
  function takeWords(words) {
    if (!personalOpen) {
      wordsWaiting = words;
      return;
    }
    wordsWaiting = null;
    document.querySelector("[data-personal-view=text]")?.click();
    if (words.text && !chatBox.value.trim()) {
      chatBox.value = words.text;
      chatText.dispatchEvent(new Event("input", { bubbles: true }));
    }
    if (words.quotes?.length) addQuotes(words.quotes);
    chatBox.focus({ preventScroll: true });
  }
  function tellPersonal(words) {
    if (agentPane?.on()) return agentPane.add(words);
    if (personalOpen) return takeWords(words);
    wordsWaiting = words;
    void openPersonal();
  }
  function addQuotes(added) {
    // Words of a branch's own messages go into its own message box.
    const own =
      branchOpen() && !!activeChat && added.every((quote) => quote.turn);
    if (ONE_CHAT && !personalOpen && !own) {
      const from = pageNow(),
        task = openTask(),
        name = [
          RAY,
          !workspaceView &&
            deliveryData?.projects.find((item) => item.id === selectedProject)
              ?.title,
          task && String(task.name || task.text).slice(0, 60),
          !workspaceView && selectedItem && itemTitle(selectedItem),
          from.open,
        ]
          .filter(Boolean)
          .join(" / ");
      return tellPersonal({
        quotes: added.map((quote) => ({ ...quote, from, place: name })),
      });
    }
    const state = composerState(),
      have = state.quotes || [];
    if (!activeChat || !added.length) return;
    const fresh = withoutQuotes(added, have) || [],
      problem = quoteProblem([...have, ...fresh]);
    if (problem) {
      state.status = problem;
      state.error = true;
      paintComposer();
    } else if (fresh.length) {
      if (chatDictating()) cancelChatDictation();
      paintQuotes(state);
      chatBox.add(fresh);
    }
    chatBox.focus({ preventScroll: true });
  }
  /** A conversation with a personal agent stays private, so nothing of it is offered to other chats. */
  const showsElsewhere = () =>
    !access && !TASK_BOARD && !personalOpen && !!activeChat;
  const replyHref = (turn) =>
    placeUrl({
      ray: RAY,
      project: workspaceView ? "" : selectedProject,
      card: workspaceView ? "" : selectedCard,
      turn,
    });
  /** Puts replies of this chat, or parts of them, into the message box of the chat the person picks. */
  async function quoteElsewhere(lines) {
    const next = await pickPlace(treeList, place(), ONE_CHAT);
    if (!next || !lines.length) return;
    openPlace(next);
    await loadParallelChats();
    await loadDeliveryBoard();
    if (personalOpen || !samePlace(place(), next)) return;
    const gap = String.fromCharCode(10, 10);
    chatBox.value =
      [chatBox.value.trimEnd(), ...lines].filter(Boolean).join(gap) + gap;
    chatText.dispatchEvent(new Event("input", { bubbles: true }));
    chatBox.focus({ preventScroll: true });
  }
  const composedReplies = document.getElementById("chat-replies");
  let composedShown = "";
  /** The replies that the message being written will show, as its readers will see them. */
  function paintReplies() {
    if (!composedReplies) return;
    const text = chatBox.value,
      lines =
        access || !text.includes("#turn-")
          ? []
          : replyRefs(text, true).map(
              (ref) =>
                "![[" + ref.href + (ref.part ? "#" + ref.part : "") + "]]",
            ),
      wanted = lines.join(String.fromCharCode(10, 10));
    if (wanted === composedShown) return;
    composedShown = wanted;
    composedReplies.hidden = !lines.length;
    markdownInto(composedReplies, wanted ? chatMd(wanted) : "");
    mountReplyFrames(composedReplies, chatMd);
  }
  const quotedFrom = (turn, part) => ({
    by: part === "reply" ? "Agent" : turn?.sender || turn?.by || "Owner",
    at: turn?.at,
  });
  function quoteWhole(turn, part) {
    addQuotes([
      {
        turn: turn.id,
        part,
        whole: true,
        text: part === "reply" ? turn.answer : turn.text,
        ...quotedFrom(turn, part),
      },
    ]);
  }
  const quoteShown = (quote) =>
    quote.whole
      ? cachedChatHtml(
          "quote:" + quote.part + ":" + quote.turn,
          quote.text,
          () => plainWords(chatMd(quote.text)),
        )
      : quote.text;
  const quotesNode = (quotes) =>
    quotes?.length ? (
      <QuoteList
        key="quotes"
        quotes={quotes}
        shown={quoteShown}
        open={openQuoted}
      />
    ) : null;
  const quoteItem = (quote) => (
    <QuoteItem quote={quote} shown={quoteShown} open={openQuoted} />
  );
  /** Messages sent before quotes had a line of their own show them above the text. */
  const hasPlaces = ({ source, quotes }) =>
    !source && !!quotes?.some((quote) => quote.pos !== undefined);
  /** A message with each quote at the line where the person put it. */
  const placedNodes = (key, { text, quotes, images }) =>
    splitParts(text || "", quotes).flatMap((part, i) => {
      const files = i === quotes.length && images?.length ? images : null,
        html = cachedChatHtml(
          key + ":" + i,
          part + "|" + (files?.length || 0),
          () =>
            (part.trim() ? chatMd(part) : "") +
            (files ? chatImagesHtml(files) : ""),
        );
      return [
        i ? (
          <div key={"quote" + i} class="quote-list">
            {quoteItem(quotes[i - 1])}
          </div>
        ) : null,
        html ? (
          <div key={"part" + i} class="msg-part" ref={rawHtml(html)} />
        ) : null,
      ];
    });
  function paintQuotes(state) {
    boxShows = state;
    chatBox.show(withoutQuotes(state.quotes, state.sendingQuotes));
  }
  function draftSending(state, { images, ...message }) {
    if (!message.text?.trim() || message.resumeTurnId) return;
    try {
      localStorage.setItem(
        sentDraftKey(state.id, state.ray),
        JSON.stringify({ message, files: !!images }),
      );
    } catch {}
  }
  function draftArrived(state, text) {
    try {
      const key = "apetown-draft:" + state.ray + ":" + state.id;
      // The text goes first: a page opening between the two still finds the note and asks the chat.
      if (localStorage.getItem(key) === text) localStorage.removeItem(key);
      const sent = JSON.parse(
        localStorage.getItem(sentDraftKey(state.id, state.ray)) || "null",
      )?.message.quotes;
      if (sent?.length)
        keepQuotes({
          ...state,
          quotes: withoutQuotes(storedQuotes(state.id, state.ray), sent),
        });
      localStorage.removeItem(sentDraftKey(state.id, state.ray));
    } catch {}
  }
  /** The chat has the message: its draft goes. It never arrived: its text is back in the box, sent again under the same ID. */
  function settleSentDraft(id, data) {
    const state = composerState(id),
      sent = access ? null : (sentDraft(id) ?? state.unconfirmed);
    if (!sent?.message || state.sending) return;
    const text = sent.message.text;
    if (
      [...(data?.turns || []), ...(data?.waiting || [])].some(
        (turn) => turn.id === sent.message.id,
      )
    ) {
      draftArrived(state, text);
      state.unconfirmed = null;
      state.quotes = withoutQuotes(state.quotes, sent.message.quotes);
      if (activeChat === id) paintQuotes(state);
      if (state.text === text) state.text = state.status = "";
      if (activeChat === id && chatBox.value === text) chatBox.value = "";
    } else if (
      sent !== state.unconfirmed &&
      !state.text &&
      !(activeChat === id && chatBox.value)
    ) {
      state.text = text;
      const own = sent.message.quotes,
        added = withoutQuotes(state.quotes, own);
      state.quotes = added ? [...(own || []), ...added] : own;
      if (activeChat === id) paintQuotes(state);
      state.unconfirmed = sent;
      if (!sent.files)
        state.retry = {
          message: sent.message,
          images: state.images,
          quotes: own,
        };
      if (activeChat === id) chatBox.value = text;
    }
  }
  function composerState(
    id = activeChat ||
      (TASK_BOARD ||
      !selectedProject ||
      (workspaceView && workspaceAgentChat !== "")
        ? ""
        : selectedCard
          ? "card:" + selectedCard
          : "project:" + selectedProject),
  ) {
    const key = draftRay(id) + " " + id;
    if (!composerStates.has(key))
      composerStates.set(key, {
        id,
        ray: draftRay(id),
        text: savedDraft(id),
        quotes: savedQuotes(id),
        status: "",
        error: false,
        sending: false,
        retry: null,
      });
    return composerStates.get(key);
  }
  function paintComposer() {
    const state = composerState();
    if (personalOpen) showDestination();
    paintReplies();
    if (grownText !== chatBox.value) requestAnimationFrame(growChatText);
    chatStatus.textContent =
      state.status || (TASK_BOARD && activeChatData?.busy ? "Working…" : "");
    chatStatus.classList.toggle("err", state.error);
    // Owner 7 Dec: one composer for a new chat and an existing one; the model select is always there.
    parallelModelLabel.hidden = TASK_BOARD && !activeChat;
    if (ONE_CHAT) {
      // An agent's model stands with its messages; the personal agent's stands in its message box.
      const inBox =
          personalOpen || personalOpening || branchOpen() || !canTalk(),
        next = inBox ? chatStatus : contextButton;
      if (parallelModelLabel.parentElement !== next.parentElement)
        next.before(
          parallelModelLabel,
          document.getElementById("parallel-effort-label"),
        );
    }
    if (!TASK_BOARD) {
      const finding = workspaceView && workspaceAgentChat === null,
        ready =
          !!activeChat ||
          (!finding && !!selectedProject && !!deliveryData?.connected);
      compose.hidden =
        (ONE_CHAT && !personalOpen && !personalOpening && !branchOpen()) ||
        !(access || !P || P.editEnabled || window.__arpehMe?.guest) ||
        !ready ||
        logOnly();
      noProjectAgent.hidden = ready || finding || !deliveryData;
      // Owner 6 Dec: the message box stays at the bottom of an empty chat, and Context is there before the first message.
      parallelLog.hidden = !activeChat && !ready && !!deliveryData && !finding;
      contextButton.hidden = !activeChat && (ONE_CHAT || !ready);
      workspaceLayout.classList.toggle(
        "no-chat",
        ONE_CHAT && !activeChat && !branchOpen(),
      );
      agentMenuTrigger.hidden =
        !agentMenuTrigger.classList.contains("page-tools") &&
        !activeChatData &&
        !paneFits("skills");
    }
    resetProjectChat.hidden = !activeChatData?.projectId || !P?.editEnabled;
    resetProjectChat.disabled = !!(
      activeChatData?.busy ||
      state.sending ||
      state.resetting
    );
    paintChatImages(state);
    paintQuotes(state);
    paintChatDictation(state);
    sendBtn.disabled =
      (!chatBox.value.trim() && !state.images?.length) ||
      state.sending ||
      state.resetting ||
      (!TASK_BOARD &&
        !activeChat &&
        !(selectedProject && deliveryData?.connected)) ||
      (!!activeChat &&
        (state.modelSaving || (!!access && !!activeChatData?.busy)));
    paintImprove();
  }
  async function loadParallelChats() {
    if (access) return;
    try {
      const visit = workspaceVisit,
        response = await pollJson(chatListUrl);
      if (!response.ok || visit !== workspaceVisit) return;
      const data = response.data;
      legacyChatAttachments = !!data.enabled;
      const activeCards = (chats) =>
        JSON.stringify(
          chats
            .filter((chat) => chat.running && chat.card)
            .map((chat) => chat.id)
            .sort(),
        );
      const before = activeCards(parallelChats);
      parallelChats = (data.chats || []).filter((chat) =>
        TASK_BOARD ? !chat.projectId : !!chat.projectId,
      );
      if (!TASK_BOARD)
        parallelChats.sort((a, b) =>
          String(a.createdAt || "").localeCompare(String(b.createdAt || "")),
        );
      chatPicker.hidden =
        !TASK_BOARD || !(data.enabled || parallelChats.length);
      newChatButton.hidden =
        !TASK_BOARD ||
        !data.enabled ||
        P?.editEnabled === false ||
        !!P?.deliveryWorkflow;
      syncProjectChat();
      // The list is read and no chat opens here, so the workspace's figures are the right ones.
      if (
        !activeChat &&
        !personalOpening &&
        (selectedProject || deliveryData) &&
        !(workspaceView && workspaceAgentChat === null)
      )
        followBranch("", "", quotaModel);
      const signature = JSON.stringify(parallelChats);
      if (signature === chatPickerSignature) return;
      chatPickerSignature = signature;
      const options = [
        ...(TASK_BOARD ? [new Option("Planner", "")] : []),
        ...parallelChats.map(
          (chat) =>
            new Option(chat.title + (chat.busy ? " · Working" : ""), chat.id),
        ),
      ];
      chatPicker.replaceChildren(...options);
      chatPicker.value = activeChat;
      if (before !== activeCards(parallelChats)) refreshBoardActivity();
      if (!TASK_BOARD && deliveryData) {
        renderDeliveryBoard();
        refreshBoardTaskPanel();
      }
      if (panelCard?.c && panelCard.id) drawCardChats();
    } catch {}
  }
  // Before a project's first message: the model it will use (the workspace's, or the one picked for it).
  function showPendingModel() {
    const state = composerState(),
      project = selectedProject,
      card = selectedCard,
      general = card
        ? parallelChats.find(
            (chat) => chat.projectId === project && !chat.topic,
          )
        : undefined,
      current = () =>
        !activeChat && selectedProject === project && selectedCard === card;
    try {
      state.model ??= sessionStorage.getItem(pendingModelKey()) || undefined;
      state.effort ??=
        sessionStorage.getItem(pendingModelKey() + ":effort") || undefined;
    } catch {}
    parallelModel.disabled = true;
    void populateChatModels(
      parallelModel,
      state.model || general?.model,
      current,
    )
      .then(() => {
        if (current()) {
          parallelModel.disabled = false;
          modelEfforts(
            parallelEffort,
            parallelModel.value,
            state.effort || general?.effort,
          );
          const model =
            parallelModel.value === inheritedModel ? "" : parallelModel.value;
          // Before the chat list is read this page may still open a chat: the model only waits.
          if (quotaKnown) followBranch("", "", model);
          else quotaModel = model;
          drawBranchChoice();
        }
      })
      .catch(() => {});
  }
  function selectWorkspaceChat(id) {
    if (id && id === activeChat && activeChatData) return;
    cancelChatDictation();
    const left = composerState();
    if (!composerKept) left.text = chatBox.value;
    // Typed before the chat list arrived: those words belong to the chat that opens now.
    const carry =
      !TASK_BOARD &&
      !composerKept &&
      !activeChat &&
      !!id &&
      id !== personalChat &&
      !left.sending;
    activeChat = id;
    if (carry && (left.text.trim() || left.images?.length)) {
      const state = composerState(id);
      if (!state.text) {
        const sent = sentDraft(left.id);
        state.text = left.text;
        keepDraft(id, left.text);
        // Sent as the first message just before its page closed: this chat says whether it arrived.
        if (sent?.message?.text === left.text)
          try {
            localStorage.setItem(sentDraftKey(id), JSON.stringify(sent));
          } catch {}
      }
      state.images ??= left.images;
      left.text = "";
      left.images = undefined;
      keepDraft(left.id, "", left.ray);
    }
    reconnectingChat = "";
    // A chat read before is drawn from memory at once and refreshed right after.
    const kept = id && !access ? held(thisChatUrl(id)) : null;
    activeChatData = kept ? withSentMessage(kept, id) : null;
    drawAgentState(activeChatData);
    if (!TASK_BOARD && agentMenuTrigger.classList.contains("row-menu"))
      rowMenu.close(agentMenuTrigger);
    chatSignature = "";
    parallelRequest++;
    chatPicker.value = id;
    const isParallel = !!id;
    parallelLog.hidden =
      parallelMeta.hidden =
      contextButton.hidden =
        !isParallel;
    parallelModel.disabled = true;
    parallelModel.removeAttribute("data-chat");
    parallelModel.replaceChildren(modelPlaceholder());
    populateEfforts(parallelEffort, null);
    if (!isParallel && !TASK_BOARD) showPendingModel();
    document
      .querySelector(".chat")
      .classList.toggle("parallel-active", isParallel || !TASK_BOARD);
    chatBox.value = composerState().text;
    chatText.placeholder =
      TASK_BOARD && !isParallel ? "Message the planner" : "Message";
    chatText.setAttribute("aria-label", chatText.placeholder);
    tradRender(
      activeChatData ? null : isParallel ? (
        <p class="mute">Loading chat…</p>
      ) : openTask() && !ONE_CHAT ? (
        <p class="card-lead">{String(openTask().text)}</p>
      ) : null,
      parallelLog,
    );
    followLog = true;
    jumpLatest.hidden = true;
    tradRender(null, parallelMeta);
    parallelTools.clear();
    if (activeChatData) {
      chatSignature = JSON.stringify(feedView(activeChatData));
      drawParallelChat(activeChatData);
    }
    try {
      if (!personalOpen) sessionStorage.setItem("workspace-chat-" + RAY, id);
    } catch {}
    paintComposer();
    if (isParallel) void loadParallelChat();
    else followBranch("", "", "");
  }
  chatPicker.onchange = () => selectWorkspaceChat(chatPicker.value);

  function revealAgentTurn() {
    if (!focusedAgentTurn) return;
    const entry = parallelLog.querySelector(
      '[data-agent-turn="' + CSS.escape(focusedAgentTurn) + '"]',
    );
    if (entry) {
      entry.scrollIntoView({ block: "nearest" });
      entry.querySelector("button")?.focus({ preventScroll: true });
    }
    focusedAgentTurn = "";
  }
  function openBoardAgent(id, turn = "") {
    showProjectDetails("chat");
    focusedAgentTurn = turn;
    if (id === activeChat && activeChatData) revealAgentTurn();
    else selectWorkspaceChat(id);
    syncProjectChat();
  }

  /** The tree's row of the open item. */
  function openRow() {
    const at = place(),
      topic = ownRowChat(),
      workspace = treeList.find((item) => item.ray === at.ray);
    if (!at.project) return workspace;
    const project = workspace?.projects.find((item) => item.id === at.project);
    if (topic) return project?.chats?.find((chat) => chat.id === topic);
    return at.card
      ? project?.cards.find((card) => card.id === at.card)
      : project;
  }
  /** The page of a project itself, not of one of its branches or documents. */
  const projectPage = () =>
    ONE_CHAT &&
    VIEW === "project" &&
    !workspaceView &&
    !!selectedProject &&
    !selectedCard &&
    !selectedItem;
  const seenReplies = new Map();
  /** Replies on screen are no longer new, on every device this person uses. A project's page shows what its replies did. */
  function replySeen() {
    const id = activeChat,
      data = activeChatData;
    if (
      personalOpen ||
      !tree ||
      !id ||
      !data ||
      !(
        chatOnScreen(id) ||
        (projectPage() && document.visibilityState === "visible")
      ) ||
      !openRow()?.unread
    )
      return;
    // Beside an open message the other replies of its chat are not on screen.
    if (
      messageOpen() &&
      (openRow().unread > messageThread.ids.size ||
        (data.turns || [])
          .filter((turn) => turn.answer !== undefined || turn.error)
          .sort((a, b) => (a.endedAt || a.at).localeCompare(b.endedAt || b.at))
          .slice(-openRow().unread)
          .some((turn) => !messageThread.ids.has(turn.id)))
    )
      return;
    const at = (data.turns || [])
      .filter((turn) => turn.answer !== undefined || turn.error)
      .map((turn) => turn.endedAt || turn.at)
      .sort()
      .at(-1);
    if (!at || (seenReplies.get(id) || "") >= at) return;
    seenReplies.set(id, at);
    withPageToken(
      "/api/rays/" + encodeURIComponent(RAY) + "/read-marks",
      JSON.stringify({ chat: id, at }),
      AbortSignal.timeout(8000),
    )
      .then((response) => {
        if (!response.ok) throw Error("The board did not save the read mark.");
        return loadTree();
      })
      .catch(() => {
        // Allow the next poll to retry, unless a newer reply was already read.
        if (seenReplies.get(id) === at) seenReplies.delete(id);
      });
  }

  let lastRelease;
  // The poll waits for a load still under way instead of starting another that would replace it.
  let reconnectingChat = "";
  let parallelLoading = 0;
  async function loadParallelChat() {
    const id = activeChat;
    if (!id) return;
    const request = ++parallelRequest;
    parallelLoading = request;
    let received = false;
    try {
      const response = access
        ? { ok: true, data: await access.chat() }
        : await pollJson(
            thisChatUrl(id) + (turnHash() ? "?turn=" + turnHash() : ""),
            { stallMs: 10000 },
          );
      if (!response.ok) throw Error("Could not load this chat.");
      if (request !== parallelRequest) return;
      received = true;
      reconnectingChat = "";
      settleSentDraft(id, response.data);
      const data = withSentMessage(response.data, id);
      const completed = activeChatData?.busy && !data.busy;
      followBranch(id, data.provider || "", data.model || "");
      // A reply just ended: its quota reading is new.
      if (completed) void loadQuota();
      if (
        workspaceCatalog &&
        !workspaceCatalog.grouped &&
        (workspaceCatalog.provider !== data.provider ||
          workspaceCatalog.auth !== data.auth)
      ) {
        workspaceModels = workspaceCatalog = undefined;
        parallelModel.removeAttribute("data-chat");
      }
      activeChatData = data;
      // The list of chats says who is working. When this chat already knows better, the list is read again at once.
      const listed = parallelChats.find((chat) => chat.id === id);
      if (listed && !!listed.busy !== !!data.busy) void loadParallelChats();
      const state = composerState(id);
      if (!state.modelSaving && parallelModel.dataset.chat !== id) {
        parallelModel.dataset.chat = id;
        void populateChatModels(
          parallelModel,
          data.model,
          () => activeChat === id,
        )
          .then(() => {
            if (activeChat === id) {
              syncChatModel(activeChatData?.model, activeChatData?.effort);
              parallelModel.disabled = !!state.modelSaving;
            }
          })
          .catch(() => {
            if (activeChat === id) {
              parallelModel.removeAttribute("data-chat");
              parallelModel.replaceChildren(
                data.model && data.model !== "default"
                  ? new Option(data.model, data.model)
                  : modelPlaceholder(),
              );
            }
          });
      } else if (!state.modelSaving && !parallelModel.disabled) {
        if (
          parallelModel.value !== chatModelValue(data.model) ||
          parallelEffort.value !== (data.effort || "")
        )
          syncChatModel(data.model, data.effort);
      }
      paintComposer();
      drawAgentState(data);
      if (workspaceView && !personalOpen && !access && !workspaceAgentChat) {
        await loadFeedChat();
        if (request !== parallelRequest) return;
      }
      const signature = JSON.stringify(feedView(data));
      if (signature !== chatSignature) {
        chatSignature = signature;
        drawParallelChat(data);
      }
      replySeen();
      if (FRAMED && personalOpen && !data.busy) {
        const answer = data.turns.findLast((turn) => turn.answer);
        if (answer) window.parent.__arpehPage?.answered(answer.id);
      }
      if (access) {
        document
          .getElementById("pick-dot")
          .classList.toggle("running", data.busy);
        const revision = data.turns.at(-1)?.release?.revision;
        if (revision && lastRelease !== undefined && revision !== lastRelease) {
          for (const frame of document.querySelectorAll(
            ".delivery-preview iframe,.summary-reader iframe",
          ))
            frame.src = frame.src;
        }
        lastRelease = revision || "";
      }
      if (completed && !TASK_BOARD) void load();
      revealAgentTurn();
    } catch (error) {
      console.error("Chat load:", error);
      if (request === parallelRequest && activeChatData && !received) {
        reconnectingChat = id;
        drawAgentState(activeChatData);
      }
      if (request === parallelRequest && !activeChatData) {
        tradRender(
          <p class="mute" role="status">
            {error.message === "Could not load this chat."
              ? error.message
              : "This chat is taking longer to load. Trying again."}
          </p>,
          parallelLog,
        );
      }
    } finally {
      if (parallelLoading === request) parallelLoading = 0;
    }
  }
  // The bar right above the message box (owner 7 Dec): the working copy being prepared, or the step running now with its
  // time and Stop beside it; nothing when idle.
  const agentStateEl = () => document.getElementById("sidebar-agent-state");
  const kTokens = (n) => (n >= 1000 ? Math.round(n / 1000) + "k" : String(n));
  // Owner 7 Dec: while a working copy is made, the bar above the message box reads "Preparing working copy · 70%".
  const preparingLine = (p) =>
    "Preparing working copy" + (p && p.percent ? " · " + p.percent + "%" : "");
  async function whilePreparing(project, work) {
    let done = false;
    void (async () => {
      while (!done) {
        await new Promise((resolve) => setTimeout(resolve, 700));
        try {
          const data = await (
            await fetch(chatListUrl, { cache: "no-store" })
          ).json();
          const el = agentStateEl(),
            p = data.preparing?.[project];
          if (!done && el && p && selectedProject === project) {
            el.hidden = false;
            tradRender(<span class="working">{preparingLine(p)}</span>, el);
          }
        } catch {}
      }
    })();
    try {
      return await work();
    } finally {
      done = true;
    }
  }
  // Owner 8 Dec ("status line above chat is missing like saying how long running step is going"): while a turn runs the
  // bar reads the step that runs now and how long it has run, ticking: "Step 19 · 12 s", or "Thinking · 4 s" between
  // steps. The command itself shows in the chat under its step, not here (owner 8 Dec: it doesn't fit). Idle, nothing.
  function elapsedLabel(at) {
    const t = Date.parse(at || "");
    if (!Number.isFinite(t)) return "";
    const s = Math.max(0, Math.floor((Date.now() - t) / 1000));
    return s < 60
      ? s + " s"
      : Math.floor(s / 60) + " min " + String(s % 60).padStart(2, "0") + " s";
  }
  function runningStep(data) {
    const turn = data?.busy && !data.preparing ? data.turns?.at(-1) : null;
    if (!turn) return null;
    const events = turn.events || [],
      ended = new Set(events.filter((e) => e.kind === "end").map((e) => e.id));
    const open = events
      .filter((e) => e.kind === "start" && !ended.has(e.id))
      .at(-1);
    if (open)
      return { label: "Step " + ((open.step ?? 0) + 1), since: open.at };
    const last = events.filter((e) => e.kind === "end").at(-1);
    return {
      label: "Thinking",
      since: last?.at || turn.at,
      model: turn.live?.model,
    };
  }
  function agentStateNode(data) {
    if (data.preparing)
      return <span class="working">{preparingLine(data.preparing)}</span>;
    const step = runningStep(data);
    if (!step) return null;
    const since = elapsedLabel(step.since);
    // Owner 10 Dec: while it thinks, the line shows the model is alive: the tokens it has produced so far keep growing. Plain text, no window.
    const m = step.model,
      count = (n) => (n >= 1000 ? (n / 1000).toFixed(1) + "k" : String(n));
    const tokens = m ? (m.thinking || 0) + Math.round((m.chars || 0) / 4) : 0;
    return (
      <span class="working">
        {step.label}
        {since ? " · " : null}
        {since ? <span data-elapsed={step.since}>{since}</span> : null}
        {tokens ? " · " : null}
        {tokens ? (
          <span key="live-model" class="live-model">
            {count(tokens) + " tokens"}
          </span>
        ) : null}
      </span>
    );
  }
  setInterval(() => {
    for (const el of document.querySelectorAll("[data-elapsed]")) {
      const text = elapsedLabel(el.dataset.elapsed);
      if (el.textContent === text) continue;
      if (el.childNodes.length === 1 && el.firstChild.nodeType === 3)
        el.firstChild.nodeValue = text;
      else el.textContent = text;
    }
  }, 1000);
  function drawAgentState(data) {
    const el = agentStateEl();
    if (!el) return;
    const offline = reconnectingChat && reconnectingChat === activeChat;
    const node =
      TASK_BOARD || !data ? null : offline ? (
        <span role="status">Reconnecting… The board may be restarting.</span>
      ) : (
        agentStateNode(data)
      );
    tradRender(node, el);
    el.hidden = !node;
    // Stop shows only while a turn runs (not while its working copy is prepared); it reads Stopping… until it ended.
    const stopping =
      !!data?.turns?.at(-1)?.stopping ||
      stopTurnButton.dataset.chat === activeChat;
    stopTurnButton.hidden =
      TASK_BOARD ||
      !!offline ||
      !data?.busy ||
      !!data.preparing ||
      !mayManage();
    stopTurnButton.disabled = stopping;
    stopTurnButton.textContent = stopping ? "Stopping…" : "Stop";
    const label =
      !TASK_BOARD && Number.isFinite(data?.contextTokens)
        ? "Context · " + kTokens(data.contextTokens)
        : "Context";
    if (contextButton.textContent !== label) contextButton.textContent = label;
  }
  // Owner 10 Dec: the chat log is drawn with the TradJS renderer. Each turn is a keyed row, so a refresh patches only what
  // changed: rows, scroll positions, text selections and opened messages stay as they are.
  // Markdown arrives as HTML; it is set on its element only when it changed.
  function rawHtml(html) {
    return (el) => {
      if (el && el.__html !== html) {
        markdownInto(el, html);
        el.__html = html;
        if (html.includes("data-reply-embed")) mountReplyFrames(el, chatMd);
      }
    };
  }
  const chatHtmlCache = new Map();
  function cachedChatHtml(key, source, make) {
    const held = chatHtmlCache.get(key);
    if (held && held.source === source) return held.html;
    if (chatHtmlCache.size > 600) chatHtmlCache.clear();
    const html = make();
    chatHtmlCache.set(key, { source, html });
    return html;
  }
  // A pane marked follow (the steps list, a running command's output) keeps to its newest line, like a terminal, unless
  // the owner scrolled it up; a new one starts at its newest line. Every other pane keeps its place by itself.
  function renderKeepingScroll(root, vnode) {
    const atEnd = (pane) =>
      pane.scrollHeight - pane.scrollTop - pane.clientHeight < 8;
    const before = new Map(
      [...root.querySelectorAll("[data-scroll-key].follow")].map((pane) => [
        pane.dataset.scrollKey,
        atEnd(pane),
      ]),
    );
    tradRender(vnode, root);
    for (const pane of root.querySelectorAll("[data-scroll-key].follow")) {
      const was = before.get(pane.dataset.scrollKey);
      if (was === undefined || was) pane.scrollTop = pane.scrollHeight;
    }
  }
  function toolRowNode(x, registry) {
    const key = x.id ? "tool:" + x.id : "t" + ++chatToolSeq;
    registry.set(key, x);
    const label =
      rawCmd() && x.input && typeof x.input.command === "string"
        ? x.input.command.split(String.fromCharCode(10))[0].slice(0, 160)
        : x.name;
    const tool = x.tool || x.name,
      gist = toolGist(x);
    const status =
      x.ok === null
        ? runningLabel(x.startedAt)
        : x.ok === false
          ? "Failed"
          : spanMs(x.durationMs);
    return (
      <button
        key={key}
        type="button"
        class={"trow" + (x.ok === false ? " bad" : "")}
        data-read-tool={key}
        title={label}
      >
        <code key="name">{tool}</code>
        {label && label !== tool ? (
          <span key="label" class="tt">
            {label}
          </span>
        ) : gist ? (
          <span key="gist" class="tg">
            {gist}
          </span>
        ) : null}
        {status ? (
          <span
            key="status"
            class="tm2"
            data-since={x.ok === null && x.startedAt ? x.startedAt : undefined}
          >
            {status}
          </span>
        ) : null}
      </button>
    );
  }
  // Owner 10 Dec: a running turn shows the tree of its steps: what the agent said before each step, then that step's
  // tools. No command or output inline (several tools run at once); a tool's row opens its details.
  function toolActivityNode(t, registry) {
    const steps = (t.steps || [{ tools: t.tools }])
      .map((s) => ({ ...s, tools: s.tools || [] }))
      .filter((s) => s.tools.length || s.say);
    const tools = steps.flatMap((s) => s.tools);
    if (!steps.length) return null;
    const names = [...new Set(tools.map((x) => x.tool || x.name))];
    const namesLabel =
      names.slice(0, 3).join(", ") +
      (names.length > 3 ? " +" + (names.length - 3) : "");
    const n = tools.length,
      bad = tools.filter((x) => x.ok === false).length,
      id = t.activityId || "tools:" + (t.turnId || t.at);
    const rows = steps.map((s) => {
      const list = s.tools.flatMap((x) => {
        const row = toolRowNode(x, registry);
        if (!x.inlineTerminal) return [row];
        return [
          row,
          <div
            key={"tty:" + x.id}
            ref={(el) =>
              queueMicrotask(() => {
                if (!el || el.firstChild) return;
                const url =
                  thisChatUrl(x.chat) + "/turns/" + encodeURIComponent(x.turn);
                watchTerminal(
                  el,
                  () => el.isConnected,
                  (terminal) =>
                    withPageToken(
                      url,
                      JSON.stringify({ terminal }),
                      AbortSignal.timeout(4000),
                    ),
                );
              })
            }
          />,
        ];
      });
      return steps.length === 1 &&
        !s.say &&
        !s.tools.some((x) => x.inlineTerminal) ? (
        list
      ) : (
        <div key={"step:" + s.index} class="tstep">
          {s.hideCounter ? null : (
            <span key="step-label" class="mute">
              {s.label || "Step " + (s.index + 1)}
            </span>
          )}
          {s.say ? (
            <p key="say" class="tsay">
              {s.say}
            </p>
          ) : null}
          {list}
        </div>
      );
    });
    return (
      <section key="tools" class="tool-activity">
        <div key="summary">
          {n + (n === 1 ? " tool" : " tools") + " · "}
          <span key="names" class="tool-names">
            {namesLabel}
          </span>
          {bad ? (
            <span key="bad">
              {" · "}
              <span class="bad">{bad + " failed"}</span>
            </span>
          ) : null}
        </div>
        <div
          key="steps"
          class="tsteps scroll-pane follow"
          tabindex="0"
          aria-label="Tool activity"
          data-scroll-key={id}
        >
          {rows}
        </div>
      </section>
    );
  }
  function stoppedAction(data, turn, current) {
    const latest = data.feed ? turn.latest : current?.id;
    const pending = data.feed
      ? turn.pending
      : data.busy
        ? "busy"
        : data.quotaWait
          ? "quota"
          : data.waiting?.length
            ? "queued"
            : null;
    const reason =
      pending === "quota"
        ? "Waiting for quota. This chat resumes automatically."
        : pending === "busy"
          ? "The agent is now working on a newer message."
          : pending === "queued"
            ? "Messages are waiting. Let the agent finish first."
            : latest !== turn.id
              ? "There’s a newer message in this chat. Review it before sending a follow-up."
              : access && !turn.retryable
                ? "Check the last action before sending a new message."
                : !(access || P?.editEnabled || window.__arpehMe?.guest)
                  ? "Sign in to continue this request."
                  : "";
    if (!reason) return null;
    const next = latest && latest !== turn.id;
    const href = data.feed
      ? "/board/p/" +
        encodeURIComponent(RAY) +
        "?project=" +
        encodeURIComponent(addresses(RAY, turn.projectId, "").slug) +
        "#turn-" +
        latest
      : "#turn-" + latest;
    return (
      <p key="why" class="mute" data-resume-note="">
        {reason}
        {next || data.feed ? (
          <a href={href}>{next ? " View latest message" : " Open project"}</a>
        ) : null}
      </p>
    );
  }
  function chatTurnNode(data, turn, current) {
    const live = data.feed ? turn.busy : data.busy && turn === current;
    // A stopped message that was already continued needs neither a note nor a button.
    const blocked =
      turn.error && !turn.continued && stoppedAction(data, turn, current);
    const canResume = !blocked && !turn.continued;
    const direct =
      turn.auth === "chatgpt-plan" || turn.transport === "Custom URL";
    const switchReason = turn.switchReason || "";
    // Owner 1 Jan: quota switches stay out of the chat, also when the model changed; turn details explains them.
    const switchNotice = turn.switched
      ? turn.switched.refused || turn.switched.down
      : /Subscription changed/.test(switchReason) &&
        !/quota/.test(switchReason);
    const starts = turn.events.filter(
      (event) =>
        event.kind === "start" &&
        !["context_fold", "no_progress"].includes(event.name),
    );
    let tools = null;
    if (live || TASK_BOARD) {
      const ends = new Map(
        turn.events.filter((e) => e.kind === "end").map((e) => [e.id, e]),
      );
      const steps = new Map();
      const launch =
        live &&
        !access &&
        starts.findLast(
          (e) =>
            e.name === "interactive" &&
            e.terminalAction === "start" &&
            !ends.get(e.id)?.failed,
        );
      for (const e of starts) {
        const end = ends.get(e.id);
        const index = e.step ?? 0,
          list = steps.get(index) || [];
        list.push({
          id: e.id,
          ...(access
            ? {}
            : { turn: turn.id, chat: turn.chat || data.id || activeChat }),
          inlineTerminal: e === launch,
          name: e.title || e.name,
          tool: e.name,
          ok: end ? !end.failed : null,
          startedAt: e.at,
          endedAt: end?.at,
          durationMs:
            end?.durationMs ??
            (end?.at && e.at ? Date.parse(end.at) - Date.parse(e.at) : null),
        });
        steps.set(index, list);
      }
      const says = new Map(
        turn.events
          .filter((e) => e.kind === "say" && e.text)
          .map((e) => [e.step ?? 0, e.text]),
      );
      for (const index of says.keys())
        if (!steps.has(index)) steps.set(index, []);
      tools = toolActivityNode(
        {
          activityId: "chat:" + turn.id,
          steps: [...steps]
            .sort((a, b) => a[0] - b[0])
            .map(([index, tools]) => ({
              index,
              tools,
              say: says.get(index),
              hideCounter: direct,
              label: direct
                ? ""
                : (turn.provider || data.provider) === "codex"
                  ? (data.projectId ? "After Codex turn " : "Codex turn ") +
                    (index + 1)
                  : "",
            })),
        },
        parallelTools,
      );
    }
    const at = turn.endedAt || turn.at;
    const stamp = at
      ? new Date(at).toLocaleTimeString([], {
          hour: "2-digit",
          minute: "2-digit",
        })
      : "";
    // Owner 6 Dec: the whole line (tools, time, duration, price) opens the turn's details, with or without tools.
    const toolCount = turn.toolCount ?? starts.length;
    const toolLabel = toolCount
      ? toolCount + (toolCount === 1 ? " tool" : " tools")
      : "";
    const usd = turn.usd?.length
      ? "$" + turn.usd.map((v) => v.toFixed(v < 0.01 ? 4 : 2)).join("–")
      : "";
    // Owner 11 Dec: the row shows the price (an API list-price estimate on a subscription); the tool count only when no price is known.
    // Owner 11 Dec: the row links to the commit this message merged; it opens in the commit window.
    const mergedTo = data.projectId && !data.feed ? turn.mergeCommit : "";
    const facts = [
      live
        ? turn.waitUntil
          ? (/asked to wait/.test(turn.switchReason || "")
              ? "The provider asked to wait · tries again "
              : "Waiting for quota · resumes ") +
            new Date(turn.waitUntil).toLocaleString()
          : "Working…"
        : usd || toolLabel,
      !live && spanMs(turn.ms),
      turn.model,
      turn.effort,
      turn.transport,
    ].filter(Boolean);
    const message = (who, html) => {
      const key = "message:" + who + ":" + turn.id;
      return (
        <div
          key={who}
          class={"msg" + (openMessages.has(key) ? " open" : "")}
          data-scroll-key={key}
          data-quote-turn={turn.id}
          data-quote-part={
            data.feed ? undefined : who === "reply" ? "reply" : "message"
          }
          ref={rawHtml(html)}
        />
      );
    };
    const writer = turn.sender || turn.by || "Owner",
      sender = data.feed && turn.title ? turn.title + " · " + writer : writer;
    const incoming = () =>
      cachedChatHtml(
        "owner:" + turn.id,
        (turn.source || "") +
          "|" +
          turn.text +
          "|" +
          (turn.images?.length || 0),
        () =>
          (turn.source ? agentEventHtml(turn) : chatMd(turn.text)) +
          chatImagesHtml(turn.images),
      );
    const reply = () =>
      cachedChatHtml(
        "reply:" + turn.id,
        turn.answer +
          "|" +
          (turn.produced || [])
            .filter((item) => item.kind === "decision" && !item.answered)
            .map((item) => item.id + ":" + item.title)
            .join("|"),
        () =>
          linkAskedDecisions(
            chatMd(turn.answer, {
              project: data.projectId,
              chat: turn.chat || data.id,
            }),
            turn,
          ),
      );
    const start = data.projectId && turn.id === data.projectId;
    return (
      <div
        key={turn.id}
        class="ex"
        id={"turn-" + turn.id}
        data-agent-turn={turn.id}
      >
        {start ? null : (
          <div
            key="asked"
            class={"turn " + (turn.source ? "board-event" : "owner")}
          >
            <div key="head" class="turn-head">
              <small key="by" class="turn-by" data-no-translate="">
                {sender + editedNote(turn.edited)}
              </small>
              {data.feed ? null : (
                <button
                  key="quote"
                  type="button"
                  class="quote-whole"
                  title="Quote this message in yours"
                  onClick={() => quoteWhole(turn, "message")}
                >
                  Quote
                </button>
              )}
            </div>
            {hasPlaces(turn) ? null : quotesNode(turn.quotes)}
            {hasPlaces(turn) ? (
              <div
                key="placed"
                class="msg open"
                data-scroll-key={"message:owner:" + turn.id}
                data-quote-turn={turn.id}
                data-quote-part={data.feed ? undefined : "message"}
              >
                {placedNodes("owner:" + turn.id, turn)}
              </div>
            ) : (
              message("owner", incoming())
            )}
          </div>
        )}
        <div key="session" class="turn session">
          <div key="meta" class="agent-turn-activity">
            {access ? (
              <small>{[...facts, stamp].filter(Boolean).join(" · ")}</small>
            ) : (
              <button
                key="open"
                type="button"
                data-chat-turn={turn.id}
                data-turn-chat={turn.chat}
                title="Open what happened in this turn"
              >
                {facts.join(" · ") + (facts.length ? " · " : "")}
                <time datetime={at}>{stamp}</time>
              </button>
            )}
            {mergedTo ? (
              <a
                key="commit"
                data-turn-commit={mergedTo}
                data-produced-text={
                  "Commit " + mergedTo + "\nOpen the commit this message made"
                }
                href={
                  "/board/diff?" +
                  new URLSearchParams({
                    ray: RAY,
                    project: data.projectId,
                    hash: mergedTo,
                  }).toString()
                }
                onClick={(e) => {
                  if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
                  e.preventDefault();
                  openCommitDiff(e.currentTarget);
                }}
              >
                {"commit " + mergedTo.slice(0, 7)}
              </a>
            ) : null}
            {ONE_CHAT &&
            !personalOpen &&
            !workspaceView &&
            !data.feed &&
            !messageOpen() ? (
              <a
                key="open-message"
                class="open-message"
                data-open-message=""
                href={messageHref(turn.id)}
                title="Open this message and carry on from it"
              >
                Open
              </a>
            ) : null}
            {turn.answer && !live && !data.feed ? (
              <button
                key="quote"
                type="button"
                class="quote-whole"
                title="Quote this reply in your message"
                onClick={() => quoteWhole(turn, "reply")}
              >
                Quote
              </button>
            ) : null}
            {turn.answer && !live && !data.feed && showsElsewhere() ? (
              <button
                key="elsewhere"
                type="button"
                class="quote-whole reply-elsewhere"
                title="Show this reply in another chat"
                onClick={() =>
                  void quoteElsewhere([replyEmbedLine(replyHref(turn.id))])
                }
              >
                In another chat
              </button>
            ) : null}
            {/* Owner 11 Dec: Delete sits in a three-dot menu that shows when the pointer is on this row. */}
            {!live && !data.feed && mayManage() ? (
              <details key="menu" class="row-menu turn-menu">
                <summary key="s" aria-label="Message actions">
                  ⋯
                </summary>
                <div key="d">
                  <button key="delete" type="button" data-delete-turn={turn.id}>
                    Delete message
                  </button>
                </div>
              </details>
            ) : null}
          </div>
          {turn.asleep ? (
            <p
              key="asleep"
              class="turn-switched"
              role="status"
              data-turn-asleep=""
            >
              {asleepLine(turn.asleep)}
            </p>
          ) : null}
          {turn.ultraAsMax === "first" ? (
            <p
              key="ultra"
              class="turn-switched"
              role="status"
              data-ultra-as-max=""
            >
              {ULTRA_LINE}
            </p>
          ) : null}
          {switchNotice ? (
            <p
              key="switched"
              class="turn-switched"
              role="status"
              data-model-switched=""
            >
              {switchExplained(turn.switchReason, turn.switched)}
            </p>
          ) : null}
          {tools}
          {turn.answer ? message("reply", reply()) : null}
          {turn.answer && !live && turn.produced?.length
            ? producedNode(turn.produced)
            : null}
          {access || data.feed ? null : topicLinks(RAY, parallelChats, turn.id)}
          {turn.error ? (
            <p
              {...(canResume
                ? { key: "error", class: "bad", role: "status" }
                : { key: "error", class: "mute" })}
            >
              {plainStop(turn.error)}
            </p>
          ) : null}
          {blocked || null}
          {turn.error && canResume ? (
            <button
              key="continue"
              type="button"
              class="quiet"
              data-continue-turn={turn.id}
              data-resume-chat={turn.chat || data.id}
            >
              {toolCount || turn.hasSteps ? "Continue" : "Retry"}
            </button>
          ) : null}
          {turn.error && canResume ? (
            <output key="continue-out" class="mute" aria-live="polite" />
          ) : null}
          {null}
        </div>
      </div>
    );
  }
  let lastFeed = null;
  async function loadFeedChat() {
    try {
      const response = await fetch(
        "/api/rays/" + encodeURIComponent(RAY) + "/feed?limit=40",
        { cache: "no-store", signal: AbortSignal.timeout(5000) },
      );
      if (response.ok) lastFeed = feedChat((await response.json()).turns);
    } catch {}
  }
  /** On the workspace view the chat is its own conversation: the messages sent from it and their replies, plus one just sent. */
  function feedView(data) {
    if (
      !workspaceView ||
      access ||
      workspaceAgentChat ||
      data.feed ||
      !lastFeed
    )
      return data;
    const sent = withSentMessage.sent?.turn,
      project = deliveryData?.projects.find(
        (item) => item.id === selectedProject,
      );
    return sent && !lastFeed.turns.some((turn) => turn.id === sent.id)
      ? {
          ...lastFeed,
          busy: true,
          turns: [
            ...lastFeed.turns,
            { ...sent, title: project?.title, busy: true, optimistic: true },
          ],
        }
      : lastFeed;
  }
  // Owner 20 Dec: a message sent while the agent works shows below the running reply as waiting; it joins the next turn.
  const queuedEdits = new Map();
  function editedNote(edited) {
    return edited ? " · edited" + (edited.by ? " by " + edited.by : "") : "";
  }
  function waitingTurnNode(item, data) {
    const me = window.__arpehMe,
      edit = queuedEdits.get(item.id);
    const mine =
        !access && (!me?.guest || (!!item.author && item.author === me.author)),
      canEdit = item.editable && mine,
      mayPutFirst = mine && !item.urgent;
    function close() {
      queuedEdits.delete(item.id);
      drawParallelChat(data);
    }
    async function save() {
      const chat = activeChat,
        whole = hasPlaces(item) ? joinParts(edit.parts, item.quotes) : null;
      try {
        const r = await withPageToken(
          thisChatUrl(chat) + "/turns/" + encodeURIComponent(item.id),
          JSON.stringify({
            editQueued: true,
            text: whole ? whole.text : edit.parts[0],
            ...(whole
              ? { places: whole.quotes.map((quote) => quote.pos) }
              : {}),
            previous: edit.previous,
          }),
          AbortSignal.timeout(15000),
        );
        const result = await r.json();
        if (!r.ok) throw Error(result.error || "Could not save the edit.");
        queuedEdits.delete(item.id);
        if (chat === activeChat) await loadParallelChat();
      } catch (e) {
        alert(e.message);
      }
    }
    async function first() {
      const chat = activeChat;
      try {
        const r = await withPageToken(
          thisChatUrl(chat) + "/turns/" + encodeURIComponent(item.id),
          JSON.stringify({ urgentQueued: true }),
          AbortSignal.timeout(15000),
        );
        const result = await r.json();
        if (!r.ok) throw Error(result.error || "Could not put it first.");
      } catch (e) {
        alert(e.message);
      }
      if (chat === activeChat) await loadParallelChat();
    }
    async function remove() {
      if (!confirm("Remove this waiting request? It will not start.")) return;
      const chat = activeChat;
      try {
        const r = await withPageToken(
          thisChatUrl(chat) + "/turns/" + encodeURIComponent(item.id),
          JSON.stringify({ removeQueued: true }),
          AbortSignal.timeout(15000),
        );
        const result = await r.json();
        if (!r.ok) throw Error(result.error || "Could not remove it.");
      } catch (e) {
        alert(e.message);
      }
      if (chat === activeChat) await loadParallelChat();
    }
    const html = cachedChatHtml(
      "waiting:" + item.id,
      (item.text || "") + "|" + (item.images?.length || 0),
      () =>
        chatMd(item.text || "") +
        (item.images?.length ? chatImagesHtml(item.images) : ""),
    );
    return (
      <div
        key={"waiting:" + item.id}
        class="ex waiting"
        id={"turn-" + item.id}
        data-waiting-turn={item.id}
      >
        <div key="asked" class="turn owner">
          <small key="by" class="turn-by" data-no-translate="">
            {item.sender || item.by || "Owner"}
            {" · queued" +
              (item.urgent ? " first" : "") +
              editedNote(item.edited) +
              " "}
            {canEdit && !edit ? (
              <button
                type="button"
                style="margin-left:8px;font:inherit;color:inherit;padding:0;border:none;background:none;text-decoration:underline"
                data-edit-queued=""
                onClick={() => {
                  queuedEdits.set(item.id, {
                    parts: hasPlaces(item)
                      ? splitParts(item.text, item.quotes)
                      : [item.text],
                    previous: item.text,
                  });
                  drawParallelChat(data);
                  const el = document
                    .getElementById("turn-" + item.id)
                    ?.querySelector("textarea");
                  el?.focus();
                  el?.setSelectionRange(el.value.length, el.value.length);
                }}
              >
                Edit
              </button>
            ) : null}
            {mayPutFirst && !edit ? (
              <button
                type="button"
                style="margin-left:8px;font:inherit;color:inherit;padding:0;border:none;background:none;text-decoration:underline"
                data-first-queued=""
                title="Start it before everything else that waits"
                onClick={first}
              >
                Do first
              </button>
            ) : null}
            {canEdit && !edit ? (
              <button
                type="button"
                style="margin-left:8px;font:inherit;color:inherit;padding:0;border:none;background:none;text-decoration:underline"
                data-remove-queued=""
                onClick={remove}
              >
                Remove
              </button>
            ) : null}
          </small>
          {hasPlaces(item) ? null : quotesNode(item.quotes)}
          {edit ? (
            <div key="edit" class="msg open" style="opacity:1">
              {edit.parts.flatMap((_, i) => [
                i ? (
                  <div key={"quote" + i} class="quote-list">
                    {quoteItem(item.quotes[i - 1])}
                  </div>
                ) : null,
                <textarea
                  key={"part" + i}
                  aria-label="Edit queued message"
                  data-queue-text=""
                  rows={edit.parts.length > 1 ? 2 : 4}
                  style="display:block;box-sizing:border-box;width:100%;font:inherit;color:inherit;background:transparent;border:1px solid var(--rule);padding:8px"
                  value={edit.parts[i]}
                  onInput={(e) => (edit.parts[i] = e.target.value)}
                />,
              ])}
              <button data-save-queued="" type="button" onClick={save}>
                Save
              </button>{" "}
              <button type="button" onClick={close}>
                Cancel
              </button>
            </div>
          ) : hasPlaces(item) ? (
            <div key="placed" class="msg open">
              {placedNodes("waiting:" + item.id, item)}
            </div>
          ) : (
            <div key="msg" class="msg" ref={rawHtml(html)} />
          )}
        </div>
        {item.quota || data?.restartWait || data?.diskWait ? (
          <p key="note" class="turn-waiting mute">
            {item.quota
              ? "Waiting for quota"
              : data.restartWait
                ? "The board is updating. Your message is saved and will start by itself."
                : "This computer's disk is full. Your message is saved and will start by itself once there is room."}
          </p>
        ) : null}
      </div>
    );
  }
  /** Owner 24 Dec: only when nothing has quota does a message wait; the chat says until when and offers a way out right there. */
  async function endQuotaWait(button, route, body) {
    const box = button.closest("[data-quota-wait]"),
      say = box.querySelector("output"),
      controls = box.querySelectorAll("button,select");
    for (const el of controls) el.disabled = true;
    say.textContent = "";
    try {
      const response = await withPageToken(
        thisChatUrl(activeChat) + route,
        JSON.stringify({ ...body, waiting: true }),
        AbortSignal.timeout(15000),
      );
      const result = await response.json().catch(() => ({}));
      if (!response.ok)
        throw Error(result.error || "Could not change the waiting messages.");
    } catch (error) {
      say.textContent =
        error.name === "TimeoutError"
          ? "The board did not answer. Try again."
          : error.message;
    } finally {
      for (const el of controls) el.disabled = false;
      void loadParallelChat();
    }
  }
  function quotaWaitNode(data) {
    const wait = data.quotaWait;
    if (!wait) return null;
    const held = new Set(
      (data.waiting || []).flatMap((item) =>
        item.quota ? [item.model || data.model] : [],
      ),
    );
    const choose = mayManage() || !!window.__arpehMe?.guest;
    const fill = (el) => {
      if (!el || el.options.length) return;
      const models = workspaceCatalog?.models || [];
      if (!models.length) {
        void loadWorkspaceModels()
          .then((catalog) => {
            workspaceCatalog ??= catalog;
            if (catalog.models?.length) fill(el);
          })
          .catch(() => {});
        return;
      }
      fillModelMenu(
        el,
        models,
        (models.find((m) => !held.has(m.id) && !m.unlisted) || models[0]).id,
      );
    };
    return (
      <section
        key="quota-wait"
        class="quota-wait"
        role="status"
        data-quota-wait=""
      >
        <p key="why">
          <strong>
            {wait.reason
              ? "The subscription could not be used: " + wait.reason
              : wait.slow
                ? "The provider is not taking requests for this model right now."
                : "Waiting for " +
                  (wait.scope ? wait.scope + " " : "") +
                  "quota."}
          </strong>{" "}
          {(wait.count === 1
            ? "1 message waits"
            : wait.count + " messages wait") +
            (wait.guessed
              ? ". The next try is " + quotaTime(wait.resetsAt) + "."
              : ". Next reset: " + quotaTime(wait.resetsAt) + ".")}
          {wait.review
            ? " The board retries the review automatically. Your chat model stays the same."
            : !wait.slow && !wait.reason
              ? " The board can switch subscriptions automatically, but changing providers is up to you."
              : null}
        </p>
        {choose ? (
          <div key="actions" class="quota-wait-actions">
            {!wait.review ? (
              <>
                <select
                  key="model"
                  aria-label="Model for the waiting messages"
                  data-quota-model=""
                  ref={fill}
                />
                <button
                  key="switch"
                  type="button"
                  data-quota-switch=""
                  onClick={(e) =>
                    endQuotaWait(e.currentTarget, "/model", {
                      model:
                        e.currentTarget.parentElement.querySelector("select")
                          .value,
                    })
                  }
                >
                  Switch model
                </button>
              </>
            ) : null}
            {mayManage() ? (
              <button
                key="stop"
                type="button"
                class="quiet"
                data-quota-stop=""
                onClick={(e) => endQuotaWait(e.currentTarget, "/stop", {})}
              >
                Stop
              </button>
            ) : null}
          </div>
        ) : null}
        <output key="say" class="bad" aria-live="polite" />
      </section>
    );
  }
  // Display only: never replace the shared chat, its busy turn, or its navigation targets.
  phoneLayout.addEventListener("change", () => {
    if (agentMenuTrigger?.classList.contains("row-menu"))
      rowMenu.close(agentMenuTrigger);
    if (!TASK_BOARD && activeChatData) drawParallelChat(activeChatData);
  });
  function chatAudience(data) {
    const me = window.__arpehMe;
    if (!access && !me?.guest && !me?.shared) return null;
    const mine = (item) =>
      item === withSentMessage.sent?.turn ||
      (item.optimistic && item.id === withSentMessage.sent?.turn.id) ||
      (access
        ? item.mine
        : me?.guest
          ? item.author
            ? item.author === me.author
            : !!item.by && item.by === me.name
          : !item.by && !item.author);
    // A linked message shows whoever wrote it; the saved choice stays as it is.
    const linked =
      location.hash.startsWith("#turn-") &&
      data.turns.find((t) => "#turn-" + t.id === location.hash);
    // A topic is a shared discussion: its link shows the same messages to everyone who may open it.
    const everyone = personalOpen || !!data.topic || me?.audience?.() === "all";
    return {
      show: (item) =>
        everyone || item === linked || item.id === turnHash() || mine(item),
    };
  }
  // Owner 23 Dec: Mine or Everyone is chosen in the sidebar settings, not in a row of the chat.
  window.addEventListener("arpeh-chat-audience", () => {
    if (!activeChatData) return;
    followLog = true;
    drawParallelChat(activeChatData);
  });
  function drawParallelChat(data) {
    chatDrawnEdit = !!P?.editEnabled;
    data = feedView(data);
    parallelTools.clear();
    const card = linkedParallelCard(data.card);
    const brief = !data.card ? null : card ? (
      <button
        key="card"
        type="button"
        data-open-chat-card=""
        onClick={() => openCard(data.card.result, card.index)}
      >
        {data.card.title}
      </button>
    ) : (
      <span key="card">{data.card.title}</span>
    );
    // Owner 7 Dec: no Review changes link; the agent merges its own work and the Repo tab lists the commits.
    const where =
      data.projectId || data.workspace ? null : (
        <div
          key="checkout"
          class="checkout-location"
          tabindex="0"
          aria-label="Checkout path"
          data-scroll-key={"checkout:" + data.id}
        >
          {"Checkout "}
          <code>{data.checkout}</code>
        </div>
      );
    const hasHistory = data.turns.length || data.waiting?.length;
    const openId = messageOpen(),
      thread = openId
        ? threadOf([...data.turns, ...(data.waiting || [])], openId).map(
            (turn) => turn.id,
          )
        : [],
      again = openId === messageThread.id,
      arrived =
        !!openId &&
        again &&
        messageThread.ids.size > 0 &&
        thread.length > messageThread.ids.size,
      rootWas = messageThread.root;
    messageThread = {
      id: openId,
      root: thread[0] || "",
      ids: new Set(thread),
      keys: again ? messageThread.keys : new Set(),
    };
    if (messageThread.root !== rootWas) tree?.paint();
    destinationChanged();
    const scope = openId ? null : chatAudience(data),
      current = data.turns.at(-1),
      working = data.feed ? data.turns.find((t) => t.busy) : current;
    if (scope)
      data = {
        ...data,
        shared: true,
        turns: data.turns.filter(scope.show),
        waiting: data.waiting?.filter(scope.show),
      };
    if (openId) {
      const inside = (item) => messageThread.ids.has(item.id),
        waiting = data.waiting?.filter(inside);
      data = {
        ...data,
        shared: true,
        turns: data.turns.filter(inside),
        waiting,
        quotaWait: waiting?.length ? data.quotaWait : undefined,
      };
    }
    // A report sent when delegated work ends is not a message the person wrote.
    // Split only the display, after audience filtering. Keep the transcript and the current turn intact.
    if (personalOpen && notices && data.id === personalChat) {
      const reports = data.turns.filter((turn) => turn.source === "event");
      tradRender(
        <>
          {reports.reverse().map((turn) => chatTurnNode(data, turn, current))}
        </>,
        notices.reports,
      );
      if (reports.length)
        data = {
          ...data,
          turns: data.turns.filter((turn) => turn.source !== "event"),
        };
    }
    const hiddenResume =
      scope && current?.source === "restart" && !scope.show(current);
    const hiddenWork =
      scope && data.busy && working && !scope.show(working) ? (
        <span role="status">
          {working.waitUntil
            ? /asked to wait/.test(working.switchReason || "")
              ? "Waiting for the provider"
              : "Waiting for quota"
            : "Agent working for " +
              (working.by ||
                (working.source ? "" : working.sender) ||
                "Owner") +
              "…"}
        </span>
      ) : null;
    const topicNote = topicNotes(RAY, data, () => {
      const ask = "Resolve the merge conflict and keep both changes.";
      if (ONE_CHAT && !personalOpen && !branchOpen())
        return tellPersonal({ text: ask });
      chatBox.value = ask;
      chatText.dispatchEvent(new Event("input", { bubbles: true }));
      chatBox.focus();
    });
    tradRender(
      <>
        {openId ? (
          <button
            key="home"
            type="button"
            class="quiet"
            data-message-home=""
            onClick={() =>
              openPlace(place(), {
                topic: workspaceView ? "" : ownRowChat(),
                turn: "",
                pane: selectedCard || selectedItem ? "overview" : "chat",
              })
            }
          >
            {workspaceView || !(selectedCard || selectedItem)
              ? "← All messages"
              : selectedCard
                ? "← The requirement"
                : "← Its page"}
          </button>
        ) : null}
        {topicNote}
        {hiddenResume ? (
          <span role="status">The board restarted; the agent continued. </span>
        ) : null}
        {hiddenWork}
        {brief}
        {where}
      </>,
      parallelMeta,
    );
    parallelMeta.hidden = !(
      openId ||
      topicNote ||
      hiddenResume ||
      hiddenWork ||
      brief ||
      where
    );
    // The reader may have scrolled just before this redraw, with the scroll event still to come.
    if (readerMoved()) followLog = nearLogEnd();
    const keptTop = parallelLog.scrollTop,
      keptFollow = followLog;
    drawGuard = performance.now() + 250;
    renderKeepingScroll(
      parallelLog,
      data.turns.length || data.waiting?.length || data.quotaWait ? (
        <>
          {[
            ...data.turns.map((turn) => chatTurnNode(data, turn, current)),
            quotaWaitNode(data),
            ...(data.waiting || []).map((item) => waitingTurnNode(item, data)),
          ]}
        </>
      ) : (
        <p class="mute">
          {openId
            ? messageMissing === openId
              ? "This message is no longer there. It may have been deleted."
              : "Opening the message…"
            : hasHistory && !personalOpen
              ? "Mine hides messages from others. Choose Everyone in personal settings to see them."
              : data.busy || data.preparing
                ? "The agent is working…"
                : data.card
                  ? "Tell the chat how you’d like it to work on this card."
                  : data.feed
                    ? "This is the workspace chat. A message sent here goes to the project it is about, and its reply shows here. Each project keeps its own chat on its page."
                    : "Send a message to start this chat."}
        </p>
      ),
    );
    // An open message is read whole, with its answers; what the reader folds stays folded.
    if (openId)
      for (const part of parallelLog.querySelectorAll(
        ".msg[data-scroll-key]",
      )) {
        const key = part.dataset.scrollKey;
        if (messageThread.keys.has(key)) continue;
        messageThread.keys.add(key);
        openMessages.add(key);
        part.classList.add("open");
      }
    const linked =
      location.hash.startsWith("#turn-") &&
      document.getElementById(location.hash.slice(1));
    parallelLog
      .querySelectorAll("[data-highlight]")
      .forEach((el) => el.removeAttribute("data-highlight"));
    const quoted = quotedPlace && location.hash === "#turn-" + quotedPlace.turn;
    linked &&
      !quoted &&
      linked.querySelector(".owner")?.setAttribute("data-highlight", "");
    if (linked && linkedTurnShown !== location.hash) {
      linkedTurnShown = location.hash;
      if (!TASK_BOARD) {
        if (projectDetail !== "chat") showProjectDetails("chat");
        else setMobilePane("agents");
      }
      const request = linked.querySelector(".owner .msg");
      if (request) {
        request.classList.add("open");
        openMessages.add(request.dataset.scrollKey);
      }
      const reply = linked.querySelector(".turn.session .msg");
      if (reply) {
        reply.classList.add("open");
        openMessages.add(reply.dataset.scrollKey);
      }
      // The chat stays at the linked turn when it is drawn again, instead of following its end.
      followLog = false;
      linked.scrollIntoView({ block: "start" });
      const original = quotedPlace?.part === "reply" ? reply : request;
      if (quoted && original) showQuoted(original, quotedPlace);
      logDrawn();
    } else if (arrived) {
      // What was just written under the open message comes into sight once; its growing reply moves nothing.
      followLog = false;
      document
        .getElementById("turn-" + thread.at(-1))
        ?.scrollIntoView({ block: "start" });
      logDrawn();
    } else {
      if (keptFollow) parallelLog.scrollTop = parallelLog.scrollHeight;
      else parallelLog.scrollTop = keptTop;
      followLog = keptFollow;
      logDrawn();
    }
    logBusy = !!data.busy;
    jumpLatest.hidden = followLog || !logBusy || parallelLog.hidden;
  }
  // Owner 7 Dec: a decision the agent asked in this turn and names in its reply opens when clicked. The ask_decision
  // result says: Asked "<title>" (<id>).
  // Owner 20 Dec: under a reply, what its turn produced: decisions, changed documents and Result files, requests sent to
  // other projects. Each opens it: the decision, the document, or that project's chat at the turn the request started.
  // Owner 23 Dec: a requirement the turn changed shows its card's status as it is now, read from the board's own list.
  const producedTask = (id) => {
    for (const project of deliveryData?.projects || []) {
      const task = project.tasks?.find(
        (item) => !item.archived && item.id === id,
      );
      if (task) return task;
    }
  };
  function requirementState(task) {
    if (!task) return null;
    if (task.checking)
      return task.script
        ? ["running", "Running"]
        : ["unchecked", "Writing check"];
    const lane = access ? task.lane : taskLane(task);
    return [
      lane === "passing" || lane === "failing" ? lane : "unchecked",
      laneTitle(lane),
    ];
  }
  function producedRequirementNode(item) {
    const task = producedTask(item.id),
      gone = item.change === "deleted" || (!!deliveryData && !task);
    const kind = {
      added: "Added",
      edited: "Edited",
      check: "Check changed",
      deleted: "Deleted",
    }[item.change];
    const text = String(task?.text || item.text),
      start =
        task?.name ||
        (text.length > 72 ? text.slice(0, 72).trimEnd() + "…" : text);
    const state = gone
      ? item.change === "deleted"
        ? null
        : ["unchecked", "No longer on the board"]
      : requirementState(task);
    const parts = [
      <small key="kind">{kind}</small>,
      " " + start,
      state ? (
        <small key="state" class={"req-state req-" + state[0]}>
          {state[1]}
        </small>
      ) : null,
    ];
    if (gone)
      return (
        <span key={"req:" + item.id} class="produced-gone" title={text}>
          {...parts}
        </span>
      );
    return (
      <a
        key={"req:" + item.id}
        data-produced-card={item.id}
        data-produced-text={kind + ": " + text}
        href={
          "/board/p/" +
          encodeURIComponent(RAY) +
          "?project=" +
          encodeURIComponent(
            addresses(RAY, task?.project || item.projectId, "").slug,
          ) +
          "&requirement=" +
          encodeURIComponent(item.id)
        }
      >
        {...parts}
      </a>
    );
  }
  let producedStates = "";
  /** The chat's own data does not change when a check runs, so its requirement links are drawn again when the board's list does. */
  function refreshProducedRequirements() {
    const items = (activeChatData?.turns || []).flatMap((turn) =>
      (turn.produced || []).filter((item) => item.kind === "requirement"),
    );
    if (!items.length) return;
    const states = JSON.stringify([
      activeChat,
      ...items.map((item) => {
        const task = producedTask(item.id);
        return [item.id, task?.text, requirementState(task)];
      }),
    ]);
    if (states === producedStates) return;
    producedStates = states;
    drawParallelChat(activeChatData);
  }
  /** ?requirement=<card> (a link opened in a new tab) opens that card once. */
  function openLinkedRequirement() {
    const url = new URL(location.href),
      id = url.searchParams.get("requirement");
    if (!id || !P) return;
    url.searchParams.delete("requirement");
    history.replaceState(
      history.state,
      "",
      url.pathname + url.search + url.hash,
    );
    const task = producedTask(id);
    if (task) inspectBoardTask(task);
  }
  function producedNode(items) {
    return (
      <nav
        key="produced"
        class="turn-produced"
        aria-label="What this turn produced"
      >
        {items.map((item, i) => {
          if (item.kind === "requirement") return producedRequirementNode(item);
          if (item.kind === "more")
            return (
              <span key="more" class="turn-produced-more">
                {item.count + " more"}
              </span>
            );
          const branch =
            item.result && /^branches\/([^/]+)\/index\.tsx$/.exec(item.name);
          const resultName = branch && producedTask(branch[1])?.name;
          const kind =
            item.kind === "decision"
              ? item.answered
                ? "Answer read"
                : "Decision"
              : item.kind === "message"
                ? "Sent to"
                : item.result
                  ? "Result"
                  : { added: "Added", edited: "Edited", deleted: "Deleted" }[
                      item.change
                    ] || "Document";
          // Owner 21 Dec: a document link says whether the turn added, edited or deleted it and keeps the range for History.
          const attrs =
            item.kind === "decision"
              ? {
                  class: "dec",
                  "data-decision": item.id,
                  "data-produced-text": kind + ": " + item.title,
                  href: "?decision=" + encodeURIComponent(item.id),
                }
              : item.kind === "message"
                ? item.href
                  ? {
                      href: item.href,
                      "data-produced-message": "1",
                      "data-produced-text": item.text || "",
                    }
                  : {
                      "data-produced-message": "1",
                      "data-produced-project": item.projectId,
                      "data-produced-turn": item.turn,
                      "data-produced-text": item.text || "",
                      href:
                        "/board/p/" +
                        encodeURIComponent(RAY) +
                        "?project=" +
                        encodeURIComponent(
                          addresses(RAY, item.projectId, "").slug,
                        ) +
                        "#turn-" +
                        item.turn,
                    }
                : {
                    "data-produced-text":
                      kind +
                      ": " +
                      item.name +
                      (item.ref ? "\n" + item.ref : ""),
                    "data-produced-doc": item.ref,
                    "data-produced-change": item.change || "",
                    "data-produced-from": item.from || "",
                    "data-produced-to": item.to || "",
                    class: item.change ? "doc-" + item.change : undefined,
                    href: "#",
                  };
          return (
            <a key={"p" + i} {...attrs}>
              <small key="kind">{kind}</small>
              {" " +
                (item.kind === "decision"
                  ? item.title
                  : item.kind === "message"
                    ? [
                        item.project,
                        item.selection && "Requested: " + item.selection,
                      ]
                        .filter(Boolean)
                        .join(" · ")
                    : resultName || item.name)}
              {item.kind === "message" ? (
                <span
                  data-sent-status=""
                  style="font-size:0.9em;font-weight:500"
                >
                  …
                </span>
              ) : null}
              {item.kind === "message" ? (
                <span key="route" data-sent-route="" />
              ) : null}
            </a>
          );
        })}
      </nav>
    );
  }
  /** Owner 25 Dec: a request sent to another project opens its turn details over this page. Its link names the workspace
   * and the turn; the board finds the chat. A turn this board cannot read keeps its normal link. */
  if (!access)
    watchSent(async (at) => {
      if (!boardTurn(at)) return null;
      const local = at.origin === location.origin;
      if (!local && window.__arpehMe?.guest) return null;
      const signal = AbortSignal.timeout(8000);
      const r = local
        ? await fetch(
            "/api/rays/" +
              encodeURIComponent(at.pathname.split("/")[3]) +
              "/feed?state=1&turn=" +
              at.hash.slice(6),
            { cache: "no-store", signal },
          )
        : await withPageToken(
            "/api/board/remote-turn",
            JSON.stringify({ link: at.href, state: true }),
            signal,
          );
      if (!r.ok) return null;
      const { state, route } = await r.json();
      return state ? { state, model: route?.model } : null;
    });
  function openSentTurn(link) {
    clearTimeout(sentHoverTimer);
    hideSentHover();
    const href = link.href,
      at = new URL(href),
      turn = at.hash.slice("#turn-".length);
    let ray = at.pathname.split("/")[3],
      target = null;
    const leave = () => {
      location.assign(href);
      return new Promise(() => {});
    };
    const refused = () => Error("You do not have access to this request.");
    const gone = () =>
      Error("This request is no longer there. It may have been deleted.");
    const answer = async (response) => {
      const data = await response.json();
      if (response.status === 403) throw refused();
      if (!response.ok)
        throw Error(data.error || "The details could not be loaded.");
      return data;
    };
    const find = async () => {
      const response = await fetch(
        "/api/rays/" + encodeURIComponent(ray) + "/feed?turn=" + turn,
        { cache: "no-store", signal: AbortSignal.timeout(20000) },
      );
      const found =
        response.status === 404 ? null : (await answer(response)).target;
      // A chat that moved with its project answers from the workspace it is in now.
      if (found?.ray) ray = found.ray;
      return found;
    };
    const here = async (body) => {
      if (!target || target.waiting) {
        target = await find();
        if (!target) {
          // The page address of a moved project or a renamed workspace forwards to the new one.
          const page = await fetch(at.pathname + at.search, {
            signal: AbortSignal.timeout(20000),
          });
          const now = new URL(page.url).pathname.split("/")[3];
          if (!page.redirected || !now || now === ray) throw gone();
          ray = now;
          target = await find();
        }
        if (!target) throw gone();
        if (target.waiting) return { waiting: true };
      }
      return answer(
        await withPageToken(
          "/api/rays/" +
            encodeURIComponent(ray) +
            "/chats/" +
            encodeURIComponent(target.chat) +
            "/turns/" +
            turn,
          JSON.stringify(body),
          AbortSignal.timeout(20000),
        ),
      );
    };
    const elsewhere = async (body) => {
      const response = await withPageToken(
        "/api/board/remote-turn",
        JSON.stringify({ ...body, link: href }),
        AbortSignal.timeout(30000),
      );
      if (response.status === 404) return leave();
      const data = await answer(response);
      if (!data.target) throw gone();
      return data.target.waiting ? { waiting: true } : data.details;
    };
    openTurnDetails(null, turn, {
      href,
      ask: at.origin === location.origin ? here : elsewhere,
    });
  }
  function linkAskedDecisions(html, turn) {
    for (const item of turn.produced || []) {
      if (item.kind !== "decision" || item.answered) continue;
      const { id, title } = item;
      if (!title || !id || html.includes('data-decision="' + esc(id) + '"'))
        continue;
      const link =
        '<a class="dec" data-decision="' +
        esc(id) +
        '" href="?decision=' +
        encodeURIComponent(id) +
        '">' +
        esc(title) +
        "</a>";
      // Only the first mention outside a tag; the rest stays plain text.
      const at = html.indexOf(esc(title));
      if (at >= 0 && html.lastIndexOf("<", at) <= html.lastIndexOf(">", at))
        html = html.slice(0, at) + link + html.slice(at + esc(title).length);
    }
    return html;
  }
  /** A link under a reply, in the chat and in What changed. */
  function openReplyLink(event) {
    const link = event.target.closest("a[href]");
    if (
      !link ||
      link.classList.contains("quote-ref") ||
      link.classList.contains("reply-source") ||
      event.button !== 0 ||
      event.ctrlKey ||
      event.metaKey ||
      event.shiftKey ||
      event.altKey
    )
      return;
    if (link.dataset.producedDoc) {
      const d = link.dataset;
      event.preventDefault();
      void openSourceInPanel(
        d.producedDoc,
        0,
        false,
        d.producedChange
          ? { change: d.producedChange, from: d.producedFrom, to: d.producedTo }
          : null,
      );
      return;
    }
    if (link.dataset.producedCard) {
      const task = producedTask(link.dataset.producedCard);
      if (task) {
        event.preventDefault();
        clearTimeout(sentHoverTimer);
        hideSentHover();
        inspectBoardTask(task);
      }
      return;
    }
    if (link.dataset.openMessage !== undefined) {
      event.preventDefault();
      goTo(link.href);
      return;
    }
    const destination = new URL(link.href);
    const localTurn =
      destination.origin === location.origin && boardTurn(destination);
    // A link to a message opens it as its page; a request an agent sent still opens its state.
    if (
      localTurn &&
      destination.searchParams.has("project") &&
      !link.dataset.producedMessage &&
      ONE_CHAT &&
      !access &&
      openBoardLink(link.href, "chat")
    ) {
      event.preventDefault();
      return;
    }
    if (link.dataset.producedMessage || localTurn) {
      if (access) return;
      // Another board must resolve the project and authorize the viewer itself.
      if (
        !link.dataset.producedMessage &&
        !window.__arpehMe?.guest &&
        !sameBoard(destination, new URL(location.href))
      )
        return;
      event.preventDefault();
      openSentTurn(link);
      return;
    }
    openChatLink(event, link);
  }
  parallelLog.addEventListener("click", openReplyLink);
  // A copied reference is a link to the message (#turn-<id>); opening it scrolls the chat to that message once.
  let linkedTurnShown = "",
    quotedPlace = null;
  /** Shows where a quote was taken, also when that message is not loaded yet. */
  /** Quoted words where they stand: on the page they were taken from, or in the message itself. */
  function showOriginal(quote) {
    quotedPlace = quote.turn ? quote : null;
    linkedTurnShown = chatSignature = "";
    goTo(quotedAt(quote));
    void loadParallelChat();
  }
  async function openQuoted(quote) {
    if (quote.from)
      return FRAMED
        ? window.parent.__arpehPage?.quoted(quote)
        : showOriginal(quote);
    if (ONE_CHAT && !personalOpen && !access) {
      quotedPlace = quote;
      linkedTurnShown = chatSignature = "";
      goTo(messageHref(quote.turn));
      return void loadParallelChat();
    }
    const id = activeChat;
    quotedPlace = quote;
    linkedTurnShown = chatSignature = "";
    history.replaceState(history.state, "", "#turn-" + quote.turn);
    await loadParallelChat();
    if (id !== activeChat || document.getElementById("turn-" + quote.turn))
      return;
    const state = composerState();
    state.status = activeChatData?.turns.some((turn) => turn.id === quote.turn)
      ? "The quoted message is hidden. Choose Everyone in personal settings to see it."
      : "The quoted message is no longer in this chat.";
    state.error = true;
    paintComposer();
  }
  /** The original of a shown reply opens in this page, and Back returns. */
  function openShownReply(event) {
    const link = event.target.closest("a.reply-source");
    if (
      !link ||
      link.target ||
      access ||
      event.button !== 0 ||
      event.ctrlKey ||
      event.metaKey ||
      event.shiftKey ||
      event.altKey
    )
      return;
    const to = new URL(link.href);
    event.preventDefault();
    history.pushState({ pane: "chat" }, "", to.pathname + to.search + to.hash);
    dispatchEvent(new PopStateEvent("popstate", { state: history.state }));
  }
  parallelLog.addEventListener("click", openShownReply);
  composedReplies?.addEventListener("click", openShownReply);
  const turnHash = () => /^#turn-([a-f0-9-]{36})$/.exec(location.hash)?.[1];
  async function resolveTurnLink() {
    const turn = turnHash();
    if (!turn || access || TASK_BOARD) return;
    const url = new URL(location.href);
    try {
      const res = await fetch(
        "/api/rays/" + encodeURIComponent(RAY) + "/feed?turn=" + turn,
        { cache: "no-store", signal: AbortSignal.timeout(8000) },
      );
      if (res.status === 404 && messageOpen() === turn) {
        messageMissing = turn;
        chatSignature = "";
        void loadParallelChat();
      }
      if (!res.ok) return;
      const { target } = await res.json();
      if (
        !workspaceView &&
        target?.projectId === selectedProject &&
        (target.ray ?? RAY) === RAY
      ) {
        // The linked message may be in another topic of this project.
        if (target.chat !== activeChat && turnHash() === turn) {
          askedTopic = target.chat;
          syncProjectChat();
        }
        return;
      }
      if (target?.projectId && url.href === location.href) {
        if (target.ray) url.pathname = "/board/p/" + target.ray;
        url.searchParams.delete("card");
        url.searchParams.set(
          "project",
          addresses(RAY, target.projectId, "").slug,
        );
        url.searchParams.set("topic", target.chat);
        history.replaceState(history.state, "", url);
        openPlace(placeOf(url), { push: false, topic: target.chat });
      }
    } catch {
      /* The workspace feed can still open a recent turn offline from the lookup. */
    }
  }
  window.addEventListener("hashchange", () => {
    linkedTurnShown = "";
    chatSignature = "";
    quotedPlace = null;
    forgetQuoted();
    void resolveTurnLink();
    void loadParallelChat();
  });
  // Owner 6 Dec: a reply that stopped early says plainly what happened (older turns kept the agent's own wording) and
  // the last one offers one Continue, which sends the same request as typing it.
  function plainStop(error) {
    const text = String(error || "");
    if (
      !/ended before (a final reply|it replied)|stopped before it replied/i.test(
        text,
      )
    )
      return text;
    const reason = /\((\w+)\)/.exec(text)?.[1] || "";
    return (
      (reason === "max_duration"
        ? "It ran out of time before replying."
        : reason === "aborted"
          ? "It was stopped before it replied."
          : reason.startsWith("max_")
            ? "It reached its limit for one turn before replying."
            : "It stopped before replying.") +
      " What it changed so far is kept."
    );
  }
  async function continueFromTurn(event) {
    const button = event.target.closest("[data-continue-turn]");
    if (!button || !activeChat) return;
    const out = button.nextElementSibling;
    const label = button.textContent;
    button.disabled = true;
    button.textContent = label === "Retry" ? "Retrying…" : "Continuing…";
    if (out) out.textContent = "";
    // A feed row can belong to a different chat than the composer. Never reroute the
    // word Continue, or overwrite the draft, attachments or pending send in either chat.
    const target = button.dataset.resumeChat,
      resumeTurnId = button.dataset.continueTurn;
    try {
      if (access) await access.retry(resumeTurnId);
      else {
        if (!target) throw Error("Open the project to continue.");
        const response = await withPageToken(
          thisChatUrl(target),
          JSON.stringify({ id: crypto.randomUUID(), resumeTurnId }),
          AbortSignal.timeout(15000),
        );
        if (!response.ok)
          throw Error(
            (await response.json().catch(() => null))?.error ||
              "Could not continue. Check the latest message.",
          );
      }
      followLog = true;
      await loadParallelChat();
      void loadParallelChats();
    } catch (error) {
      button.disabled = false;
      button.textContent = label;
      if (out) out.textContent = error.message;
      void loadParallelChat();
    }
  }
  parallelLog.addEventListener("click", continueFromTurn);
  async function deleteChatTurn(turn) {
    if (
      !activeChat ||
      !confirm(
        "Delete this message and its reply? The agent will no longer see it, and files attached to it are deleted for good.",
      )
    )
      return false;
    try {
      const r = await withPageToken(
        thisChatUrl(activeChat) + "/turns/" + encodeURIComponent(turn),
        JSON.stringify({ delete: true }),
        AbortSignal.timeout(15000),
      );
      const data = await r.json().catch(() => ({}));
      if (!r.ok) throw Error(data.error || "Could not delete this message.");
      await loadParallelChat();
      return true;
    } catch (error) {
      alert(error.message);
      return false;
    }
  }
  async function deleteFromTurn(event) {
    const button = event.target.closest("[data-delete-turn]");
    if (!button) return;
    button.disabled = true;
    if (!(await deleteChatTurn(button.dataset.deleteTurn)))
      button.disabled = false;
  }
  parallelLog.addEventListener("click", deleteFromTurn);
  function agentEventHtml(turn) {
    // Owner 7 Dec: a turn cut off by a board restart is continued by itself when the board is back.
    if (turn.source === "restart") {
      const broke =
        /^Your previous turn broke off before it replied because ([^.]+)[.]/.exec(
          turn.text,
        );
      return (
        '<div class="agent-event"><small>' +
        (broke
          ? "The reply broke off because " +
            esc(broke[1]) +
            "; the agent continued."
          : "The board restarted; the agent continued.") +
        "</small></div>"
      );
    }
    return (
      '<div class="agent-event"><small>Board event</small>' +
      "<p>" +
      esc(turn.text.split(String.fromCharCode(10))[0]) +
      "</p></div>"
    );
  }

  async function openChatInspection(title, url, draw) {
    const request = { inspection: url };
    beginPanel(request);
    panel.classList.add("wide");
    panelRender(panelNoteNode(title, "Loading…"));
    showPanel();
    try {
      const response = await withPageToken(
        url,
        "{}",
        AbortSignal.timeout(10000),
      );
      const data = await response.json();
      if (!response.ok) throw Error(data.error || "Could not load details.");
      if (panelCard === request) draw(data);
    } catch (error) {
      if (panelCard !== request) return;
      panelRender(
        <div class="pcard trace">
          <h2 key="title">{title}</h2>
          {retryNode(inspectionProblem(error))}
        </div>,
      );
      pbody.querySelector("[data-retry]").onclick = () =>
        openChatInspection(title, url, draw);
    }
  }
  function inspectionProblem(error) {
    if (error?.name === "TimeoutError" || error?.name === "AbortError")
      return "The board is taking too long to answer.";
    if (error instanceof TypeError) return "The board could not be reached.";
    if (error instanceof SyntaxError) return "The answer was cut off.";
    return error?.message || "The details could not be loaded.";
  }
  function retryNode(text) {
    return (
      <p key="note" class="mute" role="status">
        <span key="text">{text}</span>{" "}
        <button key="retry" type="button" class="trace-copy" data-retry="1">
          Retry
        </button>
      </p>
    );
  }
  for (const kind of ["wheel", "touchmove", "keydown", "pointerdown"])
    panel.addEventListener(
      kind,
      (event) => {
        if (!event.target.closest?.("[data-trace-jump]"))
          delete panel.dataset.traceJump;
      },
      { passive: true },
    );
  // Owner 23 Dec: Copy reference works at once (the turn is already known), the summary comes first, and a step's commands,
  // output and raw data load when that step is reached. A failed load says so plainly and offers Retry.
  // With sent, the turn belongs to another chat: sent.ask reads it and sent.href is its own link.
  function openTurnDetails(id, turn, sent) {
    delete panel.dataset.traceJump;
    const url = sent
      ? sent.href
      : thisChatUrl(id) + "/turns/" + encodeURIComponent(turn);
    const ref =
      sent?.href ??
      location.origin + location.pathname + location.search + "#turn-" + turn;
    const request = { inspection: url },
      open = () => panelCard === request;
    const ask = async (body) => {
      if (sent) return sent.ask(body);
      const response = await withPageToken(
        url,
        JSON.stringify(body),
        AbortSignal.timeout(20000),
      );
      const data = await response.json();
      if (!response.ok)
        throw Error(data.error || "The details could not be loaded.");
      return data;
    };
    const jump = () =>
      sent && boardTurn(new URL(ref)) ? (
        <button
          class="trace-copy quiet"
          key="go"
          type="button"
          style="margin-left:8px"
          data-go-message="1"
          onClick={() => {
            if (openBoardLink(ref)) return;
            document.getElementById("pclose").click();
            location.assign(ref);
          }}
        >
          Go to message
        </button>
      ) : null;
    const frame = (note, waiting = false) => {
      panelRender(
        <div class="pcard trace">
          <h2 key="title">Turn details</h2>
          <button key="copy" class="trace-copy" type="button" id="copy-ref">
            Copy reference
          </button>
          {waiting && jump()}
          {note}
        </div>,
      );
      wireCopyReference(ref);
      panel.classList.add("wide");
    };
    const load = async (again) => {
      if (again !== true)
        frame(
          <p key="note" class="mute" role="status">
            Loading…
          </p>,
        );
      let data;
      try {
        data = await ask({});
      } catch (error) {
        if (!open()) return;
        frame(retryNode(inspectionProblem(error)));
        pbody.querySelector("[data-retry]").onclick = load;
        return;
      }
      if (!open()) return;
      if (data.waiting) {
        if (again !== true)
          frame(
            <p key="note" class="mute" role="status">
              Waiting. This request has not started yet; it opens here when it
              does.
            </p>,
            true,
          );
        setTimeout(() => open() && load(true), 3000);
        return;
      }
      draw(data);
    };
    let generation = 0;
    const draw = (data, prior) => {
      const current = ++generation;
      const active = () => open() && current === generation;
      const selected = pbody.querySelector("[data-chapter][aria-current]")
        ?.dataset.chapter;
      const navTop = pbody.querySelector(".trace-chapters")?.scrollTop;
      const top = panel.scrollTop;
      const raw = !!pbody.querySelector("[data-trace-switch]")?.checked;
      const scroll = [...pbody.querySelectorAll(".trace-step pre")].map(
        (el) => [
          el.closest(".trace-step").id,
          el.getAttribute("aria-label"),
          el.scrollTop,
          el.scrollLeft,
        ],
      );
      // Keep already loaded pages only if their tool summaries and snapshot versions still match.
      const summary = data.steps.map((s) => JSON.stringify(s.tools));
      data.steps.forEach((step, i) => {
        const old = prior?.steps[i];
        if (!old || old.index !== step.index) return;
        if (!old.pending && summary[i] === prior.summary[i]) {
          step.tools = old.tools;
          step.pending = false;
        }
        if (
          old.capture &&
          step.rawVersion &&
          old.rawVersion === step.rawVersion &&
          !step.restricted
        ) {
          step.capture = old.capture;
          step.rawPending = false;
        }
      });
      data.summary = summary;
      // Deleting works on the open chat only.
      if (sent || id !== activeChat) data.deletable = false;
      panelRender(turnTraceNode(data, undefined, jump()));
      wireCopyReference(ref, selected);
      const toggle = pbody.querySelector("[data-trace-switch]");
      if (raw && toggle) {
        toggle.checked = true;
        toggle.onchange();
      }
      if (prior) {
        panel.scrollTop = top;
        const nav = pbody.querySelector(".trace-chapters");
        if (nav) nav.scrollTop = navTop || 0;
        for (const [id, label, y, x] of scroll)
          if (label) {
            const pre = document
              .getElementById(id)
              ?.querySelector('pre[aria-label="' + label + '"]');
            if (pre) {
              pre.scrollTop = y;
              pre.scrollLeft = x;
            }
          }
        wireTraceChapters(selected);
      }
      const del = pbody.querySelector("#delete-turn");
      if (del)
        del.onclick = async () => {
          del.disabled = true;
          if (await deleteChatTurn(turn)) closePanel();
          else del.disabled = false;
        };
      const asked = new Set();
      // Redraws only these steps and keeps what the reader is looking at in place.
      const place = (indexes) => {
        const box = panel.getBoundingClientRect();
        const mark = [
          ...pbody.querySelectorAll(".trace-step, .trace-tool"),
        ].find((el) => {
          const y = el.getBoundingClientRect().top;
          return y >= box.top - 2 && y < box.bottom;
        });
        const markId = mark?.id,
          top = mark?.getBoundingClientRect().top;
        const drawn = tradNodes(turnTraceNode(data, new Set(indexes)))[0];
        const raw = !!pbody.querySelector("[data-trace-switch]")?.checked;
        for (const i of indexes) {
          const fresh = drawn.querySelector("#trace-step-" + i),
            old = pbody.querySelector("#trace-step-" + i);
          if (!fresh || !old) continue;
          for (const part of fresh.querySelectorAll("[data-trace-raw]"))
            part.hidden = !raw;
          for (const part of fresh.querySelectorAll("[data-trace-formatted]"))
            part.hidden = raw;
          old.replaceWith(fresh);
          for (const pre of fresh.querySelectorAll("pre[data-live-id]"))
            pre.scrollTop = pre.scrollHeight;
        }
        // A step just jumped to stays at the top while the steps around it load.
        const jumped =
            panel.dataset.traceJump &&
            document.getElementById(panel.dataset.traceJump),
          now = markId && document.getElementById(markId);
        if (jumped?.getClientRects().length)
          jumped.scrollIntoView({ block: "start", behavior: "instant" });
        else if (now) panel.scrollTop += now.getBoundingClientRect().top - top;
        watch();
      };
      const want = async (el) => {
        const isRaw = el.dataset.lazyRaw != null,
          i = Number(isRaw ? el.dataset.lazyRaw : el.dataset.lazyStep);
        const from = Math.floor(i / data.pageSize) * data.pageSize,
          key = isRaw ? "raw:" + i : "page:" + from;
        if (asked.has(key)) return;
        asked.add(key);
        try {
          const part = await ask(isRaw ? { raw: i } : { from });
          if (!active()) return;
          if (isRaw) {
            data.steps[i] = {
              ...data.steps[i],
              capture: part.capture,
              rawPending: false,
            };
            return place([i]);
          }
          part.steps.forEach((step, n) => {
            if (data.steps[from + n])
              data.steps[from + n] = {
                ...data.steps[from + n],
                tools: step.tools,
                pending: false,
              };
          });
          place(part.steps.map((_, n) => from + n));
        } catch (error) {
          if (!active()) return;
          // Every step of the page that failed says so; one Retry loads them all.
          const failed = isRaw
            ? [pbody.querySelector('[data-lazy-raw="' + i + '"]')]
            : Array.from({ length: data.pageSize }, (_, n) =>
                pbody.querySelector('[data-lazy-step="' + (from + n) + '"]'),
              );
          const notes = failed.filter(Boolean).map((part) => {
            const note = tradNodes(retryNode(inspectionProblem(error)))[0],
              old = isRaw ? null : part.querySelector("[data-lazy-note]");
            note.dataset.lazyNote = "1";
            if (isRaw) part.replaceChildren(note);
            else {
              note.hidden = !!old?.hidden;
              old ? old.replaceWith(note) : part.append(note);
            }
            return note;
          });
          for (const note of notes)
            note.querySelector("[data-retry]").onclick = () => {
              for (const each of notes) each.textContent = "Loading…";
              asked.delete(key);
              want(el);
            };
        }
      };
      const seen = new IntersectionObserver(
        (rows) => {
          if (!active()) return seen.disconnect();
          for (const row of rows)
            if (
              row.isIntersecting &&
              row.target.isConnected &&
              !row.target.hidden
            )
              want(row.target);
        },
        { root: panel, rootMargin: "400px 0px" },
      );
      const watch = () => {
        for (const el of pbody.querySelectorAll(
          "[data-lazy-step], [data-lazy-raw]",
        ))
          seen.observe(el);
      };
      watch();
      if (data.busy) {
        const tick = setInterval(() => {
          if (!active()) return clearInterval(tick);
          for (const label of pbody.querySelectorAll("small[data-start]"))
            label.textContent = clock(+label.dataset.start, {
              timeout_seconds: +label.dataset.limit,
            });
        }, 1000);
        const refresh = async () => {
          if (!active()) return seen.disconnect();
          try {
            if (!document.hidden) {
              const next = await ask({ revision: data.revision });
              if (!active()) return seen.disconnect();
              pbody.querySelector("[data-refresh-error]")?.remove();
              if (next.unchanged) {
                data.liveCommandsById = next.liveCommandsById;
                for (const pre of pbody.querySelectorAll("pre[data-live-id]"))
                  showOutput(
                    pre,
                    next.liveCommandsById?.[pre.dataset.liveId] || silent,
                  );
              }
              if (!next.unchanged && !next.waiting) {
                seen.disconnect();
                return draw(next, data);
              }
            }
          } catch (error) {
            if (!active()) return seen.disconnect();
            if (!pbody.querySelector("[data-refresh-error]"))
              pbody.querySelector(".trace-main h2")?.after(
                tradNodes(
                  <p data-refresh-error="1" class="bad" role="status">
                    {inspectionProblem(error)} Retrying…
                  </p>,
                )[0],
              );
          }
          setTimeout(refresh, 1000);
        };
        setTimeout(refresh, 1000);
      }
    };
    beginPanel(request);
    panel.style.overflowAnchor = "none";
    load();
    showPanel();
  }
  parallelLog.onclick = (e) => {
    const button = e.target.closest("button[data-chat-turn]");
    if (!button) return;
    // Owner 19 Dec: a workspace chat row opens the turn in the project chat that answered it.
    const id = button.dataset.turnChat || activeChat,
      turn = button.dataset.chatTurn;
    openTurnDetails(id, turn);
  };
  // Owner 6 Dec: Context shows the chat's context file, the exact Markdown sent with every new message, for the owner
  // to edit and save; the next turn uses the saved text. The last request as it was sent stays readable below.
  async function contextChatId() {
    if (activeChat || TASK_BOARD || !selectedProject) return activeChat;
    // A project without its agent chat yet: create it (no message is sent) so its context file exists.
    const project = selectedProject,
      state = composerState(),
      choice = pendingChatChoice(state);
    const enabled = await whilePreparing(project, () =>
      projectAction(deliveryUrl + "/" + project + "/enable", {}),
    );
    // The model picked before the chat existed becomes the chat's own before it is shown.
    if (enabled?.id && choice.model) {
      await projectAction(thisChatUrl(enabled.id) + "/model", choice);
      clearPendingChoice(state, project);
    }
    await loadParallelChats();
    return (
      activeChat ||
      parallelChats.find(
        (chat) => chat.projectId === selectedProject && !chat.topic,
      )?.id
    );
  }
  // Owner 7 Dec: the context file shown rendered: its headings as headings and the quoted messages and replies ("> ") as
  // quotes. Read-only; Source is the editor.
  function contextMd(text) {
    const fence = String.fromCharCode(96).repeat(3),
      out = [];
    let run = [],
      quote = [],
      inFence = false;
    const flush = () => {
      const body = run.join("\n").trim();
      if (body) out.push(chatMd(body));
      run = [];
    };
    const flushQuote = () => {
      if (quote.length)
        out.push("<blockquote>" + chatMd(quote.join("\n")) + "</blockquote>");
      quote = [];
    };
    for (const line of String(text || "").split("\n")) {
      if (inFence || line.trimStart().startsWith(fence)) {
        flushQuote();
        run.push(line);
        if (line.trimStart().startsWith(fence)) inFence = !inFence;
        continue;
      }
      const q = /^>\s?(.*)$/.exec(line),
        h = /^(#{1,4})\s+(.*)$/.exec(line);
      if (q) {
        flush();
        quote.push(q[1]);
        continue;
      }
      flushQuote();
      if (h) {
        flush();
        const n = Math.min(6, h[1].length + 2);
        out.push("<h" + n + ">" + esc(h[2]) + "</h" + n + ">");
        continue;
      }
      run.push(line);
    }
    flush();
    flushQuote();
    return out.join("");
  }
  // Owner 7 Dec: the Context window also shows the system instructions and the tools exactly as the next request sends
  // them (the server builds them with the turn's own request builder), each tool with its parameters and token count.
  function kTokens1(n) {
    return n >= 1000 && n < 10000
      ? (n / 1000).toFixed(1).replace(/.0$/, "") + "k"
      : kTokens(n);
  }
  function schemaType(schema) {
    if (!schema || typeof schema !== "object") return "";
    if (Array.isArray(schema.enum))
      return schema.enum.map((v) => JSON.stringify(v)).join(" | ");
    const type = []
      .concat(schema.type || (schema.properties ? "object" : ""))
      .join(" | ");
    return type === "array" && schema.items
      ? "array of " + schemaType(schema.items)
      : type;
  }
  function toolParamsNode(schema, key) {
    const props = schema?.properties || {},
      required = new Set(schema?.required || []),
      names = Object.keys(props);
    if (!names.length)
      return (
        <p key={key} class="mute">
          No parameters.
        </p>
      );
    return (
      <ul key={key} class="tool-params">
        {names.map((name) => {
          const prop = props[name] || {};
          return (
            <li key={"param:" + name}>
              <code key="name">{name}</code>{" "}
              <span key="type" class="mute">
                {[schemaType(prop), required.has(name) ? "required" : ""]
                  .filter(Boolean)
                  .join(" · ")}
              </span>
              {prop.description ? (
                <div key="about">{String(prop.description)}</div>
              ) : null}
              {prop.properties ? toolParamsNode(prop, "props") : null}
            </li>
          );
        })}
      </ul>
    );
  }
  function requestPartNodes(req, facts) {
    // jsx-ai adds the Claude Code line itself for that login (never for an API key or Codex); the tab shows it as sent.
    // Owner 7 Dec: JSON swaps the readable list for the raw tool schemas, all of them at once.
    return [
      <div key="instructions" data-request-part="instructions" hidden={true}>
        {(req.added || []).map((a, i) => (
          <p key={"added:" + i} class="mute">
            {"Opening line added by jsx-ai for the " + a.reason + ": " + a.text}
          </p>
        ))}
        <pre
          key="text"
          class="request-text"
          tabindex="0"
          aria-label="Instructions"
        >
          {String(req.system ?? "")}
        </pre>
        {facts ? (
          <details key="facts">
            <summary>Live project facts sent after the context</summary>
            <pre class="request-text" tabindex="0">
              {String(facts)}
            </pre>
          </details>
        ) : null}
      </div>,
      <div key="tools" data-request-part="tools" hidden={true}>
        <label key="switch" class="sk trace-switch">
          {"JSON "}
          <input
            key="input"
            type="checkbox"
            role="switch"
            data-tools-json="1"
            aria-label="Show each tool's JSON definition"
          />
        </label>
        <div key="read" class="ctx-rows tool-defs" data-tool-view="read">
          {req.tools.map((tool, i) => (
            <details key={"tool:" + i}>
              <summary key="summary">
                <code key="name">{tool.name}</code>
                <span key="line" class="tool-line">
                  {
                    String(tool.description || "").split(
                      String.fromCharCode(10),
                    )[0]
                  }
                </span>
                <span key="n" class="n">
                  {kTokens1(tool.tokens)}
                </span>
              </summary>
              <div key="body">
                <p key="about">{String(tool.description || "")}</p>
                {toolParamsNode(tool.schema, "params")}
              </div>
            </details>
          ))}
          <p key="total" class="tool-total">
            <span key="count">
              {req.tools.length + (req.tools.length === 1 ? " tool" : " tools")}
            </span>
            <span key="n" class="n">
              {kTokens1(req.tokens.tools)}
            </span>
          </p>
        </div>
        <pre
          key="json"
          class="request-text"
          data-tool-view="json"
          tabindex="0"
          aria-label="Tool definitions as JSON"
          hidden={true}
        >
          {JSON.stringify(
            req.tools.map((tool) => ({
              name: tool.name,
              description: tool.description,
              input_schema: tool.schema,
            })),
            null,
            2,
          )}
        </pre>
      </div>,
    ];
  }
  function wireRequestTabs() {
    const tabs = pbody.querySelectorAll("[data-request-tab]");
    for (const tab of tabs)
      tab.onclick = () => {
        for (const other of tabs)
          other.setAttribute("aria-selected", String(other === tab));
        for (const part of pbody.querySelectorAll("[data-request-part]"))
          part.hidden = part.dataset.requestPart !== tab.dataset.requestTab;
      };
    const json = pbody.querySelector("[data-tools-json]");
    if (json)
      json.onchange = () => {
        for (const view of pbody.querySelectorAll("[data-tool-view]"))
          view.hidden = (view.dataset.toolView === "json") !== json.checked;
      };
  }
  contextButton.onclick = async () => {
    if (!TASK_BOARD && agentMenuTrigger.classList.contains("row-menu"))
      rowMenu.close(agentMenuTrigger);
    let id;
    try {
      id = await contextChatId();
    } catch (error) {
      contextButton.textContent = error.message;
      return;
    }
    if (!id) return;
    openChatInspection("Context", thisChatUrl(id) + "/context", (data) => {
      const last = data.lastRequest;
      const when = last
        ? new Date(last.at).toLocaleString([], {
            day: "numeric",
            month: "short",
            hour: "2-digit",
            minute: "2-digit",
          })
        : "";
      const req = data.request,
        split = req?.tokens;
      panelRender(
        <div class="pcard trace">
          <h2 key="title">Context</h2>
          <p key="meta" class="trace-meta">
            {[
              data.model,
              ...(split
                ? [
                    "context " + kTokens1(split.context),
                    "instructions " + kTokens1(split.instructions),
                    "tools " + kTokens1(split.tools),
                    kTokens1(split.total) + " tokens",
                  ]
                : [
                    data.turnRecords +
                      (data.turnRecords === 1 ? " turn" : " turns"),
                    Math.round(data.chars / 1000) + "k characters",
                  ]),
            ].join(" · ")}
          </p>
          {req ? (
            <div
              key="tabs"
              class="card-tabs"
              role="tablist"
              aria-label="Request parts"
            >
              {[
                ["context", "Context"],
                ["instructions", "Instructions"],
                ["tools", "Tools"],
              ].map(([key, label], i) => (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  data-request-tab={key}
                  aria-selected={String(i === 0)}
                >
                  {label}
                </button>
              ))}
            </div>
          ) : null}
          <div key="context" data-request-part="context">
            {data.accessRule ? (
              <section key="access" data-context-access="1">
                <strong key="title">Owner access · shared instructions</strong>
                <p key="rule">{data.accessRule}</p>
                <p key="note" class="mute">
                  Read-only. Source edits conversation memory only. See
                  Instructions for the next message’s full board instructions.
                </p>
              </section>
            ) : null}
            <label key="switch" class="sk trace-switch">
              {"Source "}
              <input
                key="input"
                type="checkbox"
                role="switch"
                data-context-switch="1"
                aria-label="Show the context file's Markdown source"
              />
            </label>
            <div
              key="rendered"
              class="trace-said msg context-rendered"
              data-context-rendered="1"
              ref={rawHtml(contextMd(data.context))}
            />
            <form key="form" data-context-form="1" hidden={true}>
              <textarea
                key="area"
                name="context"
                aria-label="Context"
                spellcheck="false"
                maxlength="400000"
                readonly={!P?.editEnabled}
                value={String(data.context ?? "")}
                style="display:block;width:100%;box-sizing:border-box;min-height:52vh;resize:vertical;background:var(--ink);color:var(--text);border:1px solid var(--rule);border-radius:8px;padding:10px 12px;font:13px/1.5 ui-monospace,Consolas,monospace"
              />
              {P?.editEnabled ? (
                <div key="bar" class="compose-bar">
                  <output key="out" class="mute" aria-live="polite" />
                  <button key="save" type="submit" disabled={true}>
                    Save
                  </button>
                </div>
              ) : null}
            </form>
            <details key="last">
              <summary key="summary">
                {last ? "Last request as sent · " + when : "Next request"}
              </summary>
              {tracePayloadNode(
                "json",
                "JSON",
                last ? last.json : JSON.stringify(data.raw, null, 2),
              )}
            </details>
          </div>
          {req ? requestPartNodes(req, data.facts) : null}
        </div>,
      );
      wireRequestTabs();
      const form = pbody.querySelector("[data-context-form]");
      const area = form.elements.context,
        save = form.querySelector("button"),
        out = form.querySelector("output");
      const rendered = pbody.querySelector("[data-context-rendered]"),
        toggle = pbody.querySelector("[data-context-switch]");
      toggle.onchange = () => {
        form.hidden = !toggle.checked;
        rendered.hidden = toggle.checked;
        if (!toggle.checked) rawHtml(contextMd(area.value))(rendered);
      };
      if (!save) return;
      let saved = area.value;
      area.oninput = () => {
        save.disabled = area.value === saved;
        out.textContent = "";
      };
      form.onsubmit = async (event) => {
        event.preventDefault();
        save.disabled = true;
        out.textContent = "Saving…";
        try {
          const result = await projectAction(thisChatUrl(id) + "/context", {
            text: area.value,
          });
          saved = area.value;
          out.textContent =
            "Saved · the next message uses it (" +
            Math.round(result.chars / 1000) +
            "k characters)";
        } catch (error) {
          save.disabled = false;
          out.textContent = error.message;
        }
      };
    });
  };
  resetProjectChat.onclick = async () => {
    const id = activeChat,
      state = composerState(id);
    if (!id || !activeChatData?.projectId || resetProjectChat.disabled) return;
    if (!TASK_BOARD && agentMenuTrigger.classList.contains("row-menu"))
      rowMenu.close(agentMenuTrigger);
    if (
      !confirm(
        "Reset this conversation? The project expectations and delivered artifacts stay.",
      )
    )
      return;
    state.resetting = true;
    paintComposer();
    try {
      await projectAction(thisChatUrl(id) + "/reset", {});
      state.text = "";
      state.status = "";
      state.error = false;
      state.retry = null;
      if (activeChat === id) {
        chatBox.value = "";
        await loadParallelChat();
      }
    } catch (error) {
      state.error = true;
      state.status = error.message;
    } finally {
      state.resetting = false;
      if (activeChat === id) paintComposer();
    }
  };

  function linkedParallelCard(link) {
    return (
      link &&
      P?.results
        .find((r) => r.id === link.result)
        ?.cards.find((c) => c.text === link.title)
    );
  }
  function drawCardChats() {
    const group = pbody.querySelector("[data-card-chats]");
    if (!group) return;
    group.replaceChildren(
      ...parallelChats
        .filter(
          (chat) =>
            chat.card?.result === panelCard.id &&
            chat.card.title === panelCard.c.text,
        )
        .map((chat) => {
          const button = Object.assign(document.createElement("button"), {
            type: "button",
            textContent: chat.title + (chat.busy ? " · Working" : ""),
          });
          button.onclick = () => {
            closePanel();
            selectWorkspaceChat(chat.id);
            chatBox.focus();
          };
          return button;
        }),
    );
  }
  function showNewChat(card) {
    cardForNewChat = card;
    newChatForm.reset();
    newChatForm.elements.title.value = card?.title.slice(0, 160) || "";
    const model = newChatForm.elements.model;
    model.replaceChildren(modelPlaceholder());
    newChatForm.querySelector("output").textContent = "";
    newChatDialog.showModal();
    const effort = newChatForm.elements.effort;
    populateEfforts(effort, null);
    model.onchange = () => modelEfforts(effort, model.value);
    void populateChatModels(model, "")
      .then(() => modelEfforts(effort, model.value))
      .catch(() => {
        if (newChatDialog.open)
          newChatForm.querySelector("output").textContent =
            "Could not load other models.";
      });
  }
  newChatButton.onclick = () => showNewChat(null);
  newChatForm.querySelector("[data-cancel]").onclick = () =>
    newChatDialog.close();
  newChatDialog.addEventListener("cancel", (e) => {
    if (newChatForm.elements.create.disabled) e.preventDefault();
  });
  newChatForm.onsubmit = async (e) => {
    e.preventDefault();
    const button = newChatForm.elements.create;
    const formOutput = newChatForm.querySelector("output");
    if (button.disabled) return;
    button.disabled = true;
    newChatForm.querySelector("[data-cancel]").disabled = true;
    formOutput.textContent = "";
    try {
      const body = {
        title: newChatForm.elements.title.value.trim(),
        model: newChatForm.elements.model.value || "default",
        effort: newChatForm.elements.effort.value,
        result: cardForNewChat?.result,
        index: cardForNewChat?.index,
      };
      const response = await withPageToken(
        chatListUrl,
        JSON.stringify(body),
        AbortSignal.timeout(45000),
      );
      const data = await response.json();
      if (!response.ok) throw Error(data.error || "Could not start the chat.");
      newChatDialog.close();
      if (cardForNewChat) closePanel();
      if (TASK_BOARD) chatPicker.add(new Option(data.title, data.id));
      else setMobilePane("agents");
      selectWorkspaceChat(data.id);
      chatBox.focus();
      void loadParallelChats();
      void loadDeliveryBoard();
    } catch (error) {
      formOutput.textContent = error.message;
    } finally {
      button.disabled = false;
      newChatForm.querySelector("[data-cancel]").disabled = false;
    }
  };
  // Owner 17 Dec: a sent message is in the chat the moment it is sent, before the board has answered; the board's own
  // copy replaces it when it arrives, and a message the board refused leaves the chat again (the draft stays in the box).
  function withSentMessage(data, id) {
    const sent = withSentMessage.sent;
    if (!sent || sent.chat !== id || !Array.isArray(data?.turns)) return data;
    if (data.turns.includes(sent.turn) || data.waiting?.includes(sent.turn))
      return data;
    const has = (list) => (list || []).some((item) => item.id === sent.turn.id);
    if (has(data.turns) || has(data.waiting) || Date.now() - sent.at > 30000) {
      withSentMessage.sent = null;
      return data;
    }
    // Owner 20 Dec: sent while the agent works, it waits below the running reply.
    if (data.busy)
      return { ...data, waiting: [...(data.waiting || []), sent.turn] };
    return { ...data, busy: true, turns: [...data.turns, sent.turn] };
  }
  /** A message as the board will store it: its text without the space around it, or the names of its files. */
  function sentWords(text, quotes, images) {
    if (text.trim()) return settleParts(text, quotes || []);
    return {
      quotes,
      text: (images || [])
        .map((image) => image.file?.name)
        .filter(Boolean)
        .join(", "),
    };
  }
  function showSentMessage(id, turn) {
    withSentMessage.sent = {
      chat: id,
      at: Date.now(),
      turn: {
        events: [],
        by: window.__arpehMe?.guest ? window.__arpehMe.name : undefined,
        at: new Date().toISOString(),
        ...turn,
      },
    };
    if (activeChat !== id || !Array.isArray(activeChatData?.turns)) return;
    const data = withSentMessage(activeChatData, id);
    activeChatData = data;
    chatSignature = JSON.stringify(data);
    followLog = true;
    drawParallelChat(data);
    drawAgentState(data);
    // On a page that scrolls as one, what was just sent stands under the page: it comes into sight.
    if (workspaceLayout.classList.contains("card-page"))
      parallelLog.scrollIntoView({ block: "start" });
  }
  function forgetSentMessage(id) {
    if (withSentMessage.sent?.chat === id) withSentMessage.sent = null;
    chatSignature = "";
  }
  async function sendParallelMessage(
    id,
    text,
    state,
    images,
    settings,
    url = thisChatUrl(id),
  ) {
    if (access) {
      const message = images?.length
        ? await chatMessageFor(state, text, images)
        : null;
      showSentMessage(id, {
        id: "sending-" + Date.now(),
        ...sentWords(text, state.sendingQuotes, images),
      });
      try {
        await access.send(text, message?.images, state.sendingQuotes);
      } finally {
        forgetSentMessage(id);
      }
      state.status = "";
      activeChatData = { ...activeChatData, busy: true };
      await loadParallelChat();
      return;
    }
    const message = await chatMessageFor(state, text, images, settings),
      to = { id, ray: state.ray };
    draftSending(to, message);
    showSentMessage(id, {
      id: message.id,
      ...(settings?.resumeTurnId
        ? { quotes: message.quotes, text: "Continue" }
        : sentWords(text, message.quotes, images)),
    });
    let response, data;
    try {
      response = await withPageToken(
        url,
        JSON.stringify(message),
        AbortSignal.timeout(images?.length ? 180000 : 15000),
      );
      data = await response.json().catch(() => ({}));
    } catch (error) {
      forgetSentMessage(id);
      void loadParallelChat();
      throw error?.name === "TimeoutError"
        ? Error("Sending took too long and stopped. Your draft is still here.")
        : error;
    }
    if (!response.ok || data.probe) forgetSentMessage(id);
    if (!response.ok) {
      void loadParallelChat();
      throw Error(
        data.error ||
          (response.status === 413
            ? "This message is too large to send."
            : "Could not send this message (" + response.status + ")."),
      );
    }
    draftArrived(to, text);
    state.retry = null;
    state.status = data.probe ? "Sent · probe recorded" : "";
    if (activeChat === id) {
      activeChatData = { ...activeChatData, busy: true };
      await loadParallelChat();
    }
    void loadParallelChats();
    if (images?.length) void loadUploads();
  }
  /** A card's topic is made by the first message about it, so looking through cards leaves nothing behind. */
  async function sendFirstCardMessage(card, project, text, state, images) {
    const chats = chatListUrl,
      topic =
        cardTopic(card) ||
        (await projectAction(deliveryUrl + "/" + project + "/topics", {
          card,
        })),
      url = chats + "/" + encodeURIComponent(topic.id),
      choice = pendingChatChoice(state),
      // From here the text belongs to the card's own chat: a page that closes before the board has it finds it there.
      next =
        chats === chatListUrl
          ? composerState(topic.id)
          : { id: topic.id, ray: state.ray };
    if (next.text === text) next.text = "";
    next.sending = true;
    try {
      draftSending(next, await chatMessageFor(state, text, images));
      keepDraft(state.id, "", state.ray);
      if (choice.model) {
        const set = await withPageToken(
          url + "/model",
          JSON.stringify(choice),
          AbortSignal.timeout(15000),
        );
        if (!set.ok) throw Error("Could not set the model. Nothing was sent.");
      }
      clearPendingChoice(state, project);
      if (selectedCard === card && !activeChat && chatBox.value === text)
        chatBox.value = "";
      if (chats === chatListUrl) await loadParallelChats();
      await sendParallelMessage(topic.id, text, state, images, undefined, url);
    } catch (error) {
      Object.assign(next, {
        text,
        images,
        retry: state.retry,
        status: error.message,
        error: true,
        sending: false,
      });
      if (activeChat !== topic.id) throw error;
      chatBox.value = text;
    } finally {
      next.sending = false;
      if (activeChat === topic.id) paintComposer();
    }
  }
  async function sendFirstProjectMessage(project, text, state, images, extra) {
    const url = deliveryUrl;
    const message = await chatMessageFor(state, text, images, {
      ...pendingChatChoice(state),
      ...extra,
    });
    draftSending(state, message);
    const sent = await whilePreparing(project, () =>
      projectAction(url + "/" + project + "/chat", message),
    );
    draftArrived(state, text);
    state.retry = null;
    clearPendingChoice(state, project);
    state.status = sent?.probe ? "Sent · probe recorded" : "";
    if (selectedProject === project && !activeChat && chatBox.value === text)
      chatBox.value = "";
    await loadParallelChats();
    void loadDeliveryBoard();
  }
  async function restoreWorkspaceChat() {
    await loadParallelChats();
    if (!TASK_BOARD) return;
    let saved = "";
    try {
      saved = sessionStorage.getItem("workspace-chat-" + RAY) || "";
    } catch {}
    if (activeChat) return;
    if (parallelChats.some((chat) => chat.id === saved))
      selectWorkspaceChat(saved);
    else selectWorkspaceChat("");
  }

  let deliveryUrl = "/api/rays/" + encodeURIComponent(RAY) + "/projects";
  const deliveryDialog = document.getElementById("delivery-dialog");
  const deliveryForm = deliveryDialog.querySelector("form");
  const repoFolderDialog = document.getElementById("repo-folder-dialog");
  const repoFolderForm = repoFolderDialog.querySelector("form");
  const repoFolderPath = repoFolderForm.elements.folderLocation;
  const repoFolderList = repoFolderDialog.querySelector("ul");
  const repoFolderMessage = repoFolderDialog.querySelector("output");
  const repoFolderUp = repoFolderDialog.querySelector("[data-folder-up]");
  const repoFolderUse = repoFolderDialog.querySelector("[data-use-folder]");
  const chooseRepoFolder = document.getElementById("choose-repo-folder");
  const chosenRepoFolder = document.getElementById("chosen-repo-folder");
  let repoFolderRequest, repoFolderView;
  const deliveryNav = document.getElementById("delivery-nav");
  const deliveryTabs = document.getElementById("delivery-tabs");
  const workspaceIntro = document.getElementById("workspace-intro");
  const workspaceBrief = document.getElementById("workspace-brief");
  let deliveryData = null,
    deliveryError = "",
    deliveryLoading = null,
    deliveryDraft,
    deliverySignature = "";
  // Owner 29 Dec: a document in the project's repository, by its path (document:docs/plan.md).
  let selectedProject = "",
    selectedCard = "",
    selectedItem = "";
  try {
    selectedProject = sessionStorage.getItem("board-project-" + RAY) || "";
  } catch {}
  // Owner 18 Dec: the workspace page opens a project with ?project=<id>.
  const askedProject =
    initial?.project || new URLSearchParams(location.search).get("project");
  if (
    askedProject &&
    new URLSearchParams(location.search).get("pane") === "chat"
  )
    queueMicrotask(() => setMobilePane("agents"));
  if (askedProject) {
    selectedProject = askedProject;
    if (!TASK_BOARD && !access) {
      const asked = new URLSearchParams(location.search);
      selectedCard = initial?.card || asked.get("card") || "";
      // An address of a project's artifact, from before 31 Dec, opens the project.
      selectedItem = /^document:.+/.exec(asked.get("item") || "")?.[0] || "";
    }
    try {
      sessionStorage.setItem("board-project-" + RAY, askedProject);
    } catch {}
  }
  // Owner 18 Dec: a workspace opens on its project grid in this same page; ?project=<id> opens one project. The chat on the right
  // stays the project chat; in the workspace view each message first goes to the project it is about.
  let workspaceView = !TASK_BOARD && !access && !askedProject,
    workspaceTarget = "",
    lastRouted = "";
  document.body.classList.toggle("workspace-view", workspaceView);
  void resolveTurnLink();
  document.body.classList.toggle(
    "in-project",
    !TASK_BOARD && !access && !workspaceView,
  );
  function loadWorkspaceAgent() {
    const at = RAY;
    return fetch("/api/rays/" + encodeURIComponent(at) + "/agent", {
      cache: "no-store",
    })
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null)
      .then((d) => {
        shelf(at).agent = d?.id || "";
        if (at !== RAY) return;
        workspaceAgentChat = d?.id || "";
        if (workspaceView) {
          syncProjectChat();
          paintWorkspaceTarget(deliveryData?.projects || []);
        }
      });
  }
  if (!TASK_BOARD && !access) void loadWorkspaceAgent();
  const taskDrafts = new Map();
  const taskErrors = new Map();
  function selectBoardProject(id) {
    if (selectedProject !== id) cancelChatDictation();
    if (selectedProject !== id && !activeChat)
      composerState().text = chatBox.value;
    if (selectedProject !== id) selectedCard = selectedItem = "";
    selectedProject = id;
    try {
      sessionStorage.setItem("board-project-" + RAY, id);
    } catch {}
    syncProjectChat();
  }
  function syncRepoFields() {
    const kind = deliveryForm.elements.repoKind.value;
    for (const field of deliveryForm.querySelectorAll("[data-repo-field]")) {
      field.hidden = field.dataset.repoField !== kind;
      const text = field.querySelector("input:not([type=hidden])");
      if (text) text.required = !field.hidden;
    }
    const selected = deliveryForm.elements.repoPath.value;
    chosenRepoFolder.textContent = selected;
    chosenRepoFolder.hidden = !selected;
    chooseRepoFolder.textContent = selected
      ? "Change folder…"
      : "Choose folder…";
  }
  deliveryForm.elements.repoKind.onchange = syncRepoFields;
  async function browseRepoFolder(path) {
    repoFolderRequest?.abort();
    const request = new AbortController();
    repoFolderRequest = request;
    repoFolderView = undefined;
    repoFolderUp.disabled = repoFolderUse.disabled = true;
    repoFolderList.replaceChildren();
    repoFolderList.setAttribute("aria-busy", "true");
    repoFolderMessage.classList.remove("bad");
    repoFolderMessage.textContent = "Loading folders…";
    if (path) repoFolderPath.value = path;
    try {
      const signal = AbortSignal.any([
        request.signal,
        AbortSignal.timeout(10000),
      ]);
      const response = await withPageToken(
        "/api/board/repository-folders",
        JSON.stringify({ path }),
        signal,
      );
      const folder = await response.json();
      if (request.signal.aborted) return;
      if (!response.ok)
        throw Error(folder.error || "Could not open this folder.");
      repoFolderView = folder;
      repoFolderPath.value = folder.path;
      repoFolderUp.disabled = !folder.parent;
      repoFolderUse.disabled = !!folder.unavailable;
      repoFolderMessage.textContent = folder.unavailable || "";
      const rows = folder.folders.map((item) => {
        const row = document.createElement("li"),
          button = document.createElement("button"),
          arrow = document.createElement("span");
        button.type = "button";
        button.dataset.repositoryFolder = item.path;
        button.setAttribute("data-no-translate", "");
        button.textContent = item.name;
        arrow.textContent = "›";
        arrow.setAttribute("aria-hidden", "true");
        button.append(arrow);
        row.append(button);
        return row;
      });
      if (!rows.length) {
        const empty = document.createElement("li"),
          label = document.createElement("p");
        label.textContent = "No subfolders";
        empty.append(label);
        rows.push(empty);
      }
      repoFolderList.replaceChildren(...rows);
      repoFolderList.scrollTop = 0;
    } catch (error) {
      if (request.signal.aborted) return;
      repoFolderMessage.classList.add("bad");
      repoFolderMessage.textContent =
        error.name === "TimeoutError"
          ? "This folder took too long to open."
          : error.message;
    } finally {
      if (!request.signal.aborted) repoFolderList.removeAttribute("aria-busy");
    }
  }
  chooseRepoFolder.onclick = () => {
    repoFolderPath.value = deliveryForm.elements.repoPath.value;
    repoFolderDialog.showModal();
    void browseRepoFolder(repoFolderPath.value || undefined);
  };
  repoFolderForm.onsubmit = (e) => {
    e.preventDefault();
    if (repoFolderPath.value) void browseRepoFolder(repoFolderPath.value);
  };
  repoFolderPath.oninput = () => {
    repoFolderUse.disabled =
      !repoFolderView ||
      !!repoFolderView.unavailable ||
      repoFolderView.path !== repoFolderPath.value;
  };
  repoFolderUp.onclick = () => {
    if (repoFolderView?.parent) void browseRepoFolder(repoFolderView.parent);
  };
  repoFolderList.onclick = (e) => {
    const row = e.target.closest("[data-repository-folder]");
    if (row) {
      if (e.detail === 0) repoFolderList.focus();
      void browseRepoFolder(row.dataset.repositoryFolder);
    }
  };
  repoFolderUse.onclick = () => {
    if (
      !repoFolderView ||
      repoFolderView.unavailable ||
      repoFolderView.path !== repoFolderPath.value
    )
      return;
    deliveryForm.elements.repoPath.value = repoFolderView.path;
    syncRepoFields();
    deliveryForm.querySelector("output").textContent = "";
    repoFolderDialog.close();
  };
  repoFolderDialog.querySelector("[data-cancel-folder]").onclick = () =>
    repoFolderDialog.close();
  repoFolderDialog.onclose = () => repoFolderRequest?.abort();
  function showDeliveryForm() {
    deliveryForm.reset();
    deliveryForm.elements.repoPath.value = "";
    syncRepoFields();
    // A teammate always gets a new repository: only the owner points a project at a folder of the host.
    deliveryForm.elements.repoKind.closest("label").hidden =
      !!window.__arpehMe?.guest;
    deliveryDraft = crypto.randomUUID();
    deliveryForm.querySelector("output").textContent = "";
    deliveryDialog.showModal();
  }
  deliveryForm.querySelector("[data-cancel]").onclick = () =>
    deliveryDialog.close();
  // Owner 18 Dec: New project on the workspace page opens this form.
  if (new URLSearchParams(location.search).get("new") === "1") {
    const here = new URL(location.href);
    here.searchParams.delete("new");
    history.replaceState(null, "", here);
    setTimeout(showDeliveryForm, 0);
  }
  deliveryDialog.addEventListener("cancel", (e) => {
    if (deliveryForm.querySelector("[type=submit]").disabled)
      e.preventDefault();
  });
  async function projectAction(url, data) {
    const response = await withPageToken(
      url,
      JSON.stringify(data),
      AbortSignal.timeout(45000),
    );
    const result = await response.json();
    if (!response.ok)
      throw Error(result.error || "Could not save the project.");
    return result;
  }
  deliveryForm.onsubmit = async (e) => {
    e.preventDefault();
    const form = new FormData(deliveryForm);
    const output = deliveryForm.querySelector("output");
    output.textContent = "";
    const kind = form.get("repoKind") || "new";
    if (kind === "folder" && !form.get("repoPath")) {
      chooseRepoFolder.click();
      return;
    }
    const controls = [...deliveryForm.elements];
    controls.forEach((control) => (control.disabled = true));
    try {
      const repository =
        kind === "folder"
          ? { kind, path: form.get("repoPath") }
          : kind === "github"
            ? { kind, url: form.get("repoUrl") }
            : { kind: "new" };
      const fields = {
        title: form.get("title"),
        expectations: form.get("expectations"),
        purpose: form.get("purpose"),
        repository,
      };
      const project = await projectAction(deliveryUrl, {
        id: deliveryDraft,
        ...fields,
      });
      await loadDeliveryBoard();
      if (!deliveryData?.projects.some((item) => item.id === project.id))
        await loadDeliveryBoard();
      selectBoardProject(project.id);
      deliveryDialog.close();
      renderDeliveryBoard();
      void loadParallelChats();
      rpm.querySelector(".task-add textarea")?.focus();
    } catch (error) {
      output.textContent = error.message;
    } finally {
      controls.forEach((control) => (control.disabled = false));
    }
  };
  function artifactNode(project, artifact) {
    const title = String(artifact.title ?? "");
    if (
      artifact.kind === "note" ||
      (artifact.kind === "file" &&
        /[.](png|jpe?g|gif|webp|md|txt|csv)$/i.test(artifact.filename))
    ) {
      return (
        <li>
          <button type="button" data-open-artifact={artifact.id}>
            {title}
          </button>
        </li>
      );
    }
    const href =
      artifact.kind === "link"
        ? artifact.url
        : deliveryUrl + "/" + project.id + "/artifacts/" + artifact.id;
    return (
      <li>
        <a
          {...(artifact.kind === "link"
            ? { href, target: "_blank", rel: "noopener noreferrer" }
            : { href, download: "" })}
        >
          {title}
        </a>
      </li>
    );
  }
  function previewOptions(project) {
    const url = deliveryUrl + "/" + project.id;
    const repository = (project.previews || []).map((file) => ({
      key: "repo:" + file.name,
      title: file.name,
      name: file.name,
      source: file.source,
      size: file.size,
      mtime: file.mtime,
      href:
        url +
        "/preview/" +
        file.name.split("/").map(encodeURIComponent).join("/") +
        "?v=" +
        file.version,
    }));
    const sources = new Set();
    const artifacts = [...project.artifacts]
      .reverse()
      .filter(
        (item) =>
          item.kind === "file" &&
          /\.(html|md|txt|png|jpe?g|gif|webp)$/i.test(item.filename),
      )
      .map((item) => {
        const current = repository.find((file) => file.name === item.source);
        const href = current?.href || url + "/artifacts/" + item.id;
        const repeat = sources.has(item.source);
        sources.add(item.source);
        return {
          key: "file:" + item.id,
          title: item.title,
          name: item.source,
          href,
          repeat,
          source: current?.source,
          repository: !!current,
          size: current?.size,
          mtime: current?.mtime ?? (Date.parse(item.createdAt) || undefined),
        };
      });
    // A project's outcome is the thing itself: its named live address (a local one follows the host the board is opened
    // on), else the service the board runs for it.
    const named = project.previewUrl && new URL(project.previewUrl);
    if (named && ["127.0.0.1", "localhost"].includes(named.hostname))
      named.hostname = location.hostname;
    const live = named
      ? [
          {
            key: "live",
            title: named.host,
            name: "index.html",
            href: named.href,
            named: true,
          },
        ]
      : project.previewPort
        ? [
            {
              key: "live",
              title: "Live site",
              name: "index.html",
              href:
                "http://" + location.hostname + ":" + project.previewPort + "/",
              microphone: project.previewMicrophone,
            },
          ]
        : [];
    const outcome = repository
      .filter((file) => file.key === OUTCOME_KEY)
      .map((file) => ({ ...file, title: "Result" }));
    return [
      ...outcome,
      ...live,
      ...artifacts,
      ...repository.filter(
        (file) => file.key !== OUTCOME_KEY && !sources.has(file.name),
      ),
    ];
  }
  const OUTCOME_KEY = "repo:.apetown/index.html";
  function projectPreview(project) {
    if (access)
      return {
        key: OUTCOME_KEY,
        name: "index.html",
        title: project.title,
        href: access.result,
      };
    const options = previewOptions(project);
    return options.find((preview) => preview.key === OUTCOME_KEY) || options[0];
  }
  /** Public addresses whose Publish was pressed on this page. Kept outside the button, because the page is redrawn while the
   * request is sent and the button would offer Publish again. */
  const publishAsked = new Map();
  /** Owner 22 Dec: a published project shows its public address, the version live there and a plain notice with Publish
   * when that version is older than main. Owner 23 Dec: no switch, finished changes always publish by themselves. */
  function publishedNode(project) {
    const sites = project.published || [];
    if (!sites.length) return null;
    const site = (item) => (
      <span class="public-site">
        <a href={String(item.url)} target="_blank" rel="noopener noreferrer">
          {String(item.host)}
        </a>
        {" · " +
          (item.commit
            ? "live " + String(item.commit).slice(0, 7)
            : "live version not recorded")}
        {item.state === "behind" ? (
          <span class="public-behind">
            {" · site is behind: " +
              (item.behindBy || "newer") +
              (item.behindBy === 1 ? " newer commit" : " newer commits") +
              " not published"}
          </span>
        ) : item.state === "differs" ? (
          <span class="public-behind">
            {" · site runs a version that is not on main"}
          </span>
        ) : null}
        {(item.state === "behind" || item.state === "differs") &&
        !item.release &&
        mayManage() ? (
          <button
            type="button"
            class="public-publish"
            data-publish-project={project.id}
            data-publish-url={String(item.url)}
            disabled={publishAsked.has(String(item.url))}
          >
            {publishAsked.get(String(item.url)) || "Publish"}
          </button>
        ) : null}
      </span>
    );
    return (
      <div key="brief:public" class="brief-field public-field">
        <span class="brief-field-label">Public</span>
        <span class="public-sites">
          {...sites.map(site)}
          <span class="public-auto">Publishes automatically</span>
          {...sites
            .filter((item) => item.release?.failed)
            .map((item) => (
              <span
                class="public-behind"
                data-release-failed={String(item.host)}
              >
                <span>Last release failed</span>
                {item.release.reason ? " · " + item.release.reason : ""}
              </span>
            ))}
        </span>
      </div>
    );
  }
  document.addEventListener("click", async (event) => {
    const button = event.target.closest?.("[data-publish-project]");
    if (!button || button.disabled) return;
    const url = button.dataset.publishUrl;
    publishAsked.set(url, "Sending…");
    renderDeliveryBoard();
    try {
      await projectAction(
        deliveryUrl + "/" + button.dataset.publishProject + "/chat",
        {
          id: crypto.randomUUID(),
          queue: true,
          text:
            "Publish the latest committed version to " +
            url +
            " with the cloudflare-host skill's publish command, confirm the address serves it, and reply with the link.",
        },
      );
      publishAsked.set(url, "Sent to the agent");
      renderDeliveryBoard();
      void loadParallelChats();
    } catch (error) {
      publishAsked.delete(url);
      renderDeliveryBoard();
      alert(error.message);
    }
  });
  function previewNode(preview, project) {
    if (!preview)
      return <section class="delivery-preview" data-preview-key="" />;
    const label = String(preview.title ?? ""),
      href = String(preview.href || "");
    const website = /[.]html$/i.test(preview.name),
      image = /[.](png|jpe?g|gif|webp)$/i.test(preview.name);
    const microphone =
      preview.key === "live" &&
      preview.microphone &&
      new URL(preview.href).origin !== location.origin;
    const summary = preview.key === OUTCOME_KEY;
    // An address the owner named runs as itself (its own origin, its own data requests). The summary page runs no scripts
    // (its own policy), so it is framed as the board's origin: a site that allows only the board as its parent still
    // loads in it, and its file links open in a new tab.
    const sandbox = previewSandbox(preview, microphone);
    return (
      <section
        class="delivery-preview"
        data-preview-key={
          String(preview.href || preview.key) +
          (microphone ? " microphone" : "")
        }
        data-summary={summary ? "1" : undefined}
      >
        <div class="delivery-artifact-caption">
          <span>
            {preview.key === "live"
              ? label
              : summary
                ? "Result"
                : String(preview.name)}
          </span>
          {/* The compact Result shows only Refresh and Expand; editing and the new-tab link are in the expanded view. */}
          {summary && website ? (
            <button
              type="button"
              class="open-tab"
              data-refresh-preview="1"
              aria-label="Refresh the result page"
              title="Refresh"
            >
              ↻
            </button>
          ) : null}
          {summary ? (
            <button
              type="button"
              class="open-tab"
              data-open-summary={project?.id || ""}
              aria-label="Expand the result page"
              title="Expand"
            >
              ⤢
            </button>
          ) : null}
          {!summary && (website || image) ? (
            <a
              class="open-tab"
              href={href}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Open in a new tab"
              title="Open in a new tab"
            >
              ↗
            </a>
          ) : null}
        </div>
        {website ? (
          <div class="delivery-site">
            <iframe
              title={label}
              sandbox={sandbox}
              allow={microphone ? "microphone" : undefined}
              src={href}
            />
          </div>
        ) : image ? (
          <img alt={label} src={href} />
        ) : (
          <div
            class="preview-document board-document"
            data-document-preview="1"
            data-document-src={href}
            data-document-ref={
              project && preview.key.startsWith("repo:")
                ? "repo:" + project.id + "/" + preview.name
                : undefined
            }
            tabindex="0"
            aria-label={label}
          >
            Loading preview…
          </div>
        )}
      </section>
    );
  }
  function previewSandbox(preview, microphone = false) {
    if (access)
      return new URL(preview.href, location.href).origin === location.origin
        ? ""
        : "allow-scripts allow-forms allow-same-origin";
    return (
      "allow-scripts allow-forms" +
      (microphone
        ? " allow-same-origin"
        : preview.named
          ? " allow-same-origin allow-popups"
          : preview.key === OUTCOME_KEY
            ? " allow-same-origin allow-popups allow-popups-to-escape-sandbox"
            : "")
    );
  }
  /** Refresh on the Result panel: reloads only its frame (the board page stays), disabled until the frame has loaded. */
  function refreshPreviewFrame(button) {
    const frame = button.closest(".delivery-preview")?.querySelector("iframe");
    if (!frame || button.disabled) return;
    button.disabled = true;
    const done = () => {
      clearTimeout(limit);
      button.disabled = false;
    };
    const limit = setTimeout(done, 15000);
    frame.addEventListener("load", done, { once: true });
    frame.src = frame.src;
  }
  async function renderProjectMarkdown(element, text, from) {
    try {
      const md = await documentMarkdown();
      // Raw HTML stays off; a line that is only an HTML tag (a README's centred logo) is dropped instead of shown as text.
      markdownInto(
        element,
        md.render(text.replace(/^[ \t]*<\/?[a-z][^>]*>[ \t]*$/gim, "")),
      );
      // Embeds show their source's live text; from names the document they are relative to.
      // A repository document's own figures (chapters/img/...) come from its repository's preview.
      const repo = /^repo:([^/]+)\/(.*)$/.exec(from || "");
      if (repo)
        for (const img of element.querySelectorAll("img[src]")) {
          const src = img.getAttribute("src");
          if (/^([a-z][\w+.-]*:|\/|#)/i.test(src)) continue;
          const parts = repo[2].split("/").slice(0, -1);
          for (const part of src.split("?")[0].split("/")) {
            if (part === "..") parts.pop();
            else if (part && part !== ".") parts.push(part);
          }
          img.src =
            deliveryUrl +
            "/" +
            encodeURIComponent(repo[1]) +
            "/preview/" +
            parts.map(encodeURIComponent).join("/");
        }
      if (from) await finishDocumentMarkdown(element, from, RAY, md);
      else {
        wireDocumentLinks(element);
        for (const embed of element.querySelectorAll("[data-doc-embed]"))
          embed.textContent = "![[" + embed.dataset.docEmbed + "]]";
      }
    } catch {
      element.textContent = text;
    }
  }
  async function loadPreviewDocument(
    preview = rpm.querySelector("[data-document-preview]"),
  ) {
    if (!preview || !preview.dataset.documentSrc || preview.dataset.loaded)
      return;
    preview.dataset.loaded = "1";
    try {
      const response = await fetch(preview.dataset.documentSrc);
      if (!response.ok) throw Error("The document preview is unavailable.");
      // A repository document names itself (repo:<project>/<path>): its embeds show live and its links open.
      await renderProjectMarkdown(
        preview,
        await response.text(),
        preview.dataset.documentRef || undefined,
      );
    } catch (error) {
      preview.textContent = error.message;
    }
  }
  function taskNode(task) {
    const topic = cardTopic(task.id);
    const writing = task.checking || writingChecks.has(task.id);
    // Owner 8 Dec ("bun test v1.4.3 … after each passing card"): the card shows checkLine's one telling line of its last run
    // (a test count when it passed, the first error when it failed), never the first line of the output.
    const info = writing
      ? task.script
        ? "Running check…"
        : "Writing check…"
      : taskResult(task);
    // Owner 8 Dec: no per-card Write check button, and no words that repeat the lane (an Inbox card has no check). A failing
    // card's line is one muted red line cut with "…"; the whole output is in the card's window.
    const bad = !writing && (access ? task.lane : taskLane(task)) === "failing";
    return (
      <div
        role="button"
        tabindex="0"
        class="board-task-card"
        data-task-id={task.id}
        data-task-project={task.project}
      >
        {cardMenuNode(
          { "data-task-ref": task.id, "data-task-project": task.project },
          task.text,
        )}
        {task.name ? (
          <strong class="task-card-name">{String(task.name)}</strong>
        ) : null}
        <span class="task-card-title">{String(task.text)}</span>
        {info ? (
          <small
            class={bad ? "bad" : undefined}
            data-writing={writing ? "1" : undefined}
          >
            {String(info)}
          </small>
        ) : null}
        {topic ? (
          <button
            type="button"
            class="task-topic"
            data-card-action="discuss"
            data-task-ref={task.id}
            data-task-project={task.project}
          >
            {cardTopicLabel(topic)}
          </button>
        ) : null}
      </div>
    );
  }
  const writingChecks = new Set();
  // Owner 17 Dec: hovering a card shows its whole check and its latest output, so the card's window need not be opened.
  let cardHover = null,
    cardHoverCard = null,
    cardHoverTimer = 0,
    cardHoverClose = 0;
  function hideCardHover() {
    clearTimeout(cardHoverTimer);
    clearTimeout(cardHoverClose);
    cardHover?.remove();
    cardHover = null;
  }
  function showCardHover(card) {
    hideCardHover();
    if (!card.isConnected) return;
    const task = deliveryData?.projects
      .find((project) => project.id === card.dataset.taskProject)
      ?.tasks.find((item) => item.id === card.dataset.taskId);
    const run = task && taskRuns(task).at(-1);
    if (!task || (!task.script && !run)) return;
    const box = document.createElement("div");
    box.className = "card-hover tip-scroll";
    box.setAttribute("role", "tooltip");
    box.dataset.cardPreview = "1";
    box.tabIndex = 0;
    box.style.zIndex = "10000";
    if (task.script) {
      const pre = document.createElement("pre");
      pre.className = "check-log";
      pre.dataset.hoverScript = "1";
      pre.textContent = String(task.script);
      highlightBash(pre);
      box.append(pre);
    }
    if (run) {
      const meta = document.createElement("div"),
        out = document.createElement("pre"),
        NL = String.fromCharCode(10);
      meta.className =
        "card-hover-meta" +
        (run.exit === 0 ? " pass" : run.exit === 1 ? " fail" : "");
      meta.textContent = [
        runWord(run.exit),
        checkDuration(run.ms),
        runAge(run.at),
      ]
        .filter(Boolean)
        .join(" · ");
      const lines = String(plainCheckOutput(run.output) || "No output")
        .trimEnd()
        .split(NL);
      out.className = "check-log";
      out.dataset.hoverOutput = "1";
      out.textContent =
        (lines.length > 30 ? "…" + NL : "") + lines.slice(-30).join(NL);
      box.append(meta, out);
    }
    document.body.append(box);
    cardHover = box;
    const r = card.getBoundingClientRect(),
      below = innerHeight - r.bottom - 12,
      above = r.top - 12,
      under = below >= box.offsetHeight || below >= above;
    box.style.maxHeight = Math.max(120, under ? below : above) + "px";
    box.style.top =
      (under ? r.bottom + 4 : Math.max(8, r.top - 4 - box.offsetHeight)) + "px";
    box.style.left =
      Math.max(8, Math.min(r.left, innerWidth - box.offsetWidth - 8)) + "px";
  }
  // Owner 22 Dec: the card preview behaves like the badge tooltip: it stays while the cursor is on the card or on it and scrolls.
  // Text that moves under a resting cursor also reports the cursor as over it. Only a cursor that moved opens a preview.
  let pointerAt = "",
    pointerRests = false;
  const notePointer = (e) => {
    const at = e.clientX + "," + e.clientY;
    pointerRests = at === pointerAt;
    pointerAt = at;
  };
  document.addEventListener("mouseover", notePointer, true);
  document.addEventListener("mousemove", notePointer, true);
  const overCard = (e) => {
    if (cardHover?.contains(e.target)) {
      clearTimeout(cardHoverClose);
      return;
    }
    const card =
      e.target.closest?.(".card-menu") || (pointerRests && !cardHover)
        ? null
        : e.target.closest?.(".board-task-card") || null;
    if (card === cardHoverCard) {
      clearTimeout(cardHoverClose);
      return;
    }
    cardHoverCard = card;
    clearTimeout(cardHoverTimer);
    if (cardHover) {
      clearTimeout(cardHoverClose);
      cardHoverClose = setTimeout(() => {
        cardHover?.remove();
        cardHover = null;
      }, 250);
    }
    if (card) cardHoverTimer = setTimeout(() => showCardHover(card), 300);
  };
  document.addEventListener("mouseover", overCard);
  document.addEventListener("mousemove", (e) => {
    if (!pointerRests && e.target.closest?.(".board-task-card")) overCard(e);
  });
  document.addEventListener(
    "wheel",
    (e) => {
      if (!cardHover) return;
      if (!cardHover.contains(e.target)) {
        hideCardHover();
        return;
      }
      e.preventDefault();
      cardHover.scrollTop += e.deltaY;
    },
    { capture: true, passive: false },
  );
  document.addEventListener(
    "mousedown",
    (e) => {
      if (cardHover && !cardHover.contains(e.target)) hideCardHover();
    },
    { capture: true, passive: true },
  );
  document.addEventListener(
    "keydown",
    (e) => {
      if (!cardHover) return;
      if (
        cardHover.contains(document.activeElement) &&
        ["ArrowDown", "ArrowUp", "PageDown", "PageUp"].includes(e.key)
      ) {
        e.preventDefault();
        cardHover.scrollTop += {
          ArrowDown: 40,
          ArrowUp: -40,
          PageDown: cardHover.clientHeight - 20,
          PageUp: 20 - cardHover.clientHeight,
        }[e.key];
        return;
      }
      hideCardHover();
    },
    { capture: true },
  );
  // Owner 21 Dec: hovering a "Sent to" link under a reply shows the request that was sent, like a card's preview.
  let sentHover = null,
    sentHoverLink = null,
    sentHoverTimer = 0,
    sentHoverClose = 0;
  // Owner 22 Dec: a badge tooltip under a reply stays while the cursor is on the badge or on it, scrolls with the wheel or
  // arrow keys without moving the chat, can be selected, and survives a live chat update.
  function hideSentHover() {
    clearTimeout(sentHoverTimer);
    clearTimeout(sentHoverClose);
    sentHoverTimer = 0;
    sentHover?.remove();
    sentHover = null;
    sentHoverLink = null;
  }
  function sentHoverInside(node) {
    return (
      !!node &&
      !!sentHover &&
      (sentHover.contains(node) ||
        sentHoverLink?.contains(node) ||
        node.closest?.("a[data-produced-text]")?.dataset.producedText ===
          sentHover.dataset.text)
    );
  }
  function markSentMore() {
    if (sentHover)
      sentHover.classList.toggle(
        "tip-more",
        sentHover.scrollTop + sentHover.clientHeight <
          sentHover.scrollHeight - 1,
      );
  }
  function showSentHover(link) {
    hideSentHover();
    sentHoverLink = link;
    const box = document.createElement("div"),
      pre = document.createElement("pre");
    box.className = "card-hover tip-scroll";
    box.setAttribute("role", "tooltip");
    box.dataset.sentPreview = "1";
    box.dataset.text = link.dataset.producedText;
    box.tabIndex = 0;
    box.style.zIndex = "10000";
    pre.className = "check-log";
    pre.style.whiteSpace = "pre-wrap";
    pre.textContent = link.dataset.producedText;
    box.append(pre);
    document.body.append(box);
    sentHover = box;
    const r = link.getBoundingClientRect(),
      below = innerHeight - r.bottom - 12,
      above = r.top - 12,
      under = above < box.offsetHeight && below >= above;
    box.style.maxHeight = Math.max(120, under ? below : above) + "px";
    box.style.top =
      (under ? r.bottom + 4 : Math.max(8, r.top - 4 - box.offsetHeight)) + "px";
    box.style.left =
      Math.max(8, Math.min(r.left, innerWidth - box.offsetWidth - 8)) + "px";
    box.addEventListener("scroll", markSentMore, { passive: true });
    markSentMore();
  }
  const overSent = (e) => {
    const link = e.target.closest?.("a[data-produced-text]") || null;
    if (sentHover && sentHoverInside(e.target)) {
      clearTimeout(sentHoverClose);
      if (link) sentHoverLink = link;
      return;
    }
    if (!link || !link.dataset.producedText) {
      clearTimeout(sentHoverTimer);
      if (sentHover) {
        clearTimeout(sentHoverClose);
        sentHoverClose = setTimeout(hideSentHover, 250);
      }
      return;
    }
    if (link === sentHoverLink) return;
    // The same link drawn again by a live update is still the one the cursor went to.
    const again =
      sentHoverLink?.dataset.producedText === link.dataset.producedText;
    const open = !!sentHover;
    hideSentHover();
    if (pointerRests && !open && !again) return;
    sentHoverLink = link;
    sentHoverTimer = setTimeout(() => {
      if (link.isConnected) showSentHover(link);
    }, 300);
  };
  document.addEventListener("mouseover", overSent);
  document.addEventListener("mousemove", (e) => {
    if (!pointerRests && e.target.closest?.("a[data-produced-text]"))
      overSent(e);
  });
  document.addEventListener("mouseout", (e) => {
    if (!sentHover && !sentHoverLink) return;
    if (!(
      e.target.closest?.("a[data-produced-text]") ||
      sentHover?.contains(e.target)
    ))
      return;
    if (sentHoverInside(e.relatedTarget)) return;
    clearTimeout(sentHoverTimer);
    clearTimeout(sentHoverClose);
    sentHoverClose = setTimeout(hideSentHover, 250);
  });
  // The wheel scrolls the tooltip itself, also at its ends, so the chat behind never moves.
  document.addEventListener(
    "wheel",
    (e) => {
      if (!sentHover || !sentHoverInside(e.target)) return;
      e.preventDefault();
      sentHover.scrollTop += e.deltaY;
      markSentMore();
    },
    { capture: true, passive: false },
  );
  document.addEventListener("focusin", (e) => {
    const link = e.target.closest?.("a[data-produced-text]");
    if (link?.dataset.producedText && link !== sentHoverLink)
      showSentHover(link);
  });
  document.addEventListener("focusout", (e) => {
    if (sentHover && !sentHoverInside(e.relatedTarget)) {
      clearTimeout(sentHoverClose);
      sentHoverClose = setTimeout(hideSentHover, 250);
    }
  });
  document.addEventListener(
    "keydown",
    (e) => {
      if (!sentHover) return;
      if (e.key === "Escape") {
        hideSentHover();
        return;
      }
      const step = {
        ArrowDown: 40,
        ArrowUp: -40,
        PageDown: sentHover.clientHeight - 20,
        PageUp: 20 - sentHover.clientHeight,
      }[e.key];
      if (
        step &&
        (sentHoverInside(document.activeElement) || sentHoverInside(e.target))
      ) {
        e.preventDefault();
        sentHover.scrollTop += step;
        markSentMore();
      }
    },
    true,
  );
  document.addEventListener(
    "mousedown",
    (e) => {
      if (sentHover && !sentHoverInside(e.target)) hideSentHover();
    },
    { capture: true, passive: true },
  );
  // Owner 17 Dec ("why i cannot copy reference to this card"): the same words a message's Copy reference gives, with the card's ID.
  function cardReference(id, text) {
    return (
      "requirement " +
      String(id || "") +
      " in " +
      RAY +
      ' "' +
      String(text || "")
        .split(String.fromCharCode(10))
        .join(" ")
        .slice(0, 80) +
      '"'
    );
  }
  async function copyCardReference(button, ref) {
    try {
      await navigator.clipboard.writeText(ref);
      button.textContent = "Copied";
    } catch {
      button.textContent = "Copy failed";
    }
  }
  function cardMenuNode(attrs, title) {
    if (!mayManage()) return null;
    return (
      <details class="row-menu card-menu">
        <summary aria-label={"Actions for " + title.slice(0, 80)}>⋯</summary>
        <div>
          {canTalk() ? (
            <button type="button" data-card-action="discuss" {...attrs}>
              {cardTopicLabel(cardTopic(attrs["data-task-ref"]))}
            </button>
          ) : null}
          <button
            type="button"
            data-card-action="copy"
            data-card-ref={cardReference(attrs["data-task-ref"], title)}
          >
            Copy reference
          </button>
          <button type="button" data-card-action="archive" {...attrs}>
            Archive
          </button>
          <button type="button" data-card-action="delete" {...attrs}>
            Delete
          </button>
        </div>
      </details>
    );
  }
  /** Owner 31 Dec: branches have a delete button. It asks first, because the check and its runs cannot be brought back. */
  function confirmBranchDelete(task) {
    return confirm(
      "Delete the branch “" +
        String(task.name || task.text).slice(0, 80) +
        "”? Its requirement, check and run history are deleted for everyone and cannot be restored. Changes it has not merged stay out of the project.",
    );
  }
  function confirmBranchChange(task, action) {
    if (action === "delete") return confirmBranchDelete(task);
    if (action === "restore") return true;
    return (
      action === "archive" &&
      confirm(
        "Archive the branch “" +
          String(task.name || task.text).slice(0, 80) +
          "”? It will leave the sidebar, checks will stop and agents won’t see it. You can restore it with its chat from Archived branches in the project.",
      )
    );
  }
  async function changeBranch(projectId, id, action) {
    const next = await projectAction(
      deliveryUrl + "/" + projectId + "/tasks/" + id,
      action === "delete"
        ? { delete: true }
        : { archive: action === "archive" },
    );
    const update = () => {
      const project = deliveryData?.projects.find(
        (item) => item.id === projectId,
      );
      if (!project) return;
      project.tasks =
        action === "delete"
          ? project.tasks.filter((item) => item.id !== id)
          : project.tasks.map((item) => (item.id === id ? next : item));
    };
    update();
    if (action !== "restore" && selectedCard === id && !workspaceView)
      openPlace({ ray: RAY, project: projectId }, { push: false });
    renderDeliveryBoard();
    // A list already being read may still name the branch, so it is read again.
    const reading = deliveryLoading;
    if (reading) {
      await reading;
      update();
      renderDeliveryBoard();
    }
    void loadDeliveryBoard();
    if (tree) void loadTree().catch(() => {});
  }
  async function cardAction(button) {
    if (button.dataset.cardAction === "copy") {
      await copyCardReference(button, button.dataset.cardRef);
      return;
    }
    const { taskRef, taskProject } = button.dataset;
    if (button.dataset.cardAction === "discuss") {
      await discussCard(button, taskRef, taskProject);
      return;
    }
    const action = button.dataset.cardAction,
      card = button.closest(".board-task-card, .archived-branch"),
      task = deliveryData?.projects
        .find((item) => item.id === taskProject)
        ?.tasks.find((item) => item.id === taskRef);
    if (!task || !confirmBranchChange(task, action)) return;
    // The card leaves its lane at once; it comes back with the error if the delete fails.
    if (card) card.hidden = true;
    try {
      await changeBranch(taskProject, taskRef, action);
      card?.remove();
    } catch (error) {
      if (!card) return;
      card.hidden = false;
      let note = card.querySelector("small");
      if (!note) {
        note = document.createElement("small");
        card.append(note);
      }
      note.textContent = error.message;
      note.classList.add("bad");
    }
  }
  // Keep one composer on the project itself, even with the branch list folded.
  function newBranchBox(project) {
    return (
      <div class="new-branch">
        {mayManage() ? (
          <form class="task-add" data-add-task={project.id}>
            <textarea
              rows="1"
              name="text"
              enterkeyhint="enter"
              maxlength="4000"
              required={true}
              aria-label="New branch"
              placeholder="Describe the goal or paste a repo URL"
              value={taskDrafts.get(project.id)?.text || ""}
            />
            <button type="submit" class="task-add-send">
              New branch
            </button>
          </form>
        ) : null}
        <p class="delivery-error task-add-error" role="alert">
          {String(taskErrors.get(project.id) || "")}
        </p>
      </div>
    );
  }
  function projectTasksNodes(project) {
    const tasks = project.tasks || [];
    // Lanes come from taskLane (card-lane.ts), the server's own rule: Passing only when the card's check ran and passed.
    const live = tasks.filter((task) => !task.archived),
      archived = tasks.filter((task) => task.archived);
    const laneOf = (lane) =>
      live.filter((task) => (access ? task.lane : taskLane(task)) === lane);
    const failing = laneOf("failing"),
      unbuilt = laneOf("unbuilt"),
      unknown = laneOf("unknown"),
      passing = laneOf("passing");
    const heading = (title, count, extra = null) => (
      <div class="task-heading">
        <h3>{title}</h3>
        {extra}
        <span class="task-count">{String(count || "")}</span>
      </div>
    );
    // Owner 7 Dec: Inbox, Failing and Passing are three columns side by side; an empty lane keeps its heading there (no
    // "None" text) and is left out on a narrow screen, where the lanes stack.
    // Owner 26 Dec: 173 passing cards made the page 57,000 characters long. A long list of passing requirements is one
    // line until it is opened; the tree lists them too.
    const long = passing.length > 12,
      folded = long && !openLanes.has(project.id);
    const lane = (state, list, fold = false) => (
      <section
        class={
          "task-lane " +
          state +
          (list.length ? "" : " empty") +
          (fold ? " folded" : "")
        }
      >
        {heading(
          laneTitle(state),
          list.length,
          long && list === passing ? (
            <button
              type="button"
              class="quiet"
              data-passing-toggle={project.id}
              aria-expanded={String(!fold)}
            >
              {fold ? "Show" : "Hide"}
            </button>
          ) : null,
        )}
        <div class="task-items">{fold ? null : list.map(taskNode)}</div>
      </section>
    );
    return [
      <section class="task-inbox" aria-label="Branches">
        {heading("Branches", live.length)}
        <div class="task-items"></div>
      </section>,
      <div class="task-lanes">
        {lane("failing", failing)}
        {unbuilt.length ? lane("unbuilt", unbuilt) : null}
        {unknown.length ? lane("unknown", unknown) : null}
        {lane("passing", passing, folded)}
        {mayManage() && archived.length ? (
          <details class="archived-branches">
            <summary>Archived branches ({archived.length})</summary>
            {archived.map((task) => (
              <div class="archived-branch" key={task.id}>
                <span title={task.text}>{task.name || task.text}</span>
                <button
                  type="button"
                  data-card-action="restore"
                  data-task-project={project.id}
                  data-task-ref={task.id}
                >
                  Restore
                </button>
              </div>
            ))}
          </details>
        ) : null}
      </div>,
    ];
  }
  /** A check is a bash command (owner 7 Dec): shown and edited with bash highlighting (bash-highlight.ts). */

  function bashNodes(text) {
    return bashTokens(text).map(([kind, part]) => {
      if (!kind) return document.createTextNode(part);
      const span = document.createElement("span");
      span.className = "hljs-" + kind;
      span.textContent = part;
      return span;
    });
  }
  function highlightBash(pre) {
    if (!pre) return;
    pre.replaceChildren(...bashNodes(pre.textContent));
    pre.classList.add("hl");
  }
  /** The Edit check box: a textarea over a highlighted copy of its text, kept in step as the owner types and scrolls. */
  function bashEditor(textarea) {
    const wrap = document.createElement("div"),
      shadow = document.createElement("pre");
    wrap.className = "check-editor-wrap";
    shadow.className = "check-editor-hl";
    shadow.setAttribute("aria-hidden", "true");
    textarea.replaceWith(wrap);
    wrap.append(shadow, textarea);
    const paint = () => {
      shadow.replaceChildren(
        ...bashNodes(textarea.value),
        document.createTextNode(String.fromCharCode(10)),
      );
    };
    const follow = () => {
      shadow.scrollTop = textarea.scrollTop;
      shadow.scrollLeft = textarea.scrollLeft;
    };
    textarea.addEventListener("input", () => {
      paint();
      follow();
    });
    textarea.addEventListener("scroll", follow);
    paint();
  }

  function renderProjectNav(projects, project) {
    // Owner 23 Dec: an empty field stays out of the header; Settings > General is where it is filled in.
    const info = P
      ? [
          P.vision && briefFieldNode("Vision", "vision", P.vision),
          P.purpose && briefFieldNode("Purpose", "purpose", P.purpose),
        ].filter(Boolean)
      : [];
    const infoKey = JSON.stringify([
      !!P,
      P?.vision,
      P?.purpose,
      P?.editEnabled,
    ]);
    if (
      !workspaceBrief.querySelector(".inline-input") &&
      workspaceBrief.rendered !== infoKey
    ) {
      workspaceBrief.replaceChildren(...tradNodes(...info));
      workspaceBrief.rendered = infoKey;
    }
    workspaceIntro.hidden = !info.length || !workspaceView;
    if (P?.name) document.getElementById("pick-name").textContent = P.name;
    const working = (item) => !!(item.agentWorking ?? item.agent?.running);
    const navKey = JSON.stringify([
      projects.map((item) => [item.id, item.title, working(item)]),
      project?.id,
      P?.editEnabled,
    ]);
    if (deliveryTabs.rendered !== navKey) {
      const scroll = deliveryTabs.querySelector("nav")?.scrollLeft;
      deliveryTabs.replaceChildren(
        ...tradNodes(
          projects.length ? (
            <nav key="nav" class="delivery-project-nav" aria-label="Projects">
              {projects.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  title={item.title}
                  data-board-project={item.id}
                  aria-pressed={String(item.id === project?.id)}
                >
                  {working(item) ? (
                    <span
                      class="dot running"
                      title="Agent working"
                      aria-label="Agent working"
                      style="margin-right:5px"
                    />
                  ) : null}
                  {String(item.title)}
                </button>
              ))}
            </nav>
          ) : null,
          projects.length ? (
            <select
              key="select"
              class="delivery-project-select"
              aria-label="Project"
              id="delivery-project-select"
            >
              {projects.map((item) => (
                <option
                  key={item.id}
                  value={item.id}
                  data-picked={item.id === project?.id ? "1" : undefined}
                >
                  {(working(item) ? "● " : "") + String(item.title)}
                </option>
              ))}
            </select>
          ) : null,
          <div key="actions" class="delivery-nav-actions">
            {P?.editEnabled ||
            (window.__arpehMe?.guest && !window.__arpehMe.projectId) ? (
              <button
                type="button"
                data-new-delivery="1"
                aria-label="New project"
                title="New project"
              >
                New project
              </button>
            ) : null}
          </div>,
        ),
      );
      const projectSelect = deliveryTabs.querySelector("select");
      if (projectSelect) pickOption(projectSelect);
      deliveryTabs.rendered = navKey;
      if (scroll && projects.length)
        deliveryTabs.querySelector("nav").scrollLeft = scroll;
    }
    // Owner 18 Dec: the workspace view is the one map of projects; no tab row.
    deliveryNav.hidden = true;
  }
  /** Projects whose long list of passing requirements was opened. */
  const openLanes = new Set();
  /** What changed recently, by project and, on a requirement, by card. */
  const keptReplies = new Map();
  /** Reads the recent replies again only after a chat of the project ended another one. */
  async function loadReplies(project, card = "") {
    const key = (project === "all" ? RAY : project) + ":" + card,
      state = JSON.stringify(
        parallelChats
          .filter((chat) => project === "all" || chat.projectId === project)
          .map((chat) => [chat.id, chat.ended?.turn]),
      ),
      kept = keptReplies.get(key),
      asked = RAY;
    if (access || state === "[]" || kept?.reading || kept?.state === state)
      return;
    keptReplies.set(key, { ...kept, reading: true });
    try {
      const response = await fetch(
        deliveryUrl +
          "/" +
          project +
          "/replies" +
          (card
            ? "?card=" + encodeURIComponent(card)
            : project === "all"
              ? ""
              : "?history=1"),
        { cache: "no-store", signal: AbortSignal.timeout(15000) },
      );
      if (!response.ok) throw Error();
      keptReplies.set(key, { state, replies: (await response.json()).replies });
    } catch {
      keptReplies.set(key, { replies: kept?.replies });
      return;
    }
    if (asked === RAY) renderDeliveryBoard();
  }
  /** A reply opens with the item whose chat it is in. */
  const turnLink = (project, turn, card) =>
    placeUrl({
      ray: RAY,
      project,
      card: deliveryData?.projects
        .find((item) => item.id === project)
        ?.tasks?.some((task) => !task.archived && task.id === card)
        ? card
        : "",
    }) +
    "#turn-" +
    turn;
  const workingChats = (project) =>
    parallelChats.filter(
      (chat) =>
        chat.working &&
        chat.projectId &&
        (!project || chat.projectId === project.id),
    );
  const waitingDecisions = (project) =>
    (project ? projectDecisions(project) : P?.decisionInbox || [])
      .filter(decisionWaits)
      .sort((a, b) => String(b.id).localeCompare(String(a.id)));
  /** What waits for the owner, what agents are doing and what changed, in one project or in the whole workspace. */
  // The open questions of every workspace, for the one place above the tree.
  let allQuestions = [];
  async function loadNeeds() {
    if (access || window.__arpehMe?.guest) return;
    try {
      const response = await fetch("/api/decisions", {
        cache: "no-store",
        signal: AbortSignal.timeout(15000),
      });
      if (!response.ok) return;
      const by = new Map();
      for (const item of (await response.json()).items)
        if (item.decision && decisionWaits(item))
          by.set(item.ray, [...(by.get(item.ray) || []), item]);
      allQuestions = [...by]
        .map(([ray, items]) => ({
          ray,
          questions: items
            .sort((a, b) => String(b.id).localeCompare(String(a.id)))
            .map((item) => ({
              id: item.id,
              title: String(item.decision.title || ""),
              asks: decisionAsks(item),
              day: decisionDay(item),
              project: "",
            })),
        }))
        .sort((a, b) => b.questions[0].id.localeCompare(a.questions[0].id));
      tree?.paint();
    } catch {}
  }
  const CARD_NOTES = {
    added: "Requirement added",
    edited: "Wording changed",
    check: "Check changed",
  };
  /** The name of a project where several stand together. */
  const namedIn = (project) => (id) =>
    project
      ? ""
      : deliveryData?.projects.find((item) => item.id === id)?.title || "";
  /** What came of the latest replies, with the links that stand under them in the chat. */
  function changesOf(project, card = "") {
    const title = namedIn(project);
    return (
      keptReplies.get((project?.id || RAY) + ":" + card)?.replies || []
    ).map((reply) => {
      // The page of a requirement need not link to itself.
      const items = reply.items.filter((item) => !card || item.id !== card);
      return {
        turn: reply.turn,
        at: reply.at,
        href: turnLink(reply.project, reply.turn, reply.card),
        project: title(reply.project),
        note: CARD_NOTES[reply.change] || "",
        commits: reply.commits.map((commit) => ({
          ...commit,
          href:
            "/board/diff?" +
            new URLSearchParams({
              ray: RAY,
              project: reply.project,
              hash: commit.hash,
            }),
        })),
        items,
      };
    });
  }
  const historyFeed = pageHistory(() => renderDeliveryBoard());
  function changedNode(project, state) {
    return History({
      ray: RAY,
      project: project?.id || "",
      replies: project ? changesOf(project) : [],
      state,
      links: producedNode,
    });
  }
  function pageLists(project) {
    const projects = project ? [project] : deliveryData?.projects || [],
      documents = projects.reduce(
        (sum, item) => sum + projectDocuments(item).length,
        project ? 0 : workspaceDocuments().length,
      ),
      services = access ? [] : placeServices(project),
      down = services.filter(
        ({ service }) => service.status !== "running",
      ).length,
      notes = {
        documents: documents || "",
        files: (uploads && placeUploads(project).length) || "",
        services: down ? down + " not running" : services.length || "",
      };
    return ["documents", "decisions", "code", "services", "files"]
      .filter(
        (kind) =>
          tabStands(kind, project) &&
          (kind !== "documents" || documents || access),
      )
      .map((kind) => ({
        kind,
        label: LISTS[kind],
        note: String(notes[kind] ?? ""),
        bad: kind === "services" && down > 0,
      }))
      .concat(
        // Nobody talks to a project any more, only to its branches, so its page has no messages.
        ONE_CHAT && !project && workspaceAgentChat
          ? [
              {
                kind: "messages",
                label: "Messages",
                note: String(
                  treeList.find((item) => item.ray === RAY)?.unread || "",
                ),
                bad: false,
              },
            ]
          : [],
      );
  }
  function pageFacts(project) {
    const lanes = { failing: 0, unbuilt: 0, unknown: 0, passing: 0 };
    for (const task of project?.tasks || [])
      if (!task.archived) lanes[access ? task.lane : taskLane(task)]++;
    return Facts({ lanes, lists: pageLists(project) });
  }
  // Build only the fields painted in the grids. No per-document preview requests,
  // and a new answer or a renamed file invalidates the page even at the same count.
  function workspaceRecords(projects) {
    const title = namedIn(null);
    const decisions = (P?.decisionInbox || [])
      .filter((item) => item.decision)
      .sort(
        (a, b) =>
          Number(decisionWaits(b)) - Number(decisionWaits(a)) ||
          String(b.id).localeCompare(String(a.id)),
      )
      .map((item) => {
        const state = decisionWaits(item)
          ? "waiting"
          : decisionOpen(item)
            ? "taken"
            : item.answer?.key === "dismissed"
              ? "dismissed"
              : "answered";
        const info =
          state === "waiting"
            ? decisionAsks(item)
            : state === "taken"
              ? takenLabels(item.decision).join(" · ")
              : state === "answered"
                ? String(decisionChoice(item))
                : "";
        return {
          id: item.id,
          title: String(item.decision.title || item.id),
          day: decisionDay(item),
          project: title(item.decision.project),
          state,
          info: info.slice(0, 240),
        };
      });
    const documents = [{ id: "", title: "" }, ...projects]
      .flatMap((project) =>
        projectDocuments(project).map((doc) => ({ project, doc })),
      )
      .sort((a, b) =>
        docsSort === "size"
          ? (b.doc.size || 0) - (a.doc.size || 0)
          : (b.doc.mtime || 0) - (a.doc.mtime || 0),
      )
      .map(({ project, doc }) => ({
        id: sidebarRef(doc, project),
        title: documentTitle(doc),
        day: doc.mtime ? shortDate(doc.mtime) : "",
        project: project.title,
        info: doc.size != null ? docSizeText(doc.size) : "",
      }));
    return { decisions, documents };
  }
  /** Drawn apart from the questions, because its line changes every few seconds. */
  function workingNode(project) {
    const title = namedIn(project);
    return (
      <div key="working-now" class="project-working">
        {access
          ? null
          : WorkingNow({
              work: workingChats(project).map((chat) => ({
                ...chat.working,
                id: chat.id,
                href: turnLink(
                  chat.projectId,
                  chat.working.turn,
                  chat.topic?.card,
                ),
                project: title(chat.projectId),
              })),
            })}
      </div>
    );
  }
  /** Under the name of a project: what its agent does now, otherwise what it changed last. */
  function latestLines() {
    const lines = {};
    for (const chat of workingChats(null))
      lines[chat.projectId] ||= chat.working.line;
    for (const { project, commits, items } of keptReplies.get(RAY + ":")
      ?.replies || [])
      lines[project] ||=
        commits[0]?.subject ||
        items[0]?.title ||
        items[0]?.name ||
        items[0]?.text ||
        "";
    return lines;
  }
  let needsState = "";
  /** Every open question is read again when one of this workspace was asked or answered. */
  function keepNeeds() {
    if (!P || access) return;
    const state =
      RAY +
      waitingDecisions(null)
        .map((item) => item.id)
        .join();
    if (state === needsState) return;
    needsState = state;
    void loadNeeds();
  }
  const drawnParts = new WeakMap();
  /** Only a part that changed is swapped in, and it keeps its scroll. A status written into a link later is no change. */
  function swapPart(next, selector) {
    const current = rpm.querySelector(selector),
      fresh = next.querySelector(selector);
    if (
      !current ||
      !fresh ||
      current.querySelector(".inline-input,.row-menu[open]")
    )
      return;
    const html = fresh.outerHTML;
    if (
      drawnParts.has(current)
        ? drawnParts.get(current) === html
        : current.isEqualNode(fresh)
    )
      return;
    if (selector === ".project-glance") {
      const folded = new Map(
        [...current.querySelectorAll("[data-glance]")].map((el) => [
          el.dataset.glance,
          el.open,
        ]),
      );
      for (const el of fresh.querySelectorAll("[data-glance]"))
        if (folded.has(el.dataset.glance))
          el.open = folded.get(el.dataset.glance);
    }
    drawnParts.set(fresh, html);
    keepScroll(rpm, () => current.replaceWith(fresh));
  }
  /** Show all stands only beside a part that holds more than it shows. Measured before the page is painted. */
  const partFits = new ResizeObserver((parts) => {
    for (const { target } of parts) {
      if (!target.isConnected) {
        partFits.unobserve(target);
        continue;
      }
      const over = target.scrollHeight > target.clientHeight + 1,
        all = target.previousElementSibling?.querySelector("[data-open-list]");
      if (all) all.hidden = !over && !target.dataset.more;
      if (over) target.setAttribute("tabindex", "0");
      else target.removeAttribute("tabindex");
    }
  });
  /** The links of What changed do on a page and in the window what they do under the reply in the chat. */
  function watchChanges(root) {
    if (!root) return;
    const measure = () => {
      for (const part of root.querySelectorAll(".overview-scroll"))
        partFits.observe(part);
    };
    new MutationObserver(measure).observe(root, {
      childList: true,
      subtree: true,
    });
    measure();
    root?.addEventListener("click", (e) => {
      const list = e.target.closest?.("[data-open-list]"),
        commit = e.target.closest?.(
          "[data-change-commit], [data-history-file]",
        );
      if (list) return openList(list.dataset.openList);
      if (commit) {
        if (e.button || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey)
          return;
        e.preventDefault();
        e.stopPropagation();
        openCommitDiff(commit);
      } else if (e.target.closest?.(".change-row .turn-produced a[href]"))
        openReplyLink(e);
      else if (projectPage() && !access) {
        // Everything in a project's history opens over its page.
        const reply = e.target.closest?.("a.change-reply");
        if (
          !reply ||
          e.button ||
          e.ctrlKey ||
          e.metaKey ||
          e.shiftKey ||
          e.altKey
        )
          return;
        e.preventDefault();
        e.stopPropagation();
        openSentTurn(reply);
      }
    });
  }
  // Show the controls in the same frame as the disclosure, before toggle fires.
  agentMenuTrigger
    ?.querySelector("summary")
    ?.addEventListener("click", (event) => {
      if (!agentMenuTrigger.classList.contains("project-lists")) return;
      event.preventDefault();
      agentMenuTrigger.open = !agentMenuTrigger.open;
      showProjectActions();
    });
  agentMenuTrigger?.addEventListener("toggle", () => {
    if (agentMenuTrigger.classList.contains("project-lists")) {
      showProjectActions();
      if (agentMenuTrigger.open)
        rpm
          .querySelector("#project-contents")
          ?.scrollIntoView({ block: "start" });
      return;
    }
    if (!workspaceView) return;
    renderDeliveryBoard();
    if (agentMenuTrigger.open)
      rpm
        .querySelector(".workspace-contents")
        ?.scrollIntoView({ block: "nearest" });
  });
  rpm.addEventListener("click", (event) => {
    if (event.target.closest?.("[data-more-history]")) historyFeed.more();
  });
  watchFileDiffs(rpm);
  watchChanges(rpm);
  watchChanges(document.getElementById("project-details"));
  rpm.addEventListener("click", (e) => {
    const target = e.target.closest?.(
      "[data-overview-decision],[data-overview-document],[data-passing-toggle],[data-overview-requirements]",
    );
    if (!target) return;
    const { overviewDecision, overviewDocument, passingToggle } =
      target.dataset;
    if (overviewDecision) void openDecision(RAY, overviewDecision);
    else if (overviewDocument) void openRecordDocument(overviewDocument);
    else if (passingToggle) {
      if (!openLanes.delete(passingToggle)) openLanes.add(passingToggle);
      renderDeliveryBoard();
    } else
      (
        rpm.querySelector(".task-lane.failing:not(.empty)") ||
        rpm.querySelector(".project-work")
      )?.scrollIntoView({ block: "start" });
  });
  // The tree already has the destination. Keep this read-only first paint separate
  // from deliveryData: a tree row isn't a full task and grants no editing rights.
  function openingPage(host) {
    const home = treeList.find((row) => row.ray === RAY),
      project =
        !workspaceView && home?.projects.find((p) => p.id === selectedProject),
      card = project && project.cards.find((c) => c.id === selectedCard),
      title = workspaceView
        ? home?.name || RAY
        : card?.name ||
          card?.text ||
          (selectedItem && itemTitle(selectedItem)) ||
          project?.title;
    const key = JSON.stringify([
      RAY,
      workspaceView,
      selectedProject,
      selectedCard,
      selectedItem,
      title,
      deliveryError,
    ]);
    if (host.firstElementChild?.dataset.opening === key) return;
    host.replaceChildren(
      ...tradNodes(
        <section class="delivery-board" data-opening={key}>
          {title ? <h1>{title}</h1> : null}
          {card?.name ? <p>{card.text}</p> : null}
          <p role="status" class={deliveryError ? "bad" : "mute"}>
            {deliveryError || "Loading…"}
          </p>
        </section>,
      ),
    );
  }
  function renderDeliveryBoard() {
    const data = deliveryData;
    const projects = data?.projects || [];
    const project =
      projects.find((item) => item.id === selectedProject) || projects[0];
    renderProjectNav(projects, project);
    renderProjectDetails();
    const active = document.activeElement;
    const editing =
      (rpm.contains(active) &&
        active.matches(".task-add textarea, .task-add-send")) ||
      !!rpm.querySelector(".task-add[data-saving]");
    paintWorkspaceTarget(projects);
    // The overview is drawn when its tab is open, so moving between chats never waits for it.
    if (shownPane() !== "overview") return;
    keepWorkspaceDocuments();
    // Editing rights come with the workspace data a moment after the projects; drawing before them would push the cards
    // down under the cursor. The next poll draws anyway when that data is slow.
    if (
      (!data && tree) ||
      (!P && loading && performance.now() - loadStarted < 1500)
    ) {
      if (tree && !rpm.querySelector(".delivery-project,.ws-board"))
        openingPage(rpm);
      return;
    }
    // Workspace history is private, and never comes from the projects' replies.
    const historyState = historyFeed.read(
      access
        ? ""
        : workspaceView
          ? window.__arpehMe?.guest
            ? ""
            : workspaceApi + "/repo"
          : project
            ? deliveryUrl + "/" + project.id + "/code/commits"
            : "",
    );
    if (project && !workspaceView) void loadReplies(project.id);
    keepNeeds();
    syncPageMenu();
    const listsOpen = workspaceView && agentMenuTrigger.open;
    if (listsOpen && project) void loadReplies("all");
    const records = listsOpen ? workspaceRecords(projects) : null;
    const glance =
      !access && !workspaceView && project
        ? {
            ray: RAY,
            project: project.id,
            work: workingChats(project).map((chat) => ({
              title:
                project.tasks?.find((c) => c.id === chat.topic?.card)?.name ||
                chat.working.line ||
                project.title,
              href: turnLink(project.id, chat.working.turn, chat.topic?.card),
            })),
            needs: P?.decisionInbox
              ? waitingDecisions(project).map((item) => ({
                  id: item.id,
                  title: item.decision.title || decisionAsks(item),
                }))
              : null,
          }
        : null;
    const signature = JSON.stringify([
      // Don't serialize other projects' check histories on every paint.
      workspaceView
        ? projects.map((p) => [
            p.id,
            p.title,
            p.purpose,
            p.agent,
            p.agentWorking,
            p.quotaWait,
            p.tasks?.map((task) => taskLane(task)),
          ])
        : project,
      deliveryError,
      parallelChats.flatMap((chat) =>
        chat.topic?.card
          ? [[chat.id, chat.topic.card, cardTopicLabel(chat)]]
          : [],
      ),
      [...taskErrors],
      P?.editEnabled,
      P?.results,
      workspaceView,
      glance,
      records,
      historyState,
      workingChats(workspaceView ? null : project).map((chat) => chat.working),
      keptReplies.get((workspaceView ? RAY : project?.id) + ":")?.replies,
      // The times on the page go on.
      Math.floor(Date.now() / 60000),
      deliveryData ? pageLists(workspaceView ? null : project) : 0,
      [...openLanes],
    ]);
    if (signature === deliverySignature) return;
    deliverySignature = signature;
    if (workspaceView) {
      const grid = document.createElement("div");
      tradRender(
        <section class="delivery-board ws-board" data-ray={RAY}>
          <p class="delivery-error" role="alert">
            {String(deliveryError || "")}
          </p>
          <div
            class="workspace-contents"
            id="workspace-contents"
            hidden={!listsOpen}
          >
            {records ? pageFacts(null) : null}
            {records ? WorkspaceRecords(records) : null}
            {records ? workingNode(null) : null}
            {records ? workspaceGridNode(projects) : null}
          </div>
          {changedNode(null, historyState)}
        </section>,
        grid,
      );
      if (rpm.querySelector(".ws-board")?.dataset.ray === RAY)
        for (const selector of [
          ".delivery-error",
          ...(rpm.querySelector(".workspace-contents[hidden]") || !records
            ? [".workspace-contents"]
            : []),
          ".page-facts",
          ".workspace-records",
          ".project-working",
          "[data-overview=projects]",
          ".project-changed",
        ])
          swapPart(grid, selector);
      else rpm.replaceChildren(...grid.childNodes);
      const contents = rpm.querySelector(".workspace-contents");
      if (agentActions.parentNode !== contents) contents.prepend(agentActions);
      if (!panel.hidden) markOpenRecord();
      return;
    }

    // An old Result link still opens its own reader. Only the separate project-account view needs a preview here.
    const preview = access && project && projectPreview(project);
    const context = project ? (
      <div class="project-context">
        {briefFieldNode(
          "Objective",
          "expectations",
          project.expectations.join(String.fromCharCode(10)),
        )}
        {briefFieldNode("Purpose", "purpose", project.purpose)}
        {publishedNode(project)}
      </div>
    ) : null;
    const selected = project ? (
      <article class="delivery-project" id={"delivery-" + project.id}>
        <div class="project-lead">
          <div class="project-brief">
            <div class="delivery-heading">
              <h1>
                {inlineBriefNode("Edit project name", "title", project.title)}
              </h1>
            </div>
            {newBranchBox(project)}
            {context}
          </div>
          {access ? previewNode(preview, project) : null}
        </div>
        {glance
          ? ProjectGlance({
              ...glance,
              cards: (project.tasks || [])
                .filter((c) => !c.archived)
                .map((c) => ({
                  id: c.id,
                  name: c.name,
                  text: c.text,
                  part: c.part,
                  lane: taskLane(c),
                  target: c.target,
                  page: c.page,
                })),
            })
          : null}
        <div id="project-contents" hidden={!access}>
          {pageFacts(project)}
          {workingNode(project)}
          <div class="project-work">{projectTasksNodes(project)}</div>
        </div>
        {access ? null : changedNode(project, historyState)}
      </article>
    ) : data ? (
      <p class="delivery-empty">
        Create a project to add its first requirement.
      </p>
    ) : null;
    // The board is drawn aside first; only the parts that changed are swapped in, so an open menu or a box being typed in stays.
    const next = document.createElement("div");
    tradRender(
      <section class="delivery-board">
        <p class="delivery-error" role="alert">
          {String(deliveryError || "")}
        </p>
        {selected}
      </section>,
      next,
    );
    if (
      project &&
      rpm.querySelector(".delivery-project")?.id === "delivery-" + project.id
    ) {
      const update = (selector) => swapPart(next, selector);
      for (const selector of [
        ".delivery-heading",
        ".project-context",
        ".project-glance",
        ".project-working",
        ".page-facts",
        ".project-changed",
        ".delivery-board > .delivery-error",
        ".task-inbox",
        ".task-lanes",
      ])
        update(selector);
      if (editing && mayManage()) update(".task-add-error");
      else update(".new-branch");
      if (
        access &&
        rpm.querySelector(".delivery-preview").dataset.previewKey !==
          next.querySelector(".delivery-preview").dataset.previewKey
      )
        update(".delivery-preview");
    } else rpm.replaceChildren(...next.childNodes);
    showProjectActions();
    // Empty boxes already have the single-line height in CSS. Reading
    // scrollHeight here forces layout of the entire newly mounted project.
    const input = rpm.querySelector(".task-add textarea");
    if (input?.value) growTaskBox(input);
    if (access) void loadPreviewDocument();
  }
  function loadDeliveryBoard() {
    if (TASK_BOARD) return Promise.resolve();
    if (deliveryLoading) return deliveryLoading;
    const request = fetchDeliveryBoard().finally(() => {
      if (request === deliveryLoading) deliveryLoading = null;
    });
    return (deliveryLoading = request);
  }
  async function fetchDeliveryBoard() {
    const visit = workspaceVisit;
    try {
      const response = access
        ? { ok: true, data: await access.board() }
        : await pollJson(deliveryUrl);
      if (visit !== workspaceVisit) return;
      if (!response.ok) throw Error("Could not load projects.");
      if (response.changed && tree) void loadTree().catch(() => {});
      deliveryData = response.data;
      if (!access) {
        rememberAddresses(RAY, deliveryData.projects);
        if (!workspaceView) refreshAddress(RAY, selectedProject, selectedCard);
      }
      deliveryError = "";
      // Bookmarks and other tabs must not leave a composer open on an archived chat.
      if (
        !workspaceView &&
        selectedCard &&
        deliveryData.projects
          .find((project) => project.id === selectedProject)
          ?.tasks?.some((task) => task.id === selectedCard && task.archived)
      )
        openPlace({ ray: RAY, project: selectedProject }, { push: false });
      if (
        !deliveryData.projects.some((project) => project.id === selectedProject)
      )
        selectBoardProject(deliveryData.projects[0]?.id || "");
      else syncProjectChat();
      refreshBoardTaskPanel();
      refreshProducedRequirements();
      openLinkedRequirement();
      openAskedResult();
      askedResult = "";
    } catch (error) {
      if (visit === workspaceVisit) deliveryError = error.message;
    } finally {
      if (visit !== workspaceVisit) return;
      renderDeliveryBoard();
      void loadProjectDetail();
      if (VIEW === "decisions") renderLibrary();
    }
  }
  rpm.addEventListener("input", (e) => {
    const form = e.target.closest("form[data-add-task]");
    if (form) {
      taskDrafts.set(form.dataset.addTask, { text: e.target.value });
      growTaskBox(e.target);
    }
  });
  /** The requirement box is one line and grows with its text, up to its max height (then it scrolls). */
  function growTaskBox(box) {
    if (!box) return;
    box.style.height = "auto";
    const height = box.scrollHeight + 2;
    box.style.height = height + "px";
    box.style.overflowY = height >= 160 ? "auto" : "hidden";
  }
  rpm.addEventListener("focusout", (e) => {
    if (e.target.matches(".task-add textarea")) deliverySignature = "";
  });
  rpm.addEventListener("keydown", (e) => {
    // Task cards are role=button blocks (they hold their ⋯ menu): Enter and Space open them.
    if (
      e.target.matches?.(".board-task-card") &&
      (e.key === "Enter" || e.key === " ")
    ) {
      e.preventDefault();
      e.target.click();
      return;
    }
    if (
      !e.target.matches(".task-add textarea") ||
      e.key !== "Enter" ||
      e.shiftKey ||
      e.isComposing ||
      enterAddsLine()
    )
      return;
    e.preventDefault();
    e.target.form.requestSubmit();
  });
  const storedSet = (key) => {
    try {
      return new Set(JSON.parse(localStorage.getItem(key) || "[]"));
    } catch {
      return new Set();
    }
  };
  const refill = (map, rows = []) => {
    map.clear();
    for (const [key, value] of rows) map.set(key, value);
  };
  /** Puts one workspace's data away and takes out another's. The caller then draws the item that was chosen. */
  function changeWorkspace(ray) {
    workspaceVisit++;
    Object.assign(shelf(), {
      tasks: [...taskDrafts],
      details: [...detailCache],
    });
    RAY = ray;
    const base = "/api/rays/" + encodeURIComponent(ray),
      kept = shelf(),
      row = treeList.find((item) => item.ray === ray);
    API = "/api/board/project/" + encodeURIComponent(ray);
    chatListUrl = base + "/chats";
    deliveryUrl = base + "/projects";
    workspaceApi = base;
    MOBILE_PANE_KEY = "apetown-pane:" + ray;
    dictationLanguageKey = "apetown-dictation-language:" + ray;
    if (row?.author)
      Object.assign(window.__arpehMe, { author: row.author, workspace: ray });
    P = kept.board || null;
    workspaceAgentChat = kept.agent ?? null;
    workspaceModels = workspaceCatalog = undefined;
    inheritedModel = "";
    deliveryData = held(deliveryUrl);
    deliveryError = deliverySignature = chatPickerSignature = "";
    deliveryLoading = null;
    parallelChats = (held(chatListUrl)?.chats || [])
      .filter((chat) => !!chat.projectId)
      .sort((a, b) =>
        String(a.createdAt || "").localeCompare(String(b.createdAt || "")),
      );
    parallelRequest++;
    parallelLoading = 0;
    activeChat = chatSignature = producedStates = linkedTurnShown = "";
    activeChatData = lastFeed = null;
    loading =
      docsBusy =
      servicesLoading =
      uploadsLoading =
      uploadsFailed =
        false;
    refill(taskDrafts, kept.tasks);
    refill(detailCache, kept.details);
    for (const map of [taskErrors, detailRequests, documentPreviews])
      map.clear();
    hiddenItems = storedSet("board-hidden-" + ray);
    closedResults = storedSet("board-closed-" + ray);
    SHARED = {};
    sharedBusy = {};
    docsAsked = { ray: "", at: 0 };
    DOCS = workspaceRepo = boardServices = uploads = quotaData = null;
    workspaceRepoError = boardServicesError = serverError = "";
    quotaProvider = quotaChat = quotaModel = "";
    quotaKnown = TASK_BOARD;
    serverServices = [];
    publicApps = [];
    servicesCheckedAt = uploadsCheckedAt = 0;
    selectedProject = "";
    try {
      selectedProject = sessionStorage.getItem("board-project-" + ray) || "";
    } catch {}
    for (const part of [rpm, projectDetails, workspaceBrief, deliveryTabs]) {
      part.replaceChildren();
      part.rendered = null;
    }
    tradRender(<p class="mute">Loading chat…</p>, parallelLog);
    drawAgentState(null);
    drawQuotaButton();
    document.getElementById("pick-name").textContent =
      P?.name || row?.name || ray;
    document.querySelector(".workspace-home-link").href = placeUrl({ ray });
    document.title = ray + " · board";
    if (deleteWorkspaceInput && deleteWorkspaceButton) {
      deleteWorkspaceInput.placeholder = ray;
      deleteWorkspaceInput.value = "";
      deleteWorkspaceButton.disabled = true;
    }
    assignments.follow(ray);
    if (notifyBell) startTurnNotices();
    window.dispatchEvent(new CustomEvent("arpeh-workspace", { detail: ray }));
    void load(true);
    void loadWorkspaceAgent();
    void loadParallelChats();
    void loadQuota();
    loadTabFacts();
  }
  /** Owner 26 Dec: a workspace, a project or a card opens here, in its chat unless another tab is asked for. The page
   * stays, so nothing on the left moves and what was typed waits in the item it was typed in. */
  function openBoardLink(href, pane = "", fromReply = false) {
    const url = new URL(href, location.href),
      next = url.origin === location.origin ? placeOf(url) : null,
      asked = url.searchParams.get("pane") || "";
    if (
      !tree ||
      !next ||
      (url.hash && !url.hash.startsWith("#turn-")) ||
      !["", "chat", "result"].includes(asked) ||
      [...url.searchParams.keys()].some(
        (key) => !["project", "card", "item", "topic", "pane"].includes(key),
      )
    )
      return false;
    // A project that moved keeps its ID, so an older link opens it where it is now.
    const home = treeList.find((item) =>
      next.project
        ? item.projects.some((project) => project.id === next.project)
        : item.ray === next.ray,
    );
    if (!home) return false;
    if (home.ray !== next.ray) {
      next.ray = home.ray;
      url.pathname = "/board/p/" + encodeURIComponent(home.ray);
    }
    const now = place(),
      same = samePlace(now, next),
      open = deliveryData?.projects.find((item) => item.id === next.project),
      // Until 28 Dec agents gave a project's own address as its Result's. Where that project is open already, such a
      // link in a reply can only mean the Result.
      older =
        fromReply &&
        same &&
        !asked &&
        !url.hash &&
        !next.card &&
        !next.item &&
        !next.topic &&
        !personalOpen &&
        !parallelChats.find((chat) => chat.id === activeChat)?.topic &&
        !!open &&
        projectPreview(open)?.key === OUTCOME_KEY;
    if (next.project && (asked === "result" || older)) {
      if (!same) {
        openPlace(next, { pane: pane || linkedPane(url) });
        // The project and its Result are one step, so one Back returns to the chat the link was in.
        history.replaceState(
          { ...history.state, boardModal: true },
          "",
          placeUrl(next, { pane: "result" }),
        );
      }
      askResult(next.project);
      return true;
    }
    openPlace(next, {
      pane: asked || pane || linkedPane(url),
      topic: url.searchParams.get("topic") || "",
    });
    if (url.hash && !messageOpen()) {
      history.replaceState(history.state, "", url);
      linkedTurnShown = chatSignature = "";
      void resolveTurnLink();
      void loadParallelChat();
    }
    return true;
  }
  document.addEventListener("click", (e) => {
    const link = e.target.closest?.("a[href]");
    if (
      !link ||
      e.defaultPrevented ||
      e.ctrlKey ||
      e.metaKey ||
      e.shiftKey ||
      e.altKey ||
      e.button ||
      link.target === "_blank" ||
      link.hasAttribute("download") ||
      link.getAttribute("href").startsWith("#")
    )
      return;
    if (
      openBoardLink(
        link.href,
        link.dataset.openPane ||
          (link.closest(".project-top") ? paneName() : "chat"),
      )
    )
      e.preventDefault();
  });
  window.addEventListener("popstate", () => {
    if (TASK_BOARD || access) return;
    const url = new URL(location.href),
      next = placeOf(url);
    if (!next) return;
    const topic = url.searchParams.get("topic") || "",
      now = place(),
      open = parallelChats.find((chat) => chat.id === activeChat),
      same = samePlace(now, next) && topic === (open?.topic ? activeChat : ""),
      // An address opened directly names no pane: closing a window over it leaves the page where it is.
      pane = history.state?.pane || (same ? paneName() : linkedPane(url));
    const personal = url.searchParams.get("personal") === "1",
      item = samePlace(now, next);
    // Closing a window over the personal agent leaves its conversation running.
    if (personal && item && (personalOpen || agentWide)) return;
    // Back in its own pane; the page beside it was only hidden.
    if (!personal && item && agentWide) setAgentWide(false);
    // Forward opens the Result window again.
    const result =
      history.state?.boardModal && url.searchParams.get("pane") === "result"
        ? next.project
        : "";
    if (
      same &&
      pane === paneName() &&
      messageOpen() === messageThread.id &&
      personal === (personalOpen || personalOpening || agentWide)
    ) {
      if (result) askResult(result);
      return;
    }
    if (!personal || !item) openPlace(next, { push: false, topic, pane });
    if (personal) void openPersonal({ push: false });
    if (result) askResult(result);
  });
  function openPlace(
    next,
    {
      push = true,
      topic = next?.topic || "",
      turn = next?.turn || "",
      pane = ONE_CHAT && !topic && !turn ? "overview" : "chat",
    } = {},
  ) {
    if (TASK_BOARD || access || !next) return;
    if (!dropsEdits()) return;
    askedResult = "";
    closeList();
    cancelChatDictation();
    composerState().text = chatBox.value;
    composerKept = true;
    personalOpen = personalOpening = false;
    setAgentWide(false);
    const now = place(),
      same = samePlace(now, next),
      modal = !panel.hidden;
    // Clicking what is already open adds nothing to Back; another topic of the same item does.
    const shown = parallelChats.find((chat) => chat.id === activeChat)?.topic
        ? activeChat
        : "",
      wanted =
        topic ||
        (next.item
          ? itemTopic(next.item, next.project)?.id
          : next.card && cardTopic(next.card)?.id) ||
        "";
    if (modal) hidePanel();
    for (const open of document.querySelectorAll("dialog[open]")) open.close();
    if (push)
      history[
        (same && wanted === shown && turn === (turnHash() || "")) ||
        (modal && history.state?.boardModal)
          ? "replaceState"
          : "pushState"
      ]({ pane }, "", placeUrl({ ...next, turn }, { topic }));
    if (workspaceView && next.ray !== RAY) rowMenu.close(agentMenuTrigger);
    if (next.ray !== RAY) changeWorkspace(next.ray);
    workspaceView = !next.project;
    selectedCard = next.project ? next.card || "" : "";
    selectedItem = next.project ? next.item || "" : "";
    if (!workspaceView && selectedProject !== next.project)
      rowMenu.close(agentMenuTrigger);
    syncPageMenu();
    if (next.project) {
      selectedProject = next.project;
      try {
        sessionStorage.setItem("board-project-" + RAY, next.project);
      } catch {}
    }
    askedTopic = topic;
    scopedChatProject = null;
    document.body.classList.toggle("workspace-view", workspaceView);
    document.body.classList.toggle("in-project", !workspaceView);
    if (VIEW !== "project") showView("project", false);
    const tab = fitPane(pane);
    projectDetail = tab === "overview" ? "chat" : tab;
    workspaceLayout.classList.toggle("agents-view", tab !== "overview");
    workspaceLayout.scrollTop =
      projectDetails.scrollTop =
      rpm.parentElement.scrollTop =
        0;
    deliverySignature = "";
    syncProjectChat();
    composerKept = false;
    destinationChanged();
    if (messageOpen() !== messageThread.id) {
      linkedTurnShown = chatSignature = "";
      if (messageOpen() && !next.topic) void resolveTurnLink();
      if (activeChatData && activeChatData.id === activeChat)
        drawParallelChat(activeChatData);
      void loadParallelChat();
    }
    tree?.reveal();
    renderDeliveryBoard();
    keepPane();
    void loadDeliveryBoard();
    if (projectDetail !== "chat") void loadProjectDetail(true);
  }
  /** Reads what a row would open while the cursor rests on it. */
  async function prefetch(next) {
    const base = "/api/rays/" + encodeURIComponent(next.ray),
      ask = (url) => pollJson(url).catch(() => null);
    let chats = parallelChats;
    if (next.ray !== RAY) {
      const kept = shelf(next.ray);
      void ask(base + "/projects");
      if (!kept.board)
        fetch("/api/board/project/" + encodeURIComponent(next.ray))
          .then((r) => (r.ok ? r.json() : null))
          .then((board) => {
            if (window.__arpehMe?.guest && board) board.editEnabled = false;
            kept.board ??= board;
          })
          .catch(() => {});
      if (kept.agent === undefined)
        kept.agent = await fetch(base + "/agent")
          .then((r) => (r.ok ? r.json() : null))
          .then((d) => d?.id)
          .catch(() => undefined);
      chats = (await ask(base + "/chats"))?.data?.chats || [];
    }
    const id = !next.project
      ? shelf(next.ray).agent || (next.ray === RAY && workspaceAgentChat)
      : chats.find((chat) =>
          next.topic
            ? chat.id === next.topic
            : next.item
              ? chat.projectId === next.project && itemOf(chat) === next.item
              : next.card
                ? chat.topic?.card === next.card
                : chat.projectId === next.project && !chat.topic,
        )?.id;
    const url = base + "/chats/" + id;
    if (id && !held(url)) void ask(url);
  }
  rpm.addEventListener("click", (e) => {
    if (!workspaceView) return;
    const card = e.target.closest?.("[data-open-project]");
    if (card) {
      openPlace(
        { ray: RAY, project: card.dataset.openProject, card: "" },
        { pane: "overview" },
      );
      return;
    }
    if (e.target.closest?.("[data-new-delivery]") && !deliveryDialog.open)
      showDeliveryForm();
  });
  document.getElementById("ws-target")?.addEventListener("change", (e) => {
    workspaceTarget = e.target.value;
    if (workspaceTarget && workspaceTarget !== selectedProject) {
      selectBoardProject(workspaceTarget);
      renderDeliveryBoard();
    }
  });
  function paintWorkspaceTarget(projects) {
    const select = document.getElementById("ws-target");
    if (!select) return;
    select.hidden = !workspaceView || !!workspaceAgentChat;
    const options = [
      ["", "Auto: the project it is about"],
      ...projects.map((item) => [item.id, "To " + item.title]),
    ];
    const key = JSON.stringify(options);
    if (select.dataset.options !== key) {
      select.replaceChildren(
        ...options.map(([value, label]) => new Option(label, value)),
      );
      select.dataset.options = key;
    }
    select.value = workspaceTarget;
  }
  function workspaceGridNode(projects) {
    return ProjectRows({
      projects,
      waiting: Object.fromEntries(
        projects.map((item) => [
          item.id,
          projectDecisions(item).filter(decisionWaits).length,
        ]),
      ),
      latest: latestLines(),
      canCreate: !!(
        P?.editEnabled ||
        (window.__arpehMe?.guest && !window.__arpehMe.projectId)
      ),
    });
  }
  function workspaceGroupNodes(kind) {
    const projects = deliveryData?.projects || [];
    // The workspace's own documents, and the decisions of no project.
    const own = deliveryData
      ? [{ id: "", title: "Workspace", artifacts: [] }]
      : [];
    // Projects with a decision that waits come first.
    const waiting = (item) =>
      Number(projectDecisions(item).some(decisionWaits));
    if (kind === "decisions")
      return [
        P?.editEnabled ? (
          <div class="pane-bar">
            {projectDetailActionNode("decision", "New decision")}
          </div>
        ) : null,
        ...workspaceGroups(
          kind,
          [...projects, ...own].sort((a, b) => waiting(b) - waiting(a)),
          (item) => projectDecisions(item).length > 0,
          (item) => projectDecisionsNodes(item),
        ),
      ];
    const places = [...own, ...projects];
    return [
      documentsBar(
        places.flatMap((item) => projectDocuments(item)),
        projectDetailActionNode("note", "Add note"),
      ),
      ...workspaceGroups(
        kind,
        places,
        (item) =>
          projectDocuments(item).length > 0 ||
          !!item.artifacts?.some((file) => file.kind !== "note"),
        (item) => projectDocumentsNodes(item).slice(1).filter(Boolean),
      ),
    ];
  }
  function changeDeliveryProject(id) {
    if (!access) return openPlace({ ray: RAY, project: id, card: "" });
    selectBoardProject(id);
    renderDeliveryBoard();
  }
  deliveryNav.onchange = (e) => {
    if (e.target.id !== "delivery-project-select") return;
    changeDeliveryProject(e.target.value);
    deliveryNav.querySelector("#delivery-project-select")?.focus();
  };
  deliveryNav.onclick = (e) => {
    const button = e.target.closest("button");
    if (!button) return;
    if (button.hasAttribute("data-new-delivery")) showDeliveryForm();
    else if (button.dataset.boardProject) {
      changeDeliveryProject(button.dataset.boardProject);
      deliveryNav
        .querySelector("[data-board-project][aria-pressed=true]")
        ?.focus();
    }
  };
  function inlineBriefNode(
    label,
    field,
    value,
    caption = value,
    editable = mayManage(),
    attrs = {},
  ) {
    if (!editable) return String(value ?? "");
    return (
      <span class="inline-brief">
        <button
          key="value"
          type="button"
          {...attrs}
          data-brief-field={field}
          data-value={String(value ?? "")}
          class="inline-value"
          aria-label={label}
          data-empty={value ? undefined : "1"}
        >
          {String(caption ?? "")}
        </button>
        <output key="note" class="bad" role="status" />
      </span>
    );
  }
  function briefFieldNode(label, field, value) {
    if (!value && !mayManage()) return null;
    return (
      <div key={"brief:" + field} class="brief-field">
        <span key="label" class="brief-field-label">
          {label}
        </span>
        {inlineBriefNode(
          "Edit " + label.toLowerCase(),
          field,
          value,
          value || "Add " + label.toLowerCase(),
        )}
      </div>
    );
  }
  function briefField(label, field, value) {
    if (!value && !mayManage()) return "";
    return (
      '<div class="brief-field"><span class="brief-field-label">' +
      label +
      "</span>" +
      inlineBrief(
        "Edit " + label.toLowerCase(),
        field,
        value,
        value || "Add " + label.toLowerCase(),
      ) +
      "</div>"
    );
  }
  function inlineBrief(
    label,
    field,
    value,
    caption = value,
    editable = mayManage(),
    attrs = "",
  ) {
    if (!editable) return esc(value);
    return (
      '<span class="inline-brief"><button type="button"' +
      attrs +
      ' data-brief-field="' +
      field +
      '" data-value="' +
      esc(value) +
      '" class="inline-value" aria-label="' +
      esc(label) +
      '"' +
      (value ? "" : " data-empty") +
      ">" +
      esc(caption) +
      '</button><output class="bad" role="status"></output></span>'
    );
  }
  function editInlineBrief(event) {
    const button = event.target.closest("[data-brief-field]");
    if (!button || TASK_BOARD) return;
    // Words selected with the mouse are for quoting or copying; a plain click edits.
    const selection = getSelection();
    if (
      event.detail &&
      !selection.isCollapsed &&
      selection.containsNode(button, true)
    )
      return;
    const field = button.dataset.briefField;
    const parent = button.closest(".inline-brief");
    // A task's title in its window edits in place with this same control (owner 7 Dec: no separate Edit task button).
    const taskId = button.dataset.briefTask,
      taskProject = button.dataset.briefProject,
      session = pbody.contains(button) ? panelCard : checkSession;
    const workspace =
      !taskId &&
      (workspaceBrief.contains(button) ||
        !!document.getElementById("workspace-settings-name")?.contains(button));
    const project = workspace
      ? null
      : deliveryData?.projects.find(
          (item) => item.id === (taskId ? taskProject : selectedProject),
        );
    if (!workspace && !project) return;
    if (taskId && session) session.editing = true;
    const original = button.dataset.value;
    const input = document.createElement(
      field === "name" || (field === "title" && !taskId) ? "input" : "textarea",
    );
    input.className = "inline-input";
    input.setAttribute("aria-label", button.getAttribute("aria-label"));
    input.maxLength =
      field === "name"
        ? 40
        : taskId
          ? 4000
          : field === "title"
            ? 160
            : field === "expectations" && !project.legacy
              ? 8000
              : 4000;
    if (taskId)
      input.rows = Math.min(6, Math.max(1, Math.ceil(original.length / 60)));
    else if (field !== "title")
      input.rows = Math.min(
        6,
        Math.max(2, original.split(String.fromCharCode(10)).length),
      );
    input.value = original;
    button.replaceWith(input);
    input.focus();
    input.setSelectionRange(original.length, original.length);
    let cancelled = false;
    input.onkeydown = (e) => {
      if (e.isComposing) return;
      // Escape cancels the edit only; the window around it stays open.
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        cancelled = true;
        input.blur();
      }
      if (
        e.key === "Enter" &&
        (enterAddsLine()
          ? input.tagName === "INPUT"
          : field === "title" || !e.shiftKey)
      ) {
        e.preventDefault();
        input.blur();
      }
    };
    if (taskId) {
      input.onblur = async () => {
        const value = input.value.trim(),
          output = parent.querySelector("output");
        if (cancelled || !value || value === original) {
          input.replaceWith(button);
          if (session) session.editing = false;
          return;
        }
        input.disabled = true;
        output.textContent = "";
        try {
          const next = await projectAction(
            deliveryUrl + "/" + taskProject + "/tasks/" + taskId,
            field === "name" ? { name: value } : { text: value },
          );
          const tasks = deliveryData?.projects.find(
            (item) => item.id === taskProject,
          )?.tasks;
          const index = tasks
            ? tasks.findIndex((item) => item.id === taskId)
            : -1;
          if (index >= 0) tasks[index] = { ...tasks[index], ...next };
          if (session) session.editing = false;
          if (session && panelCard === session)
            inspectBoardTask(index >= 0 ? tasks[index] : next, true);
          deliverySignature = "";
          renderDeliveryBoard();
          void loadDeliveryBoard();
        } catch (error) {
          output.textContent = error.message;
          input.disabled = false;
          input.focus();
        }
      };
      return;
    }
    input.onblur = async () => {
      const value = input.value.trim();
      const output = parent.querySelector("output");
      if (!cancelled && value !== original) {
        input.disabled = true;
        output.textContent = "";
        try {
          if (workspace && field === "title") {
            // The workspace's display name lives in its own settings; the folder name stays (owner 6 Dec).
            await post("/api/rays/" + encodeURIComponent(RAY) + "/settings", {
              displayName: value,
            });
            P.name = value || RAY;
            button.dataset.value = value;
            button.textContent = P.name;
            document.getElementById("pick-name").textContent = P.name;
            void tabs();
          } else if (workspace) {
            await post(API + "/edit", {
              op: "workspace-brief",
              [field]: value,
            });
            P[field === "title" ? "name" : field] = value;
            if (field === "title") void tabs();
          } else if (project.legacy) {
            await post(API + "/edit", {
              op: "project-brief",
              id: project.id,
              [field]: value,
            });
            const current = deliveryData?.projects.find(
              (item) => item.id === project.id,
            );
            if (current)
              current[field] =
                field === "expectations" ? [value].filter(Boolean) : value;
          } else {
            const saved = await projectAction(
              deliveryUrl + "/" + project.id + "/edit",
              { [field]: value },
            );
            const current = deliveryData?.projects.find(
              (item) => item.id === project.id,
            );
            if (current) Object.assign(current, saved);
          }
        } catch (error) {
          output.textContent = error.message;
          input.disabled = false;
          input.focus();
          return;
        }
      }
      input.replaceWith(button);
      deliverySignature = "";
      renderDeliveryBoard();
    };
  }
  workspaceBrief.addEventListener("click", editInlineBrief);
  rpm.addEventListener("click", editInlineBrief);
  pbody.addEventListener("click", editInlineBrief);
  rpm.addEventListener("submit", async (e) => {
    const form = e.target.closest("form[data-add-task]");
    if (!form || TASK_BOARD) return;
    e.preventDefault();
    const text = form.elements.text.value.trim(),
      project = form.dataset.addTask;
    if (!text || form.dataset.saving) return;
    form.dataset.saving = "1";
    const submit = form.querySelector(".task-add-send");
    submit.disabled = true;
    const id = taskDrafts.get(project)?.id || crypto.randomUUID();
    taskDrafts.set(project, { id, text });
    form.elements.text.readOnly = true;
    try {
      const task = await projectAction(deliveryUrl + "/" + project + "/tasks", {
        id,
        text,
        prepare: true,
      });
      const row = deliveryData?.projects.find((p) => p.id === project);
      if (row && !row.tasks.some((t) => t.id === task.id)) row.tasks.push(task);
      if (taskDrafts.get(project)?.id === id) {
        form.elements.text.value = "";
        taskDrafts.delete(project);
      }
      taskErrors.delete(project);
      // Its agent is already preparing the goal: the person follows it in the branch's chat.
      if (task.topic) {
        await loadParallelChats().catch(() => {});
        if (selectedProject === project && !selectedCard && !workspaceView)
          openPlace(
            { ray: RAY, project, card: task.id },
            { topic: task.topic },
          );
      }
    } catch (error) {
      taskErrors.set(project, error.message);
    } finally {
      delete form.dataset.saving;
      submit.disabled = false;
      const refocus =
        form.elements.text === document.activeElement &&
        !taskDrafts.get(project)?.text;
      if (taskErrors.has(project) || refocus) form.elements.text.blur();
      form.elements.text.readOnly = false;
      renderDeliveryBoard();
      if (refocus) rpm.querySelector(".task-add textarea")?.focus();
    }
  });
  const cardSignature = (task) =>
    JSON.stringify([
      task,
      cardTopicLabel(cardTopic(task.id)),
      !!P?.editEnabled,
      canTalk(),
    ]);
  function refreshBoardTaskPanel() {
    if (!panelCard?.boardTask || panelCard.checking || panelCard.editing)
      return;
    const task = deliveryData?.projects
      .find((project) => project.id === panelCard.project)
      ?.tasks.find((item) => item.id === panelCard.boardTask);
    if (task && cardSignature(task) !== panelCard.signature)
      inspectBoardTask(task, true);
  }
  // A check's output as printed: ANSI colour codes stripped, line breaks kept, exit code and duration on top, scrolling
  // on its own when long (owner 7 Dec).
  const ESC = String.fromCharCode(27),
    CR = String.fromCharCode(13),
    LF = String.fromCharCode(10);
  const BEL = String.fromCharCode(7);
  const ANSI_CODES = new RegExp(
    ESC +
      "[[][0-?]*[ -/]*[@-~]|" +
      ESC +
      "\\][^" +
      BEL +
      ESC +
      "]*(?:" +
      BEL +
      "|" +
      ESC +
      "\\\\)?|" +
      ESC +
      "[@-Z^_]",
    "g",
  );
  function plainCheckOutput(text) {
    // Findings an older check joined with " | " on one line read one per line.
    return String(text || "")
      .replace(ANSI_CODES, "")
      .split(CR + LF)
      .join(LF)
      .split(CR)
      .join(LF)
      .trimEnd()
      .split(LF)
      .map((line) => line.split(" | ").join(LF + "  "))
      .join(LF);
  }
  function checkDuration(ms) {
    if (!Number.isFinite(ms)) return "";
    return ms < 1000
      ? Math.round(ms) + " ms"
      : ms < 60000
        ? (ms / 1000).toFixed(1) + " s"
        : Math.floor(ms / 60000) +
          " min " +
          Math.round((ms % 60000) / 1000) +
          " s";
  }
  // How long ago a check ran (owner 8 Dec: the run's own age is the only time the card window shows).
  function runAge(at) {
    const t = Date.parse(at || "");
    if (!Number.isFinite(t)) return "";
    const s = Math.max(0, Math.round((Date.now() - t) / 1000));
    return s < 45
      ? "just now"
      : s < 3600
        ? Math.max(1, Math.round(s / 60)) + " min ago"
        : s < 86400
          ? Math.round(s / 3600) + " h ago"
          : plainTime(at);
  }
  function checkOutputNodes(
    output,
    exit,
    ms,
    heading = "Check output",
    key = "task-output",
    at = "",
  ) {
    const meta = [
      Number.isInteger(exit) ? (
        <span class={exit === 1 ? "fail" : undefined}>
          {exit === 0 || exit === 1 ? "Exit " + exit : "No result"}
        </span>
      ) : null,
      String(checkDuration(ms) || ""),
      String(runAge(at) || ""),
    ].filter(Boolean);
    const text = plainCheckOutput(output);
    return [
      <div key="run" class="check-run">
        <h3 key="h">{String(heading)}</h3>
        {meta.length ? (
          <span key="meta" class="check-run-meta">
            {meta.flatMap((part, i) => (i ? [" · ", part] : [part]))}
          </span>
        ) : null}
      </div>,
      <pre
        key="log"
        class="check-log"
        tabindex="0"
        data-scroll-key={key}
        aria-label={String(heading)}
      >
        {String(text || "No output")}
      </pre>,
    ];
  }
  function taskRuns(task) {
    if (task.runs?.length) return task.runs;
    // Tasks checked before runs were kept: their recorded failures and the latest verdict.
    const runs = (task.failures || []).map((failure) => ({
      at: failure.at,
      exit: 1,
      output: failure.output,
    }));
    const verdict = task.verdict;
    if (verdict && !runs.some((run) => run.at === verdict.at))
      runs.push({
        at: verdict.at,
        exit: verdict.exit,
        ms: verdict.ms,
        output: verdict.output,
      });
    return runs.sort((a, b) => String(a.at).localeCompare(String(b.at)));
  }
  /** One line of a card's error (owner 8 Dec): older cards kept a whole run's output as their error; its last line says why. */
  const errorLine = (text) =>
    String(text || "")
      .trim()
      .split(String.fromCharCode(10))
      .at(-1)
      .trim();
  /** Why a check failed, in one line: its last error, otherwise its last words, never the version Bun prints after them. */
  const failureLine = (text) => {
    const lines = plainCheckOutput(text)
      .split(LF)
      .map((line) => line.trim())
      .filter((line) => line && !/^Bun v\d/.test(line))
      .reverse();
    return (
      lines.find((line) => /^(\w*Error|error)\b.*:/.test(line)) ||
      lines[0] ||
      ""
    );
  };
  const runWord = (exit) =>
    exit === 0 ? "Passed" : exit === 1 ? "Failed" : "Could not run";
  function runRowNodes(runs, selected) {
    return runs
      .map((run, index) => ({ run, index }))
      .reverse()
      .map(({ run, index }) => (
        <button
          key={"run:" + index}
          type="button"
          class="check-run-row"
          data-run-index={String(index)}
          aria-pressed={String(index === selected)}
        >
          <span
            key="word"
            class={run.exit === 0 ? "pass" : run.exit === 1 ? "fail" : "mute"}
          >
            {runWord(run.exit)}
          </span>
          <span key="ms" class="mute">
            {String(checkDuration(run.ms) || "")}
          </span>
          <time key="at" datetime={String(run.at || "")}>
            {String(plainTime(run.at))}
          </time>
        </button>
      ));
  }
  /** A card in a window over the page: a link under a reply opens it there, so the chat stays. */
  function inspectBoardTask(task, reopen = false) {
    if (!reopen) beginPanel({ boardTask: task.id, project: task.project });
    panel.classList.toggle("wide", true);
    drawTask(task, pbody, panelCard);
    if (!reopen) showPanel();
  }
  /** Owner 26 Dec: beside a card's chat its page shows the script and the result of its runs. */
  /** Where the rendered page of a branch is; until it has one, the chart of its runs. */
  function branchAddress(task) {
    const version = String(
      task.page || "history:" + (taskRuns(task).at(-1)?.at || ""),
    );
    return {
      version,
      link: placeUrl(
        { ray: RAY, project: task.project, card: task.id },
        { pane: "artifact" },
      ),
      address:
        deliveryUrl +
        "/" +
        task.project +
        (task.page
          ? "/preview/.apetown/branches/"
          : "/preview/.apetown/branch-history/") +
        task.id +
        "/index.html?v=" +
        encodeURIComponent(version),
    };
  }
  /** A branch has exactly one result. Refreshing its header, check or chat must not replace it. */
  function branchBody(task) {
    let body = projectDetails.querySelector(":scope > .branch-body");
    if (body?.dataset.branch !== task.id) {
      body = document.createElement("div");
      body.className = "branch-body";
      body.dataset.branch = task.id;
      projectDetails.replaceChildren(body);
    }
    if (access) return body;
    const target = task.target || "artifact",
      artifact = target === "artifact" ? branchAddress(task) : null;
    const file =
      target.startsWith("document:") &&
      deliveryData.projects
        .find((p) => p.id === task.project)
        ?.previews.find((f) => f.name === target.slice(9));
    const topic = cardTopic(task.id);
    const previous = body.nextElementSibling;
    const key = JSON.stringify([RAY, task.project, target]);
    // A document can change at the end of its agent's turn. Never remount the reader just because a turn started.
    if (
      topic?.busy &&
      previous?.dataset.targetKey === key &&
      !artifact &&
      !file
    )
      return body;
    const version = JSON.stringify([
      key,
      artifact?.link,
      artifact?.version ||
        file?.version ||
        (!/^(remote|service):/.test(target) ? topic?.updatedAt : null),
    ]);
    if (previous?.dataset.version === version) return body;
    const host = document.createElement("div");
    host.dataset.version = version;
    host.dataset.targetKey = key;
    if (previous) previous.replaceWith(host);
    else body.after(host);
    if (artifact) {
      host.className = "branch-artifact";
      host.replaceChildren(
        ...tradNodes(
          <div class="artifact-actions" role="group" aria-label="Artifact">
            {P?.editEnabled ? (
              <button
                type="button"
                class="quiet"
                data-edit-artifact="1"
                aria-haspopup="dialog"
                onClick={() => editBranchArtifact(task)}
              >
                Edit code
              </button>
            ) : null}
            <a
              href={artifact.link}
              target="_blank"
              rel="noopener noreferrer"
              data-open-artifact-page="1"
            >
              Open in new tab <span aria-hidden="true">↗</span>
            </a>
          </div>,
          <iframe
            title={String(task.name || task.text)}
            src={artifact.address}
            sandbox={previewSandbox({ key: OUTCOME_KEY })}
          />,
        ),
      );
    } else
      showTarget(
        host,
        RAY,
        task,
        (ref, line) => void openSourceInPanel(ref, line),
      );
    return body;
  }
  /** The merge status in words. While the branch has something the main branch lacks, pressing it shows the diff. */
  const mergeNode = (task, merge, line = merge?.line) =>
    merge?.ahead || merge?.changed ? (
      <a
        key="merge-diff"
        data-merge={merge.state}
        data-branch-diff="1"
        href={
          "/board/diff?" +
          new URLSearchParams({
            ray: RAY,
            project: task.project,
            card: task.id,
          })
        }
        onClick={(e) => {
          if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
          e.preventDefault();
          openCommitDiff(e.currentTarget);
        }}
      >
        {line}
      </a>
    ) : (
      <span key="merge" data-merge={merge?.state}>
        {line || "Checking merge status…"}
      </span>
    );
  /** How the open branch is merged or not, read again every ten seconds while it is open. */
  const branchMerge = new Map(),
    mergeKey = (task) => [RAY, task.project, task.id].join(":");
  async function loadMerge(task) {
    const key = mergeKey(task),
      kept = branchMerge.get(key),
      // A new branch that went a step on, such as merged, is read again at once.
      step = task.branch?.stage || "";
    if (
      access ||
      kept?.reading ||
      (kept?.step === step && Date.now() - (kept?.at || 0) < 9000) ||
      !cardTopic(task.id)?.branch
    )
      return;
    branchMerge.set(key, { ...kept, reading: true });
    let now;
    try {
      const response = await fetch(
        deliveryUrl +
          "/" +
          task.project +
          "/topics?card=" +
          encodeURIComponent(task.id),
        // Git reads queue behind repository scans. Keep the single request in flight
        // rather than aborting it and repeatedly starting at the back of the queue.
        { cache: "no-store", signal: AbortSignal.timeout(90000) },
      );
      if (!response.ok) throw Error();
      now = (await response.json()).branches[0];
    } catch {
      now = { state: "unknown", line: "Merge status unavailable" };
    }
    branchMerge.set(key, { at: Date.now(), now, step });
    const open = branchOpen() && openTask();
    if (open && mergeKey(open) === key && !projectDetails.hidden)
      drawCheckTab(open);
    // Its window shows the merge status too.
    if (
      open &&
      mergeKey(open) === key &&
      kept?.now?.line !== now.line &&
      !panel.hidden &&
      panelCard?.boardTask === open.id &&
      !panelCard.checking &&
      !panelCard.editing
    )
      inspectBoardTask(open, true);
  }
  setInterval(() => {
    const task = !document.hidden && branchOpen() && openTask();
    if (task) void loadMerge(task);
  }, 10000);
  // A button pressed on the top of a branch is not replaced before the click is done.
  let headPressed = false;
  document.addEventListener(
    "pointerdown",
    (e) => {
      headPressed = !!e.target.closest?.(".branch-head");
    },
    true,
  );
  for (const kind of ["pointerup", "pointercancel"])
    document.addEventListener(
      kind,
      () => {
        if (!headPressed) return;
        setTimeout(() => {
          headPressed = false;
          const task = branchOpen() && openTask();
          if (task && !projectDetails.hidden) drawCheckTab(task);
        }, 50);
      },
      true,
    );
  /** Whether replies changed something in this branch; its page then links to them. */
  const hasChanges = (task) =>
    !!keptReplies.get(task.project + ":" + task.id)?.replies?.length;
  /** Draws the top of a branch again only when something it shows has changed. */
  function drawCheckTab(task) {
    void loadMerge(task);
    if (checkSession?.boardTask !== task.id)
      checkSession = { boardTask: task.id, project: task.project };
    if (checkSession.editing || checkSession.checking) return;
    void readTest(task);
    void loadReplies(task.project, task.id);
    const body = branchBody(task);
    // What this person may do can arrive after the first draw; the buttons that need it are drawn then, also in a menu or
    // window that is already open. Otherwise an open menu stays as it is and the next refresh draws what is new.
    const rights = [!!P?.editEnabled, mayManage(), canTalk()].join(),
      newRights = checkSession.rights !== rights,
      menuOpen = !!body.querySelector(".row-menu[open]");
    if (body.firstElementChild && (headPressed || (menuOpen && !newRights)))
      return;
    const topic = cardTopic(task.id),
      shown = JSON.stringify([
        task.name,
        task.text,
        task.details,
        task.plan,
        task.proves,
        task.target,
        task.script,
        !!task.checking,
        task.branch,
        task.error,
        access ? task.lane : taskLane(task),
        taskRuns(task).at(-1)?.output,
        testWords.get(testKey(task)),
        topic?.branch,
        branchMerge.get(mergeKey(task))?.now,
        rights,
        hasChanges(task),
      ]);
    checkSession.rights = rights;
    if (checkSession.shown !== shown || !body.querySelector(".task-detail")) {
      checkSession.shown = shown;
      drawTask(task, body, checkSession);
      if (menuOpen) rowMenu.open(body.querySelector(".row-menu"));
    }
    if (newRights && !panel.hidden) refreshBoardTaskPanel();
    paintImprove();
  }
  /** Owner 31 Dec: the test stands on the page in plain words. A check from before 27 Dec has none, so the board reads it
   * once when its branch is opened and keeps the words with the check. */
  const testWords = new Map(),
    testKey = (task) => mergeKey(task) + ":" + task.script;
  async function readTest(task) {
    const key = testKey(task);
    if (
      access ||
      !P?.editEnabled ||
      !task.script ||
      task.proves ||
      task.checking ||
      testWords.has(key)
    )
      return;
    testWords.set(key, "reading");
    try {
      const next = await projectAction(
        deliveryUrl + "/" + task.project + "/tasks/" + task.id,
        { explain: true },
      );
      testWords.set(key, "read");
      const kept = deliveryData?.projects
        .find((item) => item.id === task.project)
        ?.tasks.find((item) => item.id === task.id);
      if (kept && kept.script === next.script) kept.proves = next.proves;
    } catch {
      testWords.set(key, "failed");
    }
    const open = branchOpen() && openTask();
    if (open && open.id === task.id && !projectDetails.hidden) {
      if (checkSession) checkSession.shown = "";
      drawCheckTab(open);
    }
  }
  function drawTask(task, root, session) {
    const live = () =>
        root === pbody ? panelCard === session : checkSession === session,
      again = (next) =>
        root === pbody
          ? inspectBoardTask(next, true)
          : drawTask(next, root, session);
    session.signature = cardSignature(task);
    const verdict = task.verdict;
    const project = deliveryData?.projects.find(
      (item) => item.id === task.project,
    );
    const runs = taskRuns(task);
    if (
      !Number.isInteger(session.run) ||
      session.run >= runs.length ||
      session.runCount !== runs.length
    )
      session.run = runs.length - 1;
    session.runCount = runs.length;
    const stateLane = access ? task.lane : taskLane(task);
    // A new branch: its agent writes the goal and the test, then the person confirms them.
    const preparing = task.branch?.stage === "goal";
    const status = preparing
      ? task.branch.asked
        ? "Confirm the goal"
        : "Preparing"
      : !access && task.checking && !verdict
        ? task.script
          ? "Running check"
          : "Writing check"
        : laneTitle(stateLane);
    // Owner 8 Dec ("Workspace checkout / Ran at 636184c - dont need to say that"): the state word alone; the run's age is in
    // its output heading.
    const result = (
      <div key="result" class="task-result">
        <strong
          class={
            stateLane === "passing" || stateLane === "failing"
              ? stateLane
              : undefined
          }
        >
          {status}
        </strong>
      </div>
    );
    const rerun =
      P?.editEnabled && (task.script || (task.error && !task.question)) ? (
        <button
          type="button"
          data-rerun-board-task="1"
          disabled={task.checking ? true : undefined}
        >
          {task.checking ? "Checking…" : task.script ? "Run check" : "Retry"}
        </button>
      ) : null;
    // The check writer could not guess what to measure: its one question and a box for the answer, never a wall of text.
    // Owner 21 Dec: a card never asks the owner a question; a requirement whose meaning is unclear goes to Decisions.
    const needsDetail = null;
    const scriptActions =
      P?.editEnabled && !task.checking && (task.script || !task.branch) ? (
        <span key="actions" class="task-detail-actions">
          {task.script && !task.proves ? (
            <button
              key="explain"
              type="button"
              class="quiet"
              data-explain-check="1"
            >
              In plain words
            </button>
          ) : null}
          {task.script ? (
            <button key="edit" type="button" class="quiet" data-edit-check="1">
              Edit
            </button>
          ) : null}
          <button
            key="regen"
            type="button"
            class="quiet"
            data-regenerate-check="1"
          >
            {task.script ? "Regenerate" : "Write check"}
          </button>
        </span>
      ) : null;
    const run = runs[session.run];
    // Opened from the branch's own page, the window holds only what that page leaves out.
    const beside =
      root === pbody && !access && branchOpen() && openTask()?.id === task.id;
    // Owner 8 Dec: while a check is written the Check column stays in place and says so, so the output column never moves.
    const writingCheck = task.checking && !task.script;
    const scriptColumn =
      task.script || scriptActions || task.checking ? (
        <div key="script" class="check-col">
          <div key="head" class="task-heading">
            <h3 key="h">Check</h3>
            {scriptActions}
          </div>
          {root === pbody && !beside && task.script && task.proves ? (
            <p key="proves" class="check-proves">
              {String(task.proves)}
            </p>
          ) : null}
          {task.script ? (
            <pre
              key="cmd"
              class="check-log"
              tabindex="0"
              data-scroll-key="task-script"
              aria-label="Check command"
            >
              {String(task.script)}
            </pre>
          ) : writingCheck ? (
            <pre key="cmd" class="check-log mute" aria-label="Check command">
              Writing check…
            </pre>
          ) : null}
        </div>
      ) : null;
    const outputLabel = (index) =>
      index === runs.length - 1
        ? "Latest output"
        : "Output of " + plainTime(runs[index].at);
    const outputColumn = run ? (
      <div key="output" class="check-col" data-run-output="1">
        {checkOutputNodes(
          run.output,
          run.exit,
          run.ms,
          outputLabel(session.run),
          undefined,
          run.at,
        )}
      </div>
    ) : null;
    // Owner 27 Dec: the short name heads the page and the requirement's full words are its text.
    const brief = (label, field, value) =>
        inlineBriefNode(
          label,
          field,
          value,
          value,
          P?.editEnabled && !task.checking,
          { "data-brief-task": task.id, "data-brief-project": task.project },
        ),
      words = brief("Edit task", "title", task.text);
    const merge = branchMerge.get(mergeKey(task))?.now,
      columns = (
        root === pbody
          ? [scriptColumn, outputColumn]
          : [outputColumn, scriptColumn]
      ).filter(Boolean);
    // What the check is and what it found.
    const evidence = [
      columns.length ? (
        <div key="grid" class="check-grid">
          {columns}
        </div>
      ) : null,
      runs.length > 1 ? <h3 key="runs-title">Runs</h3> : null,
      runs.length > 1 ? (
        <div key="runs" class="check-runs">
          {runRowNodes(runs, session.run)}
        </div>
      ) : null,
    ].filter(Boolean);
    const title = (
        <h2 key="title">
          {task.name ? brief("Edit name", "name", task.name) : words}
        </h2>
      ),
      purpose = [
        task.name ? (
          <p key="words" class="task-words">
            {words}
          </p>
        ) : null,
        task.details ? (
          <p key="details" class="task-details">
            {String(task.details)}
          </p>
        ) : null,
      ].filter(Boolean),
      plan =
        stateLane === "unbuilt" && task.plan ? (
          <p key="plan" class="check-proves">
            <strong>How it will be tested </strong>
            {String(task.plan)}
          </p>
        ) : null,
      copy = (
        <button key="copy" type="button" class="quiet" data-copy-task-ref="1">
          Copy reference
        </button>
      ),
      failure = (
        <output
          key="error"
          class={
            "delivery-error task-error-line" +
            (stateLane === "unknown" ? " not-known" : "")
          }
          role="status"
        >
          {stateLane === "unknown" && !task.checking && !preparing
            ? taskWord(task)
            : root !== pbody && stateLane === "failing"
              ? failureLine(task.error || runs.at(-1)?.output || "")
              : errorLine(task.error)}
        </output>
      );
    const worktree = cardTopic(task.id)?.branch;
    if (root === pbody)
      replaceScrollNodes(
        root,
        <div class="pcard task-detail">
          {project && !beside ? (
            <p key="project" class="mute">
              {String(project.title)}
            </p>
          ) : null}
          {beside ? (
            <h2 key="title">{String(task.name || task.text)}</h2>
          ) : (
            title
          )}
          {beside ? null : purpose}
          {beside ? null : plan}
          {result}
          <div key="rerun" class="task-detail-actions">
            {rerun}
            {canTalk() && !beside ? (
              <button type="button" data-discuss-card="1">
                {cardTopicLabel(cardTopic(task.id))}
              </button>
            ) : null}
            {beside ? null : copy}
          </div>
          {failure}
          {needsDetail}
          {evidence}
          {beside && worktree ? (
            <p key="worktree" class="mute window-worktree">
              <span>Worktree</span>{" "}
              <strong key="merge">{mergeNode(task, merge)}</strong>{" "}
              <code data-no-translate="">{worktree}</code>
            </p>
          ) : null}
        </div>,
      );
    else {
      const reading = testWords.get(testKey(task)),
        test =
          (task.script && task.proves) ||
          task.plan ||
          (preparing
            ? "The agent is writing the test…"
            : reading === "reading"
              ? "Reading the check…"
              : task.checking
                ? "Writing check…"
                : task.script
                  ? "This check has no description yet."
                  : "No check yet.");
      // Owner 31 Dec: a clear structure without bloat. Above the artifact stand the goal under the branch's name and the
      // test under it; the script and the run history open in a window.
      replaceScrollNodes(
        root,
        <div class="pcard task-detail branch-head">
          <div key="top" class="branch-row">
            {title}
            {result}
            {worktree ? (
              <small
                key="worktree"
                class="mute branch-worktree"
                title={[merge?.line, worktree].filter(Boolean).join(" · ")}
              >
                {mergeNode(task, merge, merge?.line?.split(";")[0])}
              </small>
            ) : null}
            <span key="actions" class="branch-actions">
              {improveNodes()}
              <details key="menu" class="row-menu">
                <summary
                  aria-label={
                    "Actions for " + String(task.name || task.text).slice(0, 80)
                  }
                >
                  ⋯
                </summary>
                <div>
                  {copy}
                  {!access && P?.editEnabled ? (
                    <button
                      type="button"
                      key="target"
                      data-choose-target="1"
                      onClick={() => {
                        const url = deliveryUrl + "/" + task.project;
                        void chooseTarget(url, task, async (target) => {
                          await projectAction(url + "/tasks/" + task.id, {
                            target,
                          });
                          await deliveryLoading;
                          await loadDeliveryBoard();
                        });
                      }}
                    >
                      Branch responsibility
                    </button>
                  ) : null}
                  {access ? null : (
                    <a
                      key="tab"
                      href={
                        task.target && task.target !== "artifact"
                          ? "/board/p/" +
                            encodeURIComponent(RAY) +
                            "?" +
                            new URLSearchParams({
                              project: task.project,
                              card: task.id,
                            })
                          : branchAddress(task).address
                      }
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      Open in new tab
                    </a>
                  )}
                  {mayManage() ? (
                    <button key="archive" type="button" data-archive-branch="1">
                      Archive
                    </button>
                  ) : null}
                  {mayManage() ? (
                    <button key="delete" type="button" data-delete-branch="1">
                      Delete
                    </button>
                  ) : null}
                </div>
              </details>
            </span>
          </div>
          {purpose.length ? (
            <div
              key="purpose"
              class={"branch-purpose" + (session.whole ? " whole" : "")}
            >
              {purpose}
            </div>
          ) : null}
          {purpose.length ? (
            <button
              key="whole"
              type="button"
              class="branch-whole"
              data-branch-whole="1"
              hidden
            >
              {session.whole ? "Show less" : "Show all"}
            </button>
          ) : null}
          <p key="test" class="branch-test">
            <strong key="label">Test</strong>{" "}
            <span key="words" data-branch-test="">
              {String(test)}
            </span>{" "}
            {preparing ? null : (
              <button
                key="open"
                type="button"
                class="branch-whole"
                data-open-check="1"
                aria-haspopup="dialog"
              >
                Script and runs
              </button>
            )}
            {hasChanges(task) ? (
              <button
                key="changed"
                type="button"
                class="branch-whole"
                data-open-list="changed"
                aria-haspopup="dialog"
              >
                What changed
              </button>
            ) : null}
          </p>
          {failure}
        </div>,
      );
      root
        .querySelector("[data-open-check]")
        ?.addEventListener("click", () => inspectBoardTask(openTask() || task));
      // Show all only when the purpose overflows its collapsed height.
      const text = root.querySelector(".branch-purpose"),
        whole = root.querySelector("[data-branch-whole]");
      if (text && whole) {
        new ResizeObserver(() => {
          whole.hidden =
            !session.whole && text.scrollHeight <= text.clientHeight + 2;
        }).observe(text);
        whole.addEventListener("click", () => {
          session.whole = !session.whole;
          text.classList.toggle("whole", session.whole);
          whole.textContent = session.whole ? "Show less" : "Show all";
        });
      }
    }
    root
      .querySelector("[data-discuss-card]")
      ?.addEventListener("click", (e) => {
        void discussCard(e.currentTarget, task.id, task.project);
      });
    highlightBash(root.querySelector('[data-scroll-key="task-script"]'));
    root
      .querySelector("[data-copy-task-ref]")
      ?.addEventListener("click", (e) => {
        void copyCardReference(
          e.currentTarget,
          cardReference(task.id, task.text),
        );
      });
    for (const action of ["archive", "delete"])
      root
        .querySelector(`[data-${action}-branch]`)
        ?.addEventListener("click", async (e) => {
          const button = e.currentTarget;
          if (!confirmBranchChange(task, action)) return;
          button.disabled = true;
          try {
            await changeBranch(task.project, task.id, action);
          } catch (error) {
            button.disabled = false;
            if (live())
              root.querySelector("output.task-error-line").textContent =
                error.message;
          }
        });
    for (const row of root.querySelectorAll("[data-run-index]"))
      row.addEventListener("click", () => {
        session.run = Number(row.dataset.runIndex);
        const chosen = runs[session.run],
          column = root.querySelector("[data-run-output]");
        if (column)
          column.replaceChildren(
            ...tradNodes(
              ...checkOutputNodes(
                chosen.output,
                chosen.exit,
                chosen.ms,
                outputLabel(session.run),
                undefined,
                chosen.at,
              ),
            ),
          );
        for (const other of root.querySelectorAll("[data-run-index]"))
          other.setAttribute("aria-pressed", String(other === row));
      });
    root
      .querySelector("[data-task-detail]")
      ?.addEventListener("submit", async (e) => {
        e.preventDefault();
        const form = e.currentTarget,
          detail = form.elements.detail.value.trim();
        if (!detail) return;
        for (const control of form.elements) control.disabled = true;
        form.querySelector("[type=submit]").textContent = "Writing check…";
        try {
          const next = await projectAction(
            deliveryUrl + "/" + task.project + "/tasks/" + task.id,
            { detail },
          );
          writingChecks.add(task.id);
          setTimeout(() => writingChecks.delete(task.id), 6000);
          if (live()) again(next, true);
          void loadDeliveryBoard();
        } catch (error) {
          if (live()) root.querySelector("output").textContent = error.message;
          for (const control of form.elements) control.disabled = false;
          form.querySelector("[type=submit]").textContent = "Add detail";
        }
      });
    root
      .querySelector("[data-explain-check]")
      ?.addEventListener("click", async (e) => {
        const button = e.currentTarget;
        button.disabled = true;
        button.textContent = "Reading the check…";
        try {
          const next = await projectAction(
            deliveryUrl + "/" + task.project + "/tasks/" + task.id,
            { explain: true },
          );
          if (live()) again(next);
          void loadDeliveryBoard();
        } catch (error) {
          if (!live()) return;
          root.querySelector("output").textContent = error.message;
          button.disabled = false;
          button.textContent = "In plain words";
        }
      });
    root.querySelector("[data-edit-check]")?.addEventListener("click", () => {
      session.editing = true;
      const pre = root.querySelector('[data-scroll-key="task-script"]');
      pre.closest(".check-grid")?.classList.add("editing");
      const form = document.createElement("form");
      form.className = "task-edit";
      form.replaceChildren(
        ...tradNodes(
          <textarea
            key="box"
            name="script"
            rows="3"
            maxlength="24000"
            required={true}
            aria-label="Check command"
            spellcheck="false"
            class="check-editor"
          />,
          <div key="actions" class="task-detail-actions">
            <button key="save" type="submit">
              Save and run
            </button>
            <button key="cancel" type="button" class="quiet" data-cancel="1">
              Cancel
            </button>
          </div>,
        ),
      );
      pre.replaceWith(form);
      root.querySelector("[data-edit-check]").parentElement.hidden = true;
      form.elements.script.value = task.script;
      form.elements.script.rows = Math.min(
        16,
        Math.max(3, task.script.split(String.fromCharCode(10)).length + 1),
      );
      bashEditor(form.elements.script);
      form.elements.script.focus();
      form.querySelector("[data-cancel]").onclick = () => {
        session.editing = false;
        again(task, true);
      };
      form.onsubmit = async (e) => {
        e.preventDefault();
        const script = form.elements.script.value;
        for (const control of form.elements) control.disabled = true;
        form.querySelector("[type=submit]").textContent = "Running…";
        try {
          const next = await projectAction(
            deliveryUrl + "/" + task.project + "/tasks/" + task.id,
            { script },
          );
          session.editing = false;
          if (live()) again(next, true);
          void loadDeliveryBoard();
        } catch (error) {
          if (live()) root.querySelector("output").textContent = error.message;
          for (const control of form.elements) control.disabled = false;
          form.querySelector("[type=submit]").textContent = "Save and run";
        }
      };
    });
    root
      .querySelector("[data-regenerate-check]")
      ?.addEventListener("click", async (e) => {
        const button = e.currentTarget;
        button.disabled = true;
        button.textContent = "Writing check…";
        try {
          const next = await projectAction(
            deliveryUrl + "/" + task.project + "/tasks/" + task.id,
            { regenerate: true },
          );
          writingChecks.add(task.id);
          setTimeout(() => writingChecks.delete(task.id), 6000);
          if (live()) again(next, true);
          void loadDeliveryBoard();
        } catch (error) {
          button.disabled = false;
          button.textContent = "Regenerate";
          if (live()) root.querySelector("output").textContent = error.message;
        }
      });
    for (const link of root.querySelectorAll("[data-verification-commit]"))
      link.addEventListener("click", (e) => {
        if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
        e.preventDefault();
        openCommitDiff(e.currentTarget);
      });
    const button = root.querySelector("[data-rerun-board-task]");
    // While the check runs, its own button and the check's Edit and Regenerate are disabled (owner 8 Dec).
    const checkControls = () => [
      button,
      ...root.querySelectorAll("[data-edit-check],[data-regenerate-check]"),
    ];
    if (button)
      button.onclick = async () => {
        session.checking = true;
        for (const control of checkControls()) control.disabled = true;
        button.textContent = "Checking…";
        try {
          const next = await projectAction(
            deliveryUrl + "/" + task.project + "/tasks/" + task.id,
            task.script ? {} : { prepare: true },
          );
          if (live()) again(next, true);
          void loadDeliveryBoard();
        } catch (error) {
          for (const control of checkControls()) control.disabled = false;
          button.textContent = task.script ? "Run check" : "Retry";
          if (live()) root.querySelector("output").textContent = error.message;
        } finally {
          session.checking = false;
        }
      };
  }
  rpm.addEventListener("click", (e) => {
    if (TASK_BOARD) return;
    // A document preview opens the document when clicked (no separate Read button); its own links still work.
    // The card's ⋯ menu: its buttons act, the rest of the menu never opens the card.
    const menuButton = e.target.closest("[data-card-action]");
    if (menuButton) {
      e.stopPropagation();
      void cardAction(menuButton);
      return;
    }
    if (e.target.closest(".card-menu")) return;
    const control =
      e.target.closest("button,.board-task-card") ||
      (!e.target.closest("a") && e.target.closest("[data-document-preview]"));
    if (!control) return;
    const { taskId, taskProject } = control.dataset;
    if (control.hasAttribute("data-refresh-preview")) {
      refreshPreviewFrame(control);
      return;
    }
    if (control.dataset.openSummary) {
      openSummaryReader(control.dataset.openSummary);
      return;
    }
    if (
      control.hasAttribute("data-open-delivery-document") ||
      control.hasAttribute("data-document-preview")
    ) {
      const project = deliveryData?.projects.find(
        (item) => item.id === selectedProject,
      );
      const preview = project && projectPreview(project);
      if (preview) void openRecordDocument(sidebarRef(preview, project));
    } else if (taskId) {
      const task = deliveryData?.projects
        .find((project) => project.id === taskProject)
        ?.tasks.find((item) => item.id === taskId);
      if (task && access) inspectBoardTask(task);
      else if (task)
        openPlace(
          { ray: RAY, project: task.project, card: task.id },
          { pane: "check" },
        );
    }
  });

  // Each lane scrolls on its own (owner 7 Dec); a refresh replaces a lane's list, so its scroll position is put back.
  {
    const laneScroll = new Map(),
      laneKey = (list) =>
        list.closest(".delivery-project")?.id +
        (list.closest(".task-inbox")
          ? " inbox"
          : " " + list.closest(".task-lane")?.classList[1]);
    rpm.addEventListener(
      "scroll",
      (e) => {
        if (e.target.matches?.(".task-items"))
          laneScroll.set(laneKey(e.target), e.target.scrollTop);
      },
      true,
    );
    new MutationObserver(() => {
      for (const list of rpm.querySelectorAll(".task-items")) {
        const top = laneScroll.get(laneKey(list));
        if (top && list.scrollTop !== top) list.scrollTop = top;
      }
    }).observe(rpm, { childList: true, subtree: true });
  }

  const detailTabs = document.getElementById("project-detail-tabs");
  const projectDetails = document.getElementById("project-details");
  const detailsHome = document.createComment("project details"),
    discussButton = document.createElement("button"),
    listVeil = document.createElement("div"),
    listWindow = document.createElement("section"),
    listBody = document.createElement("div");
  {
    const head = document.createElement("header"),
      close = document.createElement("button");
    listVeil.id = "list-veil";
    listWindow.id = "list-window";
    listWindow.setAttribute("role", "dialog");
    listWindow.setAttribute("aria-modal", "true");
    listVeil.hidden = listWindow.hidden = true;
    close.type = "button";
    close.className = "close";
    close.textContent = "×";
    close.setAttribute("aria-label", "Close");
    close.onclick = listVeil.onclick = () => closeList();
    head.append(document.createElement("h2"), close);
    listBody.className = "project-details";
    listBody.hidden = true;
    watchChanges(listBody);
    listWindow.append(head, listBody);
    projectDetails?.before(detailsHome);
    workspaceLayout.append(listVeil, listWindow);
    // Discuss puts what the window shows in the page's place, so the chat stands beside it; closing gives the page back.
    const placeBeside = () => {
      if (!document.body.classList.contains("beside")) return;
      const area = (
        projectDetails.hidden || listKind ? rpm.parentElement : projectDetails
      ).getBoundingClientRect();
      for (const side of ["left", "top", "width"])
        panel.style.setProperty("--beside-" + side, area[side] + "px");
    };
    const mention = () => {
      const title = pbody.querySelector("h2")?.textContent.trim();
      if (title && !chatBox.value.trim()) {
        chatBox.value = "About " + title + ": ";
        chatText.dispatchEvent(new Event("input", { bubbles: true }));
      }
      return () => chatBox.focus();
    };
    discussButton.type = "button";
    discussButton.id = "pdiscuss";
    discussButton.textContent = "Discuss";
    discussButton.onclick = () => {
      if (ONE_CHAT) {
        const title = pbody.querySelector("h2")?.textContent.trim();
        return tellPersonal({ text: title ? "About " + title + ": " : "" });
      }
      const write = mention();
      if (wideLayout.matches) {
        document.body.classList.add("beside");
        placeBeside();
        write();
        return;
      }
      window.addEventListener(
        "popstate",
        () =>
          setTimeout(() => {
            closeList();
            showProjectDetails("chat");
            write();
          }),
        { once: true },
      );
      closePanel();
    };
    document.getElementById("pclose").after(discussButton, expandButton);
    const watch = new ResizeObserver(placeBeside);
    for (const area of [rpm.parentElement, projectDetails]) watch.observe(area);
    listWindow.addEventListener("click", (e) => {
      const one = e.target.closest("[data-any-decision]"),
        all = e.target.closest("[data-any-all]");
      if (one) void openDecision(one.dataset.ray, one.dataset.anyDecision);
      else if (all) {
        openPlace(
          { ray: all.dataset.anyAll, project: "", card: "" },
          { pane: "overview" },
        );
        openList("decisions");
      }
    });
    // Escape closes what lies on top: a document or decision opened from the list first, then the list.
    window.addEventListener(
      "keydown",
      (e) => {
        if (
          e.key !== "Escape" ||
          !listKind ||
          !panel.hidden ||
          document.querySelector("dialog[open]")
        )
          return;
        e.preventDefault();
        e.stopPropagation();
        closeList();
      },
      true,
    );
  }
  const uploadsHost = Object.assign(document.createElement("section"), {
    className: "uploads",
  });
  // What the Files and Services tabs hold, read when a workspace opens.
  let uploads = null,
    uploadsFailed = false,
    uploadsLoading = false,
    uploadsCheckedAt = 0,
    publicApps = [],
    boardServices = null,
    boardServicesError = "",
    serverServices = [],
    serverError = "",
    servicesLoading = false,
    servicesCheckedAt = 0;
  let projectDetail =
      !history.state?.pane || history.state.pane === "overview"
        ? "chat"
        : history.state.pane,
    checkSession = null;
  const detailCache = new Map();
  const detailRequests = new Map();
  const documentPreviews = new Map();
  async function inspectArtifact(id) {
    const project = deliveryData?.projects.find((p) =>
      p.artifacts.some((a) => a.id === id),
    );
    const artifact = project?.artifacts.find((a) => a.id === id);
    if (!artifact) return;
    if (
      artifact.kind === "note" ||
      /\.(md|markdown|txt|csv)$/i.test(artifact.filename || "")
    ) {
      return openSourceInPanel("artifact:" + project.id + "/" + artifact.id);
    }
    const panelKey = { artifact: id };
    beginPanel(panelKey);
    const card = document.createElement("div");
    card.className = "pcard";
    const title = document.createElement("h2");
    title.textContent = artifact.title;
    card.append(title);
    pbody.replaceChildren(card);
    showPanel();
    const url = deliveryUrl + "/" + project.id + "/artifacts/" + artifact.id;
    if (/\.(png|jpe?g|gif|webp)$/i.test(artifact.filename)) {
      const image = document.createElement("img");
      image.className = "delivery-artifact-image";
      image.alt = artifact.title;
      image.src = url;
      card.append(image);
    } else {
      const content = document.createElement("div");
      content.className = "msg delivery-artifact-note";
      content.textContent = "Loading…";
      card.append(content);
      try {
        const response = await fetch(url);
        if (!response.ok) throw Error("Could not open this file.");
        const text = await response.text();
        if (panelCard === panelKey && /\.md$/i.test(artifact.filename)) {
          content.classList.add("board-document");
          await renderProjectMarkdown(content, text);
        } else if (panelCard === panelKey)
          content.replaceChildren(
            Object.assign(document.createElement("pre"), { textContent: text }),
          );
      } catch (error) {
        content.textContent = error.message;
      }
    }
    if (panelCard !== panelKey) return;
    const download = document.createElement("a");
    download.href = url;
    download.download = artifact.filename;
    download.textContent = "Download " + artifact.filename;
    card.append(download);
  }
  function projectDecisions(project) {
    const known = new Set((deliveryData?.projects || []).map((p) => p.id));
    return (P?.decisionInbox || []).filter((item) => {
      const owner = item.decision?.project || item.card?.result;
      return project.id
        ? owner === project.id
        : !!item.decision && !known.has(owner);
    });
  }
  // What a waiting decision asks, so the list says more than its title.
  function decisionAsks({ decision }) {
    const questions = decision?.questions || [],
      text = decision?.question || questions[0]?.question || "";
    return (
      (questions.length > 1 ? questions.length + " questions · " : "") +
      plainText(String(text).split(String.fromCharCode(10)).join(" "))
    );
  }
  // A decision's ID starts with the UTC time it was asked.
  function decisionDay(item) {
    const t = /^d-([0-9]{4})([0-9]{2})([0-9]{2})T([0-9]{2})([0-9]{2})/.exec(
      item.id,
    );
    return t ? shortDate(Date.UTC(+t[1], t[2] - 1, +t[3], +t[4], +t[5])) : "";
  }
  function decisionChoice({ answer, decision }) {
    if (answer?.key === "dismissed") return "Dismissed";
    const label = (options, key) =>
      options?.find((option) => option.key === key)?.label;
    return (
      label(decision?.options, answer?.key) ||
      (answer?.answers
        ? (decision?.questions || [])
            .map((question) => {
              const value = answer.answers[question.key];
              return label(question.options, value?.key) || value?.note;
            })
            .filter(Boolean)
            .join(" · ")
        : answer?.note) ||
      "Answered"
    );
  }
  function projectDecisionsNodes(project) {
    const row = (item) => {
      const open = decisionOpen(item),
        taken = open && choiceTaken(item.decision),
        labels = taken ? takenLabels(item.decision) : [];
      return (
        <div class="decision-entry">
          <button
            type="button"
            class="decision-row"
            data-project-decision={item.id}
          >
            <span class="decision-title">
              {String(item.decision?.title || "Unavailable decision")}
            </span>
            <small>{decisionDay(item)}</small>
            <span
              class="decision-choice"
              data-pending={open && !taken ? "1" : undefined}
            >
              {labels.length
                ? "Taken: " + labels.join(" · ")
                : open
                  ? decisionAsks(item)
                  : String(decisionChoice(item))}
            </span>
          </button>
          {P?.editEnabled && open && !item.answer ? (
            <button
              type="button"
              class="quiet"
              data-project-share={item.id}
              aria-label={"Share " + item.decision.title}
            >
              Share
            </button>
          ) : null}
          {P?.decisionEnabled !== false &&
          item.decision &&
          item.answer &&
          !open ? (
            <button
              type="button"
              class="quiet"
              data-project-change={item.id}
              aria-label={"Change answer: " + item.decision.title}
            >
              Change answer
            </button>
          ) : null}
        </div>
      );
    };
    const all = [...projectDecisions(project)].sort((a, b) =>
      String(b.id).localeCompare(String(a.id)),
    );
    // Owner 26 Dec: choices an agent already took stood level with questions that need an answer.
    const sections = [
      ["Waiting for you", "waiting", all.filter(decisionWaits)],
      [
        "Choices already taken",
        "taken",
        all.filter((item) => decisionOpen(item) && !decisionWaits(item)),
      ],
      ["Answered", "answered", all.filter((item) => !decisionOpen(item))],
    ].filter(([, , items]) => items.length);
    return sections.flatMap(([title, kind, items]) => [
      paneHeading(title, items),
      <div class="project-records" data-decisions={kind}>
        {items.map(row)}
      </div>,
    ]);
  }
  /** A section of a tab: its name and how many rows it has. */
  function paneHeading(title, items) {
    return (
      <h3 class="pane-heading">
        {title} <small>{items.length}</small>
      </h3>
    );
  }
  /** The bar above documents: find, sort and, on a project, Add note. */
  function documentsBar(listed, action) {
    const sortable =
      listed.length > 1 && listed.some((doc) => doc.size != null || doc.mtime);
    if (!sortable && !action) return null;
    return (
      <div class="pane-bar">
        {listed.length > 4 ? (
          <input
            type="search"
            class="pane-find"
            aria-label="Find a document"
            placeholder="Find a document"
          />
        ) : null}
        {sortable ? (
          <div class="library-tools" role="group" aria-label="Sort documents">
            {["date", "size"].map((key) => (
              <button
                type="button"
                data-docs-sort={key}
                aria-pressed={String(docsSort === key)}
              >
                {key === "date" ? "Newest" : "Largest"}
              </button>
            ))}
          </div>
        ) : null}
        {action}
      </div>
    );
  }
  function projectDocuments(project) {
    if (!project.id) return workspaceDocuments();
    if (access)
      return project.files.map((name) => ({
        key: "repo:" + name,
        name,
        title: name,
      }));
    const documents = previewOptions(project).filter(
      (file) => /\.(md|markdown|txt|csv)$/i.test(file.name) && !file.repeat,
    );
    for (const note of project.artifacts
      .filter((artifact) => artifact.kind === "note")
      .reverse()) {
      documents.push({
        key: "note:" + note.id,
        title: note.title,
        name: "note.md",
        text: note.text,
        size: new Blob([note.text]).size,
        mtime: Date.parse(note.createdAt) || undefined,
      });
    }
    const cards =
      P?.results?.find((result) => result.id === project.id)?.cards || [];
    for (const card of cards)
      for (const proof of card.proofLinks || []) {
        const relative = new URL(proof.href, location.href).searchParams.get(
          "path",
        );
        if (!relative || documents.some((doc) => doc.name === relative))
          continue;
        documents.push({
          key: "doc:" + relative,
          title: relative.split("/").at(-1),
          name: relative,
          href: API + "/doc?path=" + encodeURIComponent(relative),
        });
      }
    return documents;
  }
  function projectDetailActionNode(kind, title) {
    return P?.editEnabled ? (
      <div class="project-detail-actions">
        <button type="button" data-project-create={kind}>
          {title}
        </button>
      </div>
    ) : null;
  }
  function projectDocumentsNodes(project) {
    // Owner 13 Dec: the project's Documents tab sorts like the workspace list (same remembered choice) and shows date and size.
    const listed = projectDocuments(project);
    const documents = [...listed].sort(
      docsSort === "size"
        ? (a, b) => (b.size || 0) - (a.size || 0)
        : (a, b) => (b.mtime || 0) - (a.mtime || 0),
    );
    const files = project.artifacts.filter(
      (item) =>
        item.kind !== "note" &&
        !documents.some((doc) => doc.name === item.source),
    );
    const meta = (doc) =>
      [
        doc.mtime ? shortDate(doc.mtime) : "",
        doc.size != null ? docSizeText(doc.size) : "",
      ]
        .filter(Boolean)
        .join(" · ");
    const rows = documents.map((doc) => (
      <button
        type="button"
        class="project-document-row"
        data-project-document={doc.key}
        title={String(doc.name || "")}
        data-document-source={String(doc.href ?? "")}
      >
        <strong>{String(documentTitle(doc))}</strong>
        {meta(doc) ? <time>{meta(doc)}</time> : null}
        <span class="project-document-excerpt">
          {doc.text === undefined ? "" : documentSummary(doc.text)}
        </span>
      </button>
    ));
    return [
      documentsBar(listed, projectDetailActionNode("note", "Add note")),
      ...rows,
      files.length ? (
        <ul class="delivery-artifacts">
          {files.map((file) => artifactNode(project, file))}
        </ul>
      ) : null,
      !documents.length && !files.length ? (
        <p class="mute">No documents yet.</p>
      ) : null,
    ];
  }
  // A document row is titled by its own H1, else its file name without folders or extension (never a path).
  function documentTitle(doc) {
    const h1 = doc.text
      ?.split(String.fromCharCode(10))
      .find((line) => /^#\s+\S/.test(line));
    return h1
      ? h1.replace(/^#\s+/, "").trim()
      : String(doc.title || doc.name || "")
          .split("/")
          .at(-1)
          .replace(/\.(md|txt|csv)$/i, "");
  }
  async function readSidebarDocument(doc) {
    if (doc.text !== undefined) return { text: doc.text };
    const response = await fetch(doc.href, {
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) throw Error("Could not open this file.");
    const text = await response.text();
    if (!doc.key.startsWith("doc:")) return { text };
    const html = new DOMParser().parseFromString(text, "text/html");
    const parts = JSON.parse(html.getElementById("doc-data").textContent);
    return { text: parts[0]?.text || "", parts };
  }
  function loadSidebarDocuments(project, root = projectDetails) {
    const documents = projectDocuments(project);
    for (const row of root.querySelectorAll("[data-project-document]")) {
      if (row.dataset.loaded) continue;
      row.dataset.loaded = "1";
      const doc = documents.find(
        (item) => item.key === row.dataset.projectDocument,
      );
      if (!doc || doc.text !== undefined) continue;
      if (!documentPreviews.has(doc.href)) {
        if (documentPreviews.size >= 100)
          documentPreviews.delete(documentPreviews.keys().next().value);
        documentPreviews.set(
          doc.href,
          readSidebarDocument(doc)
            .then(({ text }) => ({
              title: documentTitle({ ...doc, text }),
              text: documentSummary(text),
            }))
            .catch(() => {
              documentPreviews.delete(doc.href);
              return null;
            }),
        );
      }
      void documentPreviews.get(doc.href).then((preview) => {
        if (!preview) return;
        // The row takes the document's own H1 once its text has loaded.
        row.querySelector("strong").textContent = preview.title;
        row.querySelector(".project-document-excerpt").textContent =
          preview.text;
        if (docsFind) filterDocuments();
      });
    }
  }
  function sidebarRef(doc, project) {
    if (doc.key.startsWith("doc:")) return doc.key;
    if (doc.source) return doc.source;
    return doc.repository || doc.key.startsWith("repo:")
      ? "repo:" + project.id + "/" + doc.name
      : "artifact:" + project.id + "/" + doc.key.split(":")[1];
  }
  function openRecordDocument(ref) {
    return ref.startsWith("doc:")
      ? openDocument(ref.slice(4))
      : openSourceInPanel(ref);
  }
  function documentReference(ref) {
    const url = new URL("/board/p/" + encodeURIComponent(RAY), location.origin);
    url.searchParams.set("doc", ref);
    if (TASK_BOARD) url.searchParams.set("tasks", "1");
    return url;
  }
  function openChatLink(event, link) {
    const target = boardDecision(new URL(link.href), new URL(location.href));
    if (!target) {
      // Owner 28 Dec: a workspace, project, card, topic or Result of this board opens in this page, as the tree opens it.
      if (!openChatDocument(event, link) && openBoardLink(link.href, "", true))
        event.preventDefault();
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    void openDecision(target.ray, target.id, false, false, true);
  }
  function openChatDocument(event, link) {
    // Owner 10 Dec: a reply's link to a file of the project (docs/launch.md) opens in the document window, not a new tab.
    const raw = link.getAttribute("href") || "",
      bare = raw.split("#")[0].split("?")[0],
      lower = bare.toLowerCase();
    if (
      bare &&
      !raw.includes(":") &&
      !raw.startsWith("/") &&
      !bare.startsWith("..") &&
      selectedProject &&
      [".md", ".markdown", ".txt", ".csv"].some((end) => lower.endsWith(end))
    ) {
      event.preventDefault();
      void openSourceInPanel(
        "repo:" +
          selectedProject +
          "/" +
          (bare.startsWith("./") ? bare.slice(2) : bare),
      );
      return true;
    }
    const url = new URL(link.href, location.href);
    const local = (host) => ["localhost", "127.0.0.1", "[::1]"].includes(host);
    if (
      url.origin !== location.origin &&
      !(
        local(url.hostname) &&
        local(location.hostname) &&
        ["http:", "https:"].includes(url.protocol)
      )
    )
      return false;
    const m =
      /^\/api\/rays\/([^/]+)\/projects\/([a-z0-9-]+)\/preview\/(.+)$/.exec(
        url.pathname,
      );
    if (m && m[1] === encodeURIComponent(RAY)) {
      let name;
      try {
        name = decodeURIComponent(m[3]);
      } catch {
        return false;
      }
      if (!/\.(md|markdown|txt|csv)$/i.test(name)) return false;
      const project = deliveryData?.projects.find((item) => item.id === m[2]);
      const source = project?.previews.find(
        (file) => file.name === name,
      )?.source;
      event.preventDefault();
      void openSourceInPanel(source || "repo:" + m[2] + "/" + name);
      return true;
    }
    if (
      (url.pathname === "/board/doc" || url.pathname === API + "/doc") &&
      url.searchParams.get("path")?.startsWith(RAY + "/")
    ) {
      event.preventDefault();
      void openDocument(url.searchParams.get("path"));
      return true;
    }
    const ref = url.searchParams.get("doc");
    if (url.pathname === "/board/p/" + encodeURIComponent(RAY) && ref) {
      event.preventDefault();
      if (ref.startsWith("doc:")) void openDocument(ref.slice(4));
      else void openSourceInPanel(ref);
      return true;
    }
    return false;
  }
  function addDocumentControls(
    session,
    area,
    ref,
    reopen,
    {
      parts = [],
      edit = false,
      change = null,
      line = 0,
      removable = parts.map((part) => part.ref),
    } = {},
  ) {
    if (panelCard !== session) return;
    const heading = pbody.querySelector(".pcard h2");
    if (!heading) return;
    mountDocumentTabs({
      heading,
      documentBody: area,
      workspace: RAY,
      parts,
      edit,
      change,
      line,
      editable: parts.length > 0 && mayEditDocuments(),
      isOpen: () => panelCard === session,
      setEditing: (editing) => {
        session.editing = editing;
      },
      copyReference: (button) =>
        void copyDocumentReference(documentReference(ref).href, button),
      reference: documentReference,
      openSource: (source) => void openSourceInPanel(source, 0, true),
      openLinked: (source, line) => void openSourceInPanel(source, line),
      async saveSource(url, change) {
        await projectAction(url, change);
        session.editing = false;
        documentPreviews.clear();
        if (panelCard === session) await reopen();
        void loadDeliveryBoard();
      },
      removable: mayEditDocuments() ? removable : [],
      async remove(url, change) {
        await projectAction(url, change);
        session.editing = false;
        if (panelCard === session) {
          // Its unsaved words went with it, so closing does not ask about them.
          const text = pbody.querySelector(".document-edit textarea");
          if (text) text.defaultValue = text.value;
          closePanel();
        }
        await documentGone();
      },
    });
  }
  /** A document opened by its address is drawn before the board's data says who may edit; a teammate only reads. */
  function mayEditDocuments() {
    return P ? P.editEnabled !== false : !window.__arpehMe?.guest;
  }
  /** A deleted document leaves every list at once. A list already being read may still name it, so it is read again. */
  async function documentGone() {
    documentPreviews.clear();
    await deliveryLoading;
    void loadDeliveryBoard();
    void loadDocs();
    if (tree) void loadTree().catch(() => {});
  }
  function editBranchArtifact(task) {
    if (!P?.editEnabled || !dropsEdits()) return;
    const session = { artifactCard: task.id };
    beginPanel(session);
    panel.classList.add("wide");
    panelRender(
      <div class="pcard summary-reader artifact-editor">
        <h2>Edit code · {task.name || "Artifact"}</h2>
        <div data-artifact-editor="1" />
      </div>,
    );
    showPanel();
    void openSummaryEditor(
      task.project,
      session,
      pbody.querySelector("[data-artifact-editor]"),
      closePanel,
    );
  }
  async function openSummaryEditor(projectId, session, area, showPreview) {
    if (!P?.editEnabled) return;
    const card = session.artifactCard;
    const url =
      deliveryUrl +
      "/" +
      encodeURIComponent(projectId) +
      "/summary" +
      (card ? "/" + encodeURIComponent(card) : "");
    tradRender(<p class="mute">Loading source…</p>, area);
    try {
      const read = async (source) => {
        const response = await fetch(
          card ? url : url + "?" + new URLSearchParams({ source }),
          { cache: "no-store" },
        );
        const page = await response.json();
        if (!response.ok)
          throw Error(page.error || "Could not open the Result source.");
        return page;
      };
      const page = await read("auto");
      if (
        panelCard !== session ||
        (!card && area.getAttribute("aria-labelledby") !== "result-edit-tab")
      )
        return;
      session.editing = true;
      const form = document.createElement("form");
      form.className = "task-edit document-edit";
      form.append(
        ...tradNodes(
          card ? (
            <small class="mute">index.tsx</small>
          ) : (
            <label key="source">
              {"Source "}
              <select key="select" name="source">
                <option key="tsx" value="tsx">
                  index.tsx
                </option>
                <option key="html" value="html">
                  index.html
                </option>
              </select>
            </label>
          ),
          <textarea
            key="text"
            name="text"
            rows="24"
            wrap="soft"
            spellcheck="false"
            aria-label={card ? "Artifact code" : "Result source"}
            class="check-editor"
          />,
          <div key="actions" class="task-detail-actions">
            <button key="save" type="submit">
              Save
            </button>
            <button key="cancel" type="button" class="quiet" data-cancel="1">
              Cancel
            </button>
          </div>,
          <output key="out" class="bad" role="status" />,
        ),
      );
      const input = form.elements.text,
        select = form.elements.source,
        out = form.querySelector("output");
      const drafts = new Map([[page.source, page.text]]);
      let selected = page.source;
      input.defaultValue = input.value = page.text;
      if (select) select.value = selected;
      area.replaceChildren(form);
      if (card) input.setSelectionRange(0, 0);
      input.focus();
      if (select)
        select.onchange = async () => {
          const next = select.value;
          drafts.set(selected, input.value);
          for (const control of form.elements) control.disabled = true;
          out.textContent = "";
          try {
            if (!drafts.has(next)) drafts.set(next, (await read(next)).text);
            selected = next;
            input.value = drafts.get(selected);
          } catch (error) {
            out.textContent = error.message;
            select.value = selected;
          } finally {
            for (const control of form.elements) control.disabled = false;
          }
        };
      form.querySelector("[data-cancel]").onclick = () => {
        session.editing = false;
        input.defaultValue = input.value;
        showPreview();
      };
      form.onsubmit = async (e) => {
        e.preventDefault();
        for (const control of form.elements) control.disabled = true;
        try {
          await projectAction(url, {
            source: selected,
            text: input.value,
            version: page.version,
          });
          session.editing = false;
          if (card) {
            input.defaultValue = input.value;
            if (panelCard === session) showPreview();
            await deliveryLoading;
            void loadDeliveryBoard();
            return;
          }
          const frame = rpm.querySelector(
            ".delivery-preview[data-summary] iframe",
          );
          if (frame) {
            const url = new URL(frame.src);
            url.searchParams.set("v", Date.now());
            frame.src = url.href;
          }
          if (panelCard === session) showPreview();
          void loadDeliveryBoard();
        } catch (error) {
          out.textContent = error.message;
          for (const control of form.elements) control.disabled = false;
        }
      };
    } catch (error) {
      if (panelCard === session) area.textContent = error.message;
    }
  }
  function askResult(projectId) {
    askedResult = projectId;
    openAskedResult();
  }
  function openAskedResult() {
    const id = askedResult;
    if (
      !id ||
      workspaceView ||
      id !== selectedProject ||
      !deliveryData?.projects.some((project) => project.id === id)
    )
      return;
    askedResult = "";
    openSummaryReader(id);
  }
  /** The open Result window has an address of its own; Back, or closing it, returns to the address before it. */
  function keepResultAddress() {
    if (TASK_BOARD) return;
    const here = new URL(location.href).searchParams,
      at = { ...place(), topic: here.get("topic") || "" },
      address = placeUrl(at, { pane: "result" });
    if (history.state?.boardModal)
      return history.replaceState(history.state, "", address);
    if (here.get("pane") === "result")
      history.replaceState(history.state, "", placeUrl(at));
    history.pushState({ ...history.state, boardModal: true }, "", address);
  }
  // The summary page in the reader (owner 7 Dec: "it can be opened in modal"): the same page at full size, live, with
  // Edit as its one action.
  function openSummaryReader(projectId) {
    if (!dropsEdits()) return;
    const project = deliveryData?.projects.find(
      (item) => item.id === projectId,
    );
    if (!project) return;
    const result = projectPreview(project),
      session = { summaryView: projectId },
      title = project.title || "Result";
    keepResultAddress();
    beginPanel(session);
    if (result?.key !== OUTCOME_KEY) {
      panelRender(
        <div class="pcard">
          <h2>{title}</h2>
          <p>This project has no Result page yet.</p>
        </div>,
      );
      showPanel();
      return;
    }
    panel.classList.add("wide");
    // The panel's own frame when it is drawn: after an edit its address names the new version.
    const source = () =>
      rpm
        .querySelector('[data-open-summary="' + projectId + '"]')
        ?.closest(".delivery-preview")
        ?.querySelector("iframe")?.src || result.href;
    panelRender(
      <div class="pcard summary-reader">
        <h2 key="title">{title}</h2>
        <div
          key="actions"
          class="workspace-folder-tabs summary-tabs"
          role="tablist"
          aria-label="Result"
        >
          <button
            key="preview"
            id="result-preview-tab"
            type="button"
            role="tab"
            aria-controls="result-panel-content"
            aria-selected="true"
          >
            Preview
          </button>
          {P?.editEnabled ? (
            <button
              key="edit"
              id="result-edit-tab"
              type="button"
              role="tab"
              aria-controls="result-panel-content"
              aria-selected="false"
              tabindex="-1"
            >
              Edit
            </button>
          ) : null}
          <a
            key="open"
            href={source()}
            target="_blank"
            rel="noopener noreferrer"
          >
            Open in new tab
          </a>
        </div>
        <div
          key="content"
          id="result-panel-content"
          role="tabpanel"
          aria-labelledby="result-preview-tab"
        />
      </div>,
    );
    const area = pbody.querySelector("#result-panel-content"),
      preview = pbody.querySelector("#result-preview-tab"),
      edit = pbody.querySelector("#result-edit-tab");
    function selectTab(tab) {
      for (const item of [preview, edit].filter(Boolean)) {
        item.setAttribute("aria-selected", String(item === tab));
        item.tabIndex = item === tab ? 0 : -1;
      }
      area.setAttribute("aria-labelledby", tab.id);
    }
    function showPreview() {
      selectTab(preview);
      area.replaceChildren(
        ...tradNodes(
          <iframe
            title={title}
            src={source()}
            sandbox={previewSandbox(result)}
          />,
        ),
      );
    }
    preview.onclick = () => {
      session.editing = false;
      showPreview();
    };
    if (edit) {
      edit.onclick = () => {
        if (edit.getAttribute("aria-selected") === "true") return;
        selectTab(edit);
        void openSummaryEditor(projectId, session, area, showPreview);
      };
      for (const tab of [preview, edit])
        tab.onkeydown = (e) => {
          if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
            e.preventDefault();
            const next = tab === edit ? preview : edit;
            next.click();
            next.focus();
          }
        };
    }
    showPreview();
    showPanel();
  }
  // The Open link in an embed's header opens its source in the same reader, at the quoted lines.
  async function openSourceInPanel(source, start, edit = false, change = null) {
    if (!dropsEdits()) return;
    const session = { source };
    beginPanel(session);
    panel.classList.add("wide");
    panelRender(panelDocNode(source.replace(/^\w+:/, "").split("/").at(-1)));
    showPanel(true);
    const area = pbody.querySelector(".board-document");
    try {
      if (!access && change?.change === "deleted") {
        // Owner 21 Dec: a document the turn deleted opens on its History, whose last change shows the removed text.
        area.textContent =
          "This turn deleted the document; History shows its last version as removed lines.";
        addDocumentControls(
          session,
          area,
          source,
          () => openSourceInPanel(source, start, edit, change),
          { parts: [{ ref: source }], change },
        );
        return;
      }
      if (
        !access &&
        /[.](png|jpe?g|gif|webp|svg|avif|bmp|ico)$/i.test(source)
      ) {
        // Owner 21 Dec: a picture (a Result image under a reply) opens as the picture.
        const img = document.createElement("img");
        img.className = "document-picture";
        img.alt = source.split("/").at(-1);
        img.style.maxWidth = "100%";
        img.src =
          "/api/rays/" +
          encodeURIComponent(RAY) +
          "/download?" +
          new URLSearchParams({ ref: source });
        area.replaceChildren(img);
        return;
      }
      if (access) {
        const doc = await access.document(source);
        const part = document.createElement("section");
        await renderProjectMarkdown(part, doc.text);
        if (panelCard !== session) return;
        area.className = "document-reader";
        mountReader({
          host: area,
          parts: [part],
          title: source.split("/").at(-1),
          workspace: RAY,
          place: source,
        });
        return;
      }
      const response = await fetch(
        "/api/rays/" +
          encodeURIComponent(RAY) +
          "/source?" +
          new URLSearchParams({ ref: source }),
        { cache: "no-store" },
      );
      const doc = await response.json();
      if (!response.ok) throw Error(doc.error || "Could not open the source.");
      if (panelCard !== session) return;
      pbody.querySelector("h2").textContent = doc.title;
      if (doc.editable)
        area.replaceChildren(); // the Read tab draws it
      else if (
        source.startsWith("artifact:") ||
        /\.(md|markdown)$/i.test(source)
      )
        await renderProjectMarkdown(area, doc.text, source);
      else {
        const pre = document.createElement("pre");
        pre.className = "source-lines";
        // Owner 21 Dec: code opens with the file explorer's colouring.
        (await highlightLines(source, doc.text)).forEach((line, i) => {
          const row = document.createElement("span");
          row.dataset.line = i + 1;
          markdownInto(row, line + String.fromCharCode(10));
          pre.append(row);
        });
        if (panelCard !== session) return;
        area.replaceChildren(pre);
      }
      const line = Number(start);
      const target =
        line > 1 && area.querySelector('[data-line="' + line + '"]');
      if (target) {
        target.classList.add("hit");
        target.scrollIntoView({ block: "center" });
      }
      addDocumentControls(
        session,
        area,
        source,
        () => openSourceInPanel(source, start, false, change),
        {
          edit,
          parts: doc.editable ? [{ ref: source }] : [],
          removable: doc.deletable ? [source] : [],
          change,
          line: Number(start) || 0,
        },
      );
    } catch (error) {
      if (panelCard === session) area.textContent = error.message;
    }
  }
  function projectCodeNodes(project, repo) {
    if (!repo) return [<p class="mute">No repository for this project.</p>];
    // The Repo tab (owner 6 Dec): where the repository is, its remote, branch, last commit and uncommitted changes.
    const link = repo.link,
      transfer = repo.remote && (!repo.linked || link?.side === "local"),
      sync = repo.sync,
      syncText = !sync
        ? ""
        : [
            sync.behind ? sync.behind + " behind" : "",
            sync.ahead
              ? sync.ahead + (link ? " ahead of shared main" : " not pushed")
              : "",
          ]
            .filter(Boolean)
            .join(" · ") || "up to date at the last pull";
    const fact = (label, value) => (
      <div class="repo-fact">
        <span>{label}</span>
        <code title={String(value)}>{String(value)}</code>
      </div>
    );
    return [
      <div class="repo-facts">
        {fact("Folder", repo.path)}
        {link ? (
          <div class="repo-fact" data-repository-link="">
            <span>Sync</span>
            <div style="min-width:0;overflow-wrap:anywhere">
              <strong>{link.status}</strong>
              {link.at ? (
                <small class="mute">
                  {" · Local at last push: " +
                    new Date(link.at).toLocaleString()}
                </small>
              ) : null}
              <p>
                {"Review: " +
                  link.review +
                  (link.sent ? " · " + link.sent.slice(0, 10) : "") +
                  ". Push does not release."}
              </p>
              {["local", "server"].map((side) => {
                const place = link[side];
                return (
                  <details key={side} data-repo-side={side}>
                    <summary style="cursor:pointer">
                      {(side === "local" ? "Local" : "Server") +
                        " · " +
                        place.workspace +
                        " / " +
                        place.title +
                        " · " +
                        place.branch +
                        " · " +
                        ((side === "local" ? link.tip : link.shared)?.slice(
                          0,
                          10,
                        ) || "unknown")}
                    </summary>
                    <small>{place.repository}</small>
                    <div style="max-height:14rem;overflow:auto">
                      {place.branches?.map((row) => (
                        <div key={row.name} data-sync-branch={row.name}>
                          {row.name + " · " + row.hash.slice(0, 10)}
                        </div>
                      )) ?? "Not verified"}
                    </div>
                  </details>
                );
              })}
            </div>
          </div>
        ) : null}
        <div class="repo-fact">
          <span>Remote</span>
          <div class="repo-branch">
            {/* Owner 17 Dec: the remote opens the repository's page, and Pull brings in its newer commits. */}
            {!repo.remote ? (
              <span class="mute">No remote configured</span>
            ) : repo.remoteWeb ? (
              <a
                href={repo.remoteWeb}
                target="_blank"
                rel="noopener noreferrer"
                title="Open the repository"
                data-no-translate=""
              >
                {String(repo.remoteWeb).replace(/^https?:[/][/]/, "") + " ↗"}
              </a>
            ) : (
              <code title={String(repo.remote)}>{String(repo.remote)}</code>
            )}
            {repo.remote && syncText ? (
              <small class="mute">
                {link ? "Last fetch: " + syncText : syncText}
              </small>
            ) : null}
            {P?.editEnabled && transfer ? (
              <button
                type="button"
                class="quiet"
                data-project-pull={project.id}
                disabled={!!repo.pulling}
              >
                {repo.pulling === "pull" ? "Pulling…" : "Pull"}
              </button>
            ) : null}
            {P?.editEnabled && transfer ? (
              <button
                type="button"
                class="quiet"
                data-project-push={project.id}
                disabled={!!repo.pulling}
              >
                {repo.pulling === "push"
                  ? "Pushing…"
                  : link
                    ? "Push for review"
                    : "Push"}
              </button>
            ) : null}
            {repo.pullNote ? (
              <small role="status">{String(repo.pullNote)}</small>
            ) : null}
          </div>
        </div>
        <div class="repo-fact">
          <span>Branch</span>
          <div class="repo-branch">
            <code title={String(repo.mainBranch || repo.branch || "")}>
              {String(repo.mainBranch || repo.branch || "None")}
            </code>
            {repo.mainBranch &&
            repo.branch &&
            repo.mainBranch !== repo.branch ? (
              <small class="mute">{"the folder is on " + repo.branch}</small>
            ) : null}
            {/* Owner 11 Dec: the branch and its switch share one row; the choice is made in a window. */}
            {P?.editEnabled &&
            (repo.branches?.length || repo.remoteBranches?.length) ? (
              <button
                type="button"
                class="quiet"
                data-project-branch-switch={project.id}
                disabled={!!repo.pulling}
                title="Switch branch"
                aria-label="Switch branch"
              >
                ⇄
              </button>
            ) : null}
          </div>
        </div>
        {fact(
          "Changes",
          repo.dirty
            ? repo.dirty + " uncommitted file" + (repo.dirty === 1 ? "" : "s")
            : "None uncommitted",
        )}
      </div>,
      repo.error ? <p class="bad">{String(repo.error)}</p> : null,
      repo.commits.length ? (
        <CommitList commits={repo.commits} ray={RAY} project={project.id} />
      ) : (
        <p class="mute">No commits yet.</p>
      ),
      // Owner 7 Dec: the whole history, 50 commits at a time.
      repo.commits.length && repo.more ? (
        <button type="button" class="quiet" data-more-commits="1">
          {repo.loading ? "Loading…" : "Load more"}
        </button>
      ) : null,
    ];
  }
  function projectSkillsNodes(skills) {
    // Every installed skill, switched off unless switched on for this project (owner 6 Dec). One switch and one ⋯ menu
    // (Archive, Delete) per row; the row itself opens the skill. Flipping a switch changes only that switch.
    const edit = !!P?.editEnabled;
    const row = (skill) => (
      <div class="lrow sk skill-row" data-skill-row={skill.name}>
        <button type="button" class="t" data-project-skill={skill.name}>
          {String(skill.name)}
          <small>{String(skill.description ?? "")}</small>
        </button>
        <input
          type="checkbox"
          data-skill-switch={skill.name}
          checked={skill.on ? true : undefined}
          disabled={edit && !skill.local ? undefined : true}
          aria-label={skill.name + " for this project"}
        />
        {edit ? (
          <details class="row-menu">
            <summary aria-label={"Actions for " + skill.name}>⋯</summary>
            <div>
              <button type="button" data-skill-archive={skill.name}>
                Archive
              </button>
              <button type="button" data-skill-delete={skill.name}>
                Delete
              </button>
              <output />
            </div>
          </details>
        ) : null}
      </div>
    );
    const on = (skills || []).filter((skill) => skill.on),
      off = (skills || []).filter((skill) => !skill.on);
    const list = (items) =>
      items.length ? <div class="skill-rows">{items.map(row)}</div> : null;
    return [
      <div class="pane-bar">
        {paneHeading("On for this project", on)}
        {edit ? projectDetailActionNode("skill", "Add skill") : null}
      </div>,
      list(on),
      off.length ? paneHeading("Installed, off", off) : null,
      list(off),
      <p class="bad" id="project-skills-error" role="status" />,
    ];
  }
  /** What the selected item can show. A requirement is one page, with its own decisions and documents on it. */
  /** Owner 29 Dec: a message is a page of its own under its project. What is written to the personal agent carries on from it. */
  function messageOpen() {
    return ONE_CHAT && !workspaceView && !personalOpen
      ? /^#turn-([a-f0-9-]{36})$/.exec(location.hash)?.[1] || ""
      : "";
  }
  const messageHref = (turn) =>
    placeUrl({
      ...place(),
      topic: workspaceView ? "" : ownRowChat(),
      turn,
    });
  function paneFits(kind) {
    const card = !workspaceView && !!(selectedCard || selectedItem);
    if (kind === "chat")
      return ONE_CHAT
        ? !card || personalOpen || !!messageOpen()
        : !wideLayout.matches;
    if (kind === "check") return card;
    return kind === "overview" && !card;
  }
  function listFits(kind) {
    if (access && !["documents", "files"].includes(kind)) return false;
    if (kind === "changed") return true;
    // Owner 31 Dec: documents and decisions belong to the workspace. A login for one project has no workspace page.
    if (!access && !workspaceView && ["documents", "decisions"].includes(kind))
      return false;
    if (!LISTS[kind] || (!workspaceView && (selectedCard || selectedItem)))
      return false;
    if (deliveryData && !deliveryData.projects.length) return false;
    return kind !== "skills" || !workspaceView;
  }
  function heldBefore(tab, place, now) {
    const key = "board-has-" + tab;
    let kept = [];
    try {
      kept = JSON.parse(localStorage.getItem(key) || "[]");
    } catch {}
    const before = kept.includes(place);
    if (now === undefined || now === before) return before;
    try {
      localStorage.setItem(
        key,
        JSON.stringify(
          now
            ? [...kept, place].slice(-300)
            : kept.filter((item) => item !== place),
        ),
      );
    } catch {}
    return now;
  }
  /** Whether the selected item has something for a tab; undefined while that is not known. */
  function tabHolds(tab, project) {
    if (!workspaceView && !project) return undefined;
    if (tab === "decisions")
      return !P || P.loading
        ? undefined
        : workspaceView
          ? (P.decisionInbox || []).some((item) => item.decision)
          : projectDecisions(project).length > 0;
    if (tab === "files")
      return uploads ? placeUploads(project).length > 0 : undefined;
    if (placeServices(project).length) return true;
    return servicesCheckedAt && !boardServicesError && !serverError
      ? false
      : undefined;
  }
  /** A tab stands in the row while it has something to show or is the one open. Owner 27 Dec: Files and Services are tabs
   * of their own, only where there is something in them; Skills is in the project's menu. While a workspace loads its row
   * stays as it is. */
  function tabStands(tab, project) {
    if (!listFits(tab) || tab === "skills") return false;
    if (!["decisions", "files", "services"].includes(tab)) return true;
    const place = workspaceView ? RAY : project?.id || selectedProject;
    return !!place && heldBefore(tab, place, tabHolds(tab, project));
  }
  function fitPane(kind) {
    if (paneFits(kind)) return kind;
    if (kind === "check") return "overview";
    return !workspaceView &&
      (selectedCard || selectedItem) &&
      ((ONE_CHAT && kind === "chat") ||
        ["overview", "decisions", "documents", "files"].includes(kind))
      ? "check"
      : "chat";
  }
  function detailNodes(project, kind) {
    const data = detailCache.get(project.id + ":" + kind);
    return workspaceView && kind === "code"
      ? workspaceRepoNodes()
      : workspaceView && kind !== "chat"
        ? workspaceGroupNodes(kind)
        : kind === "documents"
          ? projectDocumentsNodes(project)
          : !data
            ? [<p class="mute">Loading…</p>]
            : data.error
              ? [
                  <p class="bad" role="status">
                    <span>{String(data.error)}</span>{" "}
                    <button type="button" data-detail-retry="">
                      Retry
                    </button>
                  </p>,
                ]
              : kind === "code"
                ? projectCodeNodes(project, data.repo)
                : projectSkillsNodes(data.skills);
  }
  function renderProjectDetails() {
    if (TASK_BOARD) return;
    const project = deliveryData?.projects.find(
        (item) => item.id === selectedProject,
      ),
      task = openTask();
    detailTabs.hidden = !!deliveryData && !project && !workspaceView;
    sidebarProjectHeading.hidden = false;
    syncPageMenu();
    const title = document.getElementById("sidebar-project-title"),
      cardTitle = document.getElementById("sidebar-card-title");
    title.textContent = workspaceView ? "" : project?.title || "";
    if (project && !access)
      title.href = placeUrl({ ray: RAY, project: project.id });
    cardTitle.textContent = task
      ? String(task.name || task.text)
      : !workspaceView && selectedItem
        ? itemTitle(selectedItem)
        : "";
    cardTitle.title = task ? String(task.text) : "";
    // An item opened by its address is drawn before the tree brings its name.
    const itemHead = projectDetails?.querySelector(".item-head h2");
    if (
      itemHead &&
      selectedItem &&
      projectDetails.itemSession?.key ===
        [RAY, selectedProject, selectedItem].join("|") &&
      itemHead.textContent !== itemTitle(selectedItem)
    )
      itemHead.textContent = itemTitle(selectedItem);
    const tabs = [...detailTabs.querySelectorAll("button")];
    for (const button of tabs) {
      const tab = button.dataset.projectDetail || "overview";
      button.hidden = !paneFits(tab);
    }
    openSkills.hidden = !listFits("skills");
    newDecision.hidden =
      !project || !workspaceView || !P?.editEnabled || !listFits("decisions");
    newNote.hidden = newDecision.hidden;
    agentMenuTrigger.hidden =
      !agentMenuTrigger.classList.contains("page-tools") &&
      !activeChatData &&
      openSkills.hidden &&
      newDecision.hidden;
    // A requirement is one page: beside its chat there is nothing to choose between.
    if (tabs.filter((button) => !button.hidden).length < 2)
      detailTabs.hidden = true;
    paintProjectTabs();
    if (ownList()) drawOwnList();
    const moved = !!listKind && !ownList(),
      kind = moved ? listKind : shownPane(),
      opening = tree && !deliveryData && kind === "check" && !moved,
      show = opening || (!!project && kind !== "chat" && kind !== "overview");
    projectDetails.hidden = !show;
    // A requirement is one scrolling page, with its own messages under it.
    const itemPage = ONE_CHAT && show && !moved && kind === "check",
      beside = itemPage && branchOpen() && branchWide(),
      onePage = itemPage && !beside;
    workspaceLayout.classList.toggle("branch-beside", beside);
    workspaceLayout.classList.toggle("details-view", show && !moved);
    workspaceLayout.classList.toggle("card-page", onePage);
    parallelLog
      .closest(".chat")
      .classList.toggle(
        "has-project-details",
        show && !moved && !itemPage && !wideLayout.matches && !personalOpen,
      );
    paintFolderButtons();
    if (kind !== "check") checkSession = null;
    if (!show) return;
    if (kind === "check") {
      projectDetails.rendered = null;
      if (opening) openingPage(projectDetails);
      else if (selectedItem) drawItemPage(project);
      else if (task) drawCheckTab(task);
      else projectDetails.replaceChildren();
      paintImprove();
      return;
    }
    if (kind === "services") {
      drawServices(project);
      return;
    }
    if (kind === "files") {
      drawUploads(project);
      return;
    }
    const nodes = tradNodes(...detailNodes(project, kind));
    const drawn = nodesSignature(nodes),
      docsNow = workspaceView ? "" : project.id;
    if (docsPlace !== docsNow) {
      docsPlace = docsNow;
      docsFind = "";
    }
    if (projectDetails.rendered !== drawn) {
      const typing = document.activeElement?.matches?.(".pane-find")
        ? document.activeElement.selectionStart
        : null;
      projectDetails.replaceChildren(...nodes);
      projectDetails.rendered = drawn;
      const find =
        kind === "documents" && projectDetails.querySelector(".pane-find");
      if (find) {
        find.value = docsFind;
        filterDocuments();
        // A redraw while the reader types keeps the field and the caret.
        if (typing !== null) {
          find.focus();
          find.setSelectionRange(typing, typing);
        }
      }
    }
    if (!access && kind === "documents") {
      if (workspaceView)
        for (const group of projectDetails.querySelectorAll(
          "[data-group-project]",
        )) {
          const item = deliveryData?.projects.find(
            (entry) => entry.id === group.dataset.groupProject,
          );
          if (item) loadSidebarDocuments(item, group);
        }
      else loadSidebarDocuments(project);
    }
  }
  async function loadProjectDetail(
    force = false,
    kind = projectDetail,
    project = selectedProject,
    one = false,
  ) {
    if (kind === "services") {
      if (force || Date.now() - servicesCheckedAt > 15000) void loadServices();
      return;
    }
    if (kind === "files") {
      if (force || Date.now() - uploadsCheckedAt > 4000) void loadUploads();
      return;
    }
    // Owner 19 Dec: the workspace view's Repo tab is the workspace repository plus one line per project.
    if (kind === "code" && workspaceView && !one) {
      void loadWorkspaceRepo();
      for (const item of deliveryData?.projects || [])
        void loadProjectDetail(force, "code", item.id, true);
      return;
    }
    if (!project) return;
    if (kind !== "code" && kind !== "skills") return;
    const key = project + ":" + kind;
    if (
      detailRequests.has(key) ||
      (!force && Date.now() - (detailCache.get(key)?.at || 0) < 15000)
    )
      return;
    // A read started before Pull, Push or a branch change must never replace its result.
    const request = Symbol(key);
    detailRequests.set(key, request);
    try {
      const response = await fetch(deliveryUrl + "/" + project + "/" + kind, {
        cache: "no-store",
        signal: AbortSignal.timeout(8000),
      });
      const data = await response.json();
      if (detailRequests.get(key) !== request) return;
      if (!response.ok) throw Error(data.error || "Could not load this view.");
      const before = detailCache.get(key)?.repo;
      // A Pull or Push still running keeps its buttons locked through a refresh.
      if (kind === "code" && data.repo && before?.pulling)
        data.repo.pulling = before.pulling;
      // Keep commits already paged in while the newest one is unchanged.
      if (
        kind === "code" &&
        data.repo &&
        before?.mainBranch === data.repo.mainBranch &&
        before?.commits?.length > data.repo.commits.length &&
        before.commits[0]?.hash === data.repo.commits[0]?.hash
      ) {
        data.repo.commits = before.commits;
        data.repo.more = before.more;
      }
      detailCache.set(key, { ...data, at: Date.now() });
    } catch (error) {
      if (detailRequests.get(key) === request)
        detailCache.set(key, {
          error: inspectionProblem(error),
          at: Date.now(),
        });
    } finally {
      if (detailRequests.get(key) === request) {
        detailRequests.delete(key);
        renderProjectDetails();
      }
    }
  }
  /** The full list of one kind in its window; closing it gives the page back as it was. */
  /** These two are drawn in the window itself; for the other lists the details of the page move into it. */
  function ownList() {
    return listKind === "needs" || listKind === "changed";
  }
  function drawOwnList() {
    const host = document.createElement("div"),
      project = workspaceView
        ? null
        : deliveryData?.projects.find((item) => item.id === selectedProject);
    tradRender(
      <div>
        {listKind === "needs"
          ? NeedsEverywhere({ groups: allQuestions })
          : WhatChanged({
              all: true,
              changes: changesOf(project, project ? selectedCard : ""),
              links: producedNode,
            })}
      </div>,
      host,
    );
    if (listBody.drawn === host.innerHTML) return;
    listBody.drawn = host.innerHTML;
    listBody.replaceChildren(...host.childNodes);
  }
  function detailsBack() {
    if (projectDetails.parentElement !== listWindow) return;
    projectDetail = listUnder.detail;
    detailsHome.after(projectDetails);
    projectDetails.replaceChildren();
    projectDetails.rendered = null;
  }
  function openList(kind) {
    // The earlier chat of a workspace or project takes the page's place; Back returns to the page.
    if (kind === "messages") {
      if (!dropsEdits()) return;
      // The page keeps its own step, so Back finds it; a document beside it gives its step to the chat.
      const beside = !panel.hidden && history.state?.boardModal;
      if (!panel.hidden) hidePanel();
      if (!beside) keepPane();
      history[beside ? "replaceState" : "pushState"](
        { ...history.state, boardModal: false, pane: "chat" },
        "",
      );
      showProjectDetails("chat");
      requestAnimationFrame(followLatest);
      return;
    }
    if (kind !== "needs" && !listFits(kind)) return;
    if (!listKind)
      listUnder = {
        pane: paneName(),
        detail: projectDetail,
        focus: document.activeElement,
      };
    listKind = kind;
    const project = deliveryData?.projects.find(
        (item) => item.id === selectedProject,
      ),
      task = openTask(),
      place = workspaceView
        ? RAY
        : task
          ? String(task.name || task.text).slice(0, 80)
          : project?.title || "";
    listWindow.querySelector("h2").textContent =
      kind === "needs" ? "Needs you" : LISTS[kind] + " · " + place;
    listWindow.dataset.list = kind;
    listWindow.hidden = listVeil.hidden = false;
    listWindow.querySelector(".close").focus();
    listBody.hidden = !ownList();
    if (ownList()) {
      detailsBack();
      renderProjectDetails();
      listBody.scrollTop = 0;
      return;
    }
    listWindow.append(projectDetails);
    projectDetail = kind;
    renderProjectDetails();
    projectDetails.scrollTop = 0;
    void loadProjectDetail(true);
  }
  function closeList() {
    if (!listKind) return;
    const { focus } = listUnder,
      again = () =>
        (projectDetails.hidden ? rpm : projectDetails).querySelector(
          "[data-open-list=" + kind + "]",
        ),
      kind = listKind;
    detailsBack();
    listKind = "";
    listUnder = null;
    listBody.drawn = "";
    listBody.replaceChildren();
    listWindow.hidden = listVeil.hidden = true;
    renderProjectDetails();
    // The page may have been drawn again under the window.
    (focus?.isConnected ? focus : again())?.focus({ preventScroll: true });
  }
  function showProjectDetails(kind) {
    if (LISTS[kind]) return openList(kind);
    const beside = !TASK_BOARD && wideLayout.matches;
    // The chat is already beside the tabs, so the open tab stays.
    if (kind === "chat" && beside) return;
    if (kind !== "chat" && !beside) cancelChatDictation();
    if (TASK_BOARD) return;
    projectDetail = kind;
    projectDetails.scrollTop = 0;
    setMobilePane("agents");
    void loadProjectDetail(true);
  }
  // Owner 23 Dec: a phone has one row of tabs under the header, Board first, and it stays there on every tab. On a wider
  // screen the same row heads the chat side and has no Board, because the board is always beside it.
  function paintProjectTabs() {
    if (TASK_BOARD) return;
    const shown = shownPane();
    const above = document.querySelector(".project-top");
    if (detailTabs.previousElementSibling !== above) above.after(detailTabs);
    let selected;
    for (const button of detailTabs.querySelectorAll("button")) {
      const on = (button.dataset.projectDetail || "overview") === shown;
      button.setAttribute("aria-pressed", String(on));
      if (on) selected = button;
    }
    // Only a new choice moves the row, so a redraw never undoes the reader's own sideways scroll.
    if (
      !selected ||
      !detailTabs.clientWidth ||
      detailTabs.dataset.shown === shown
    )
      return;
    detailTabs.dataset.shown = shown;
    const row = detailTabs.getBoundingClientRect(),
      tab = selected.getBoundingClientRect();
    if (tab.left < row.left) detailTabs.scrollLeft += tab.left - row.left - 12;
    else if (tab.right > row.right)
      detailTabs.scrollLeft += tab.right - row.right + 12;
  }
  phoneLayout.addEventListener("change", renderProjectDetails);
  wideLayout.addEventListener("change", () => {
    renderDeliveryBoard();
    replySeen();
  });
  document.addEventListener("visibilitychange", replySeen);
  detailTabs.onclick = (e) => {
    if (e.target.closest("[data-project-board]")) {
      if (VIEW !== "project") showView("project", true);
      setMobilePane("board");
      return;
    }
    const kind = e.target.closest("[data-project-detail]")?.dataset
      .projectDetail;
    if (!kind) return;
    showProjectDetails(kind);
    if (kind === "chat") requestAnimationFrame(followLatest);
  };
  async function openProjectText(title, url, read) {
    const session = { projectText: url };
    beginPanel(session);
    panel.classList.add("wide");
    panelRender(panelDocNode(title));
    showPanel();
    const area = pbody.querySelector(".board-document");
    try {
      const response = await fetch(url, {
        cache: "no-store",
        signal: AbortSignal.timeout(8000),
      });
      if (!response.ok) throw Error("This file could not be opened.");
      const text = await read(response);
      if (panelCard === session) await renderProjectMarkdown(area, text);
    } catch (error) {
      if (panelCard === session) area.textContent = error.message;
    }
  }
  /** Documents tab: only the documents whose title, first lines or file name hold what was typed. */
  function filterDocuments() {
    const wanted = docsFind.trim().toLowerCase();
    for (const row of projectDetails.querySelectorAll(".project-document-row"))
      row.hidden =
        !!wanted &&
        !(row.textContent + " " + row.title).toLowerCase().includes(wanted);
    for (const group of projectDetails.querySelectorAll(".ws-group"))
      group.hidden =
        !!wanted && !group.querySelector(".project-document-row:not([hidden])");
  }
  projectDetails.addEventListener("input", (e) => {
    if (!e.target.matches(".pane-find")) return;
    docsFind = e.target.value;
    filterDocuments();
  });
  projectDetails.onclick = (e) => {
    if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
    // Owner 19 Dec: a commit opens its change in the side panel, never a new tab or a window over a window.
    const commit = e.target.closest("a[data-project-commit]");
    if (commit) {
      e.preventDefault();
      openCommitDiff(commit);
      return;
    }
    if (e.target.closest("[data-file-jump]")) {
      showProjectDetails("chat");
      linkedTurnShown = "";
      chatSignature = "";
      return;
    }
    if (e.target.closest("[data-detail-retry]")) {
      detailCache.delete(selectedProject + ":" + projectDetail);
      renderProjectDetails();
      void loadProjectDetail(true);
      return;
    }
    if (e.target.closest("[data-services-refresh]")) {
      void loadServices();
      return;
    }
    const service = e.target.closest("[data-svc]");
    if (service && !e.target.closest("a")) {
      const item = [...(boardServices || []), ...serverServices].find(
        (x) => serviceKey(x.ray, x) === service.dataset.svc,
      );
      if (item) openService(item.ray, item.name, item);
      return;
    }
    const projectRepo = e.target.closest("[data-open-project-repo]");
    if (projectRepo) {
      setWorkspaceView(false, projectRepo.dataset.openProjectRepo);
      return;
    }
    if (e.target.closest("[data-more-workspace-commits]")) {
      void loadWorkspaceRepo(workspaceRepo?.commits.length || 0);
      return;
    }
    const target = e.target.closest("button,a");
    const project = deliveryData?.projects.find(
      (item) =>
        item.id ===
        (target?.closest("[data-group-project]")?.dataset.groupProject ||
          selectedProject),
    );
    if (!target || (!project && !target.dataset.docsSort)) return;
    if (target.dataset.docsSort) {
      docsSort = target.dataset.docsSort;
      try {
        localStorage.setItem("board-docs-sort", docsSort);
      } catch {}
      renderProjectDetails();
      if (workspaceView) renderDeliveryBoard();
      try {
        renderLibrary();
      } catch {}
      return;
    }
    const {
      projectDecision,
      projectShare,
      projectChange,
      projectCreate,
      projectDocument,
      openArtifact,
      projectSkill,
    } = target.dataset;
    if (target.dataset.skillArchive || target.dataset.skillDelete) {
      void skillAction(project, target);
      return;
    }
    if (target.hasAttribute("data-more-commits")) {
      void loadMoreCommits(project);
      return;
    }
    if (projectShare) void openDecision(RAY, projectShare, true);
    else if (projectChange) void openDecision(RAY, projectChange, false, true);
    else if (projectDecision) void openDecision(RAY, projectDecision);
    else if (projectCreate === "note") openNoteForm(project.id);
    else if (projectCreate) openProjectRecordForm(project.id, projectCreate);
    else if (projectDocument) {
      // The workspace's own documents stand in a group without a project.
      const group = target.closest("[data-group-project]");
      const doc = projectDocuments(
        group && !group.dataset.groupProject ? { id: "" } : project,
      ).find((item) => item.key === projectDocument);
      if (doc) void openRecordDocument(sidebarRef(doc, project));
    } else if (openArtifact) void inspectArtifact(openArtifact);
    else if (projectSkill)
      void openProjectText(
        projectSkill,
        deliveryUrl +
          "/" +
          project.id +
          "/skills/" +
          encodeURIComponent(projectSkill),
        async (response) => (await response.json()).text,
      );
    else if (target.hasAttribute("data-project-commit")) {
      e.preventDefault();
      openCommitDiff(target);
    }
  };
  // Repo tab: the next 50 commits are appended to the cached list; the list never jumps back to the top.
  async function loadMoreCommits(project) {
    const data = detailCache.get(project.id + ":code"),
      repo = data?.repo;
    if (!repo || repo.loading) return;
    repo.loading = true;
    renderProjectDetails();
    try {
      const response = await fetch(
        deliveryUrl +
          "/" +
          project.id +
          "/code/commits?skip=" +
          repo.commits.length,
        { cache: "no-store", signal: AbortSignal.timeout(15000) },
      );
      const page = await response.json();
      if (!response.ok)
        throw Error(page.error || "Could not load more commits.");
      const seen = new Set(repo.commits.map((commit) => commit.hash));
      repo.commits = repo.commits.concat(
        page.commits.filter((commit) => !seen.has(commit.hash)),
      );
      repo.more = page.more;
      repo.error = "";
    } catch (error) {
      repo.error = inspectionProblem(error);
    } finally {
      repo.loading = false;
      renderProjectDetails();
    }
  }
  // Skills tab: the cached list is updated with each change and marked as rendered, so nothing redraws or moves.
  function updateSkillCache(project, change) {
    const key = project + ":skills",
      data = detailCache.get(key);
    if (!data?.skills) return;
    data.skills = change(data.skills);
    if (projectDetail === "skills" && selectedProject === project)
      projectDetails.rendered = nodesSignature(
        tradNodes(...projectSkillsNodes(data.skills)),
      );
  }
  /** The Repository window shows the project's repository with the same controls. */
  function repoListen(fn) {
    projectDetails.addEventListener("click", fn);
  }
  // A requirement's name and words are changed on its page as in its window.
  projectDetails.addEventListener("click", editInlineBrief);
  function repoShown() {
    return projectDetail === "code" && !workspaceView;
  }
  repoListen((e) => {
    const button = e.target.closest?.("[data-project-branch-switch]");
    const id = button?.dataset.projectBranchSwitch,
      repo = id && detailCache.get(id + ":code")?.repo;
    if (repo) openBranchDialog(id, repo);
  });
  repoListen(async (e) => {
    const syncButton = e.target.closest?.(
        "[data-project-pull],[data-project-push]",
      ),
      push = !!syncButton?.dataset.projectPush,
      id =
        syncButton &&
        (syncButton.dataset.projectPush || syncButton.dataset.projectPull),
      repo = id && detailCache.get(id + ":code")?.repo;
    if (!repo || repo.pulling) return;
    const workspace = RAY;
    repo.pulling = push ? "push" : "pull";
    repo.pullNote = "";
    renderProjectDetails();
    let note = "";
    try {
      note = (
        await projectAction(
          deliveryUrl + "/" + id + "/code",
          push ? { push: true } : { pull: true },
        )
      ).note;
    } catch (error) {
      note = error.message;
    }
    if (workspace !== RAY) {
      repo.pulling = false;
      return;
    }
    // Show the note only beside the counts read after this action.
    const key = id + ":code";
    detailRequests.delete(key);
    const held = detailCache.get(key);
    if (held) held.at = 0;
    if (selectedProject === id && repoShown())
      await loadProjectDetail(true, "code");
    const now = detailCache.get(key)?.repo;
    if (now) {
      now.pulling = false;
      now.pullNote = note;
      renderProjectDetails();
    }
  });
  /** The window where the owner picks the branch a project's work and comparisons use. */
  function openBranchDialog(id, repo) {
    let dialog = document.getElementById("project-branch-dialog");
    if (!dialog) {
      dialog = Object.assign(document.createElement("dialog"), {
        id: "project-branch-dialog",
      });
      dialog.setAttribute("aria-label", "Switch branch");
      dialog.addEventListener("click", (e) => {
        if (e.target === dialog) dialog.close();
      });
      document.body.append(dialog);
    }
    const current = repo.mainBranch || "";
    const lock = (on) => {
      for (const b of dialog.querySelectorAll("button")) b.disabled = on;
    };
    const pick = async (value) => {
      lock(true);
      try {
        await projectAction(deliveryUrl + "/" + id + "/code", {
          mainBranch: value,
        });
        dialog.close();
        detailCache.delete(id + ":code");
        detailRequests.delete(id + ":code");
        if (selectedProject === id && repoShown())
          await loadProjectDetail(true, "code");
      } catch (error) {
        dialog.querySelector("output").textContent = error.message;
        lock(false);
      }
    };
    const option = (value, label, note) => (
      <button
        key={"branch:" + note + ":" + value}
        type="button"
        class="branch-option"
        data-branch={value}
        aria-pressed={String(value === current)}
        onClick={() => pick(value)}
      >
        <span>{label}</span>
        {note ? <small class="mute">{note}</small> : null}
      </button>
    );
    tradRender(
      <div class="branch-dialog">
        <h2 key="title">Switch branch</h2>
        <p key="hint" class="mute">
          The project's work and comparisons use this branch. The branch checked
          out in the folder stays as it is.
        </p>
        <div key="options" class="branch-options">
          {option(
            "",
            "Follow the folder",
            repo.branch ? "now " + repo.branch : "",
          )}
          {(repo.branches || []).map((branch) =>
            option(branch, branch, branch === repo.branch ? "checked out" : ""),
          )}
          {(repo.remoteBranches || []).map((branch) =>
            option(branch, branch, "only on the remote"),
          )}
        </div>
        <output key="note" class="bad" role="status" />
        <p key="actions">
          <button type="button" class="quiet" onClick={() => dialog.close()}>
            Cancel
          </button>
        </p>
      </div>,
      dialog,
    );
    dialog.showModal();
  }
  projectDetails.addEventListener("change", async (e) => {
    const input = e.target.closest?.("[data-skill-switch]");
    const project = deliveryData?.projects.find(
      (item) => item.id === selectedProject,
    );
    if (!input || !project) return;
    const name = input.dataset.skillSwitch,
      on = input.checked,
      error = document.getElementById("project-skills-error");
    input.disabled = true;
    if (error) error.textContent = "";
    try {
      await projectAction(deliveryUrl + "/" + project.id + "/skills", {
        name,
        on,
      });
      updateSkillCache(project.id, (list) =>
        list.map((skill) => (skill.name === name ? { ...skill, on } : skill)),
      );
    } catch (failure) {
      input.checked = !on;
      if (error) error.textContent = failure.message;
    } finally {
      input.disabled = false;
    }
  });
  async function skillAction(project, button) {
    const name = button.dataset.skillArchive || button.dataset.skillDelete,
      remove = !!button.dataset.skillDelete;
    const output = button.parentElement.querySelector("output");
    // Owner 8 Dec: Delete acts at once, no confirmation (the same rule as cards).
    button.disabled = true;
    try {
      await projectAction(
        deliveryUrl + "/" + project.id + "/skills",
        remove ? { name, delete: true } : { name, archive: true },
      );
      projectDetails
        .querySelector('[data-skill-row="' + CSS.escape(name) + '"]')
        ?.remove();
      updateSkillCache(project.id, (list) =>
        list.filter((skill) => skill.name !== name),
      );
    } catch (failure) {
      button.disabled = false;
      if (output) {
        output.textContent = failure.message;
        rowMenu.open(button.closest(".row-menu"));
      }
    }
  }
  const projectRecordForms = {
    decision: {
      title: "New decision",
      action: "decisions",
      fields: [
        ["title", "Title", 160],
        ["question", "Question", 2000, 3],
        ["choices", "Choices, one per line", 2000, 4],
      ],
    },
    skill: {
      title: "Add skill",
      action: "skills",
      fields: [
        ["name", "Name (lowercase and hyphens)", 64],
        ["description", "When to use it", 240],
        ["text", "Instructions", 16000, 7],
      ],
    },
  };
  // Owner 11 Dec: the note window is a title, a large text field and file import: one file fills the fields for
  // editing, several files are saved as one note each. Files can also be dropped onto the window.
  const NOTE_MAX = 200000;
  function noteFromFile(name, text) {
    if (text.length > NOTE_MAX)
      throw Error(
        name + " is over " + NOTE_MAX.toLocaleString() + " characters.",
      );
    const heading = text
      .split(String.fromCharCode(10))
      .find((line) => line.startsWith("# "));
    return {
      title: (heading
        ? heading.slice(2).trim()
        : name.replace(/[.][^.]+$/, "").replace(/[-_]+/g, " ")
      ).slice(0, 160),
      text,
    };
  }
  function openNoteForm(project) {
    if (!dropsEdits()) return;
    const session = { project, kind: "note" };
    beginPanel(session);
    panel.classList.add("wide");
    panelRender(
      <div class="pcard">
        <form key="form" class="note-form">
          <input
            key="title"
            name="title"
            class="note-title"
            maxlength="160"
            required={true}
            placeholder="Title"
            aria-label="Title"
          />
          <textarea
            key="text"
            name="text"
            rows="16"
            maxlength={String(NOTE_MAX)}
            required={true}
            placeholder="Markdown"
            aria-label="Note"
          />
          <div key="actions" class="note-actions">
            <label key="import" class="note-import">
              Import files
              <input
                type="file"
                accept=".md,.markdown,.txt,text/markdown,text/plain"
                multiple={true}
                hidden={true}
                data-note-import="1"
              />
            </label>
            <output key="out" role="status" />
            <button key="save" type="submit">
              Save
            </button>
          </div>
        </form>
      </div>,
    );
    showPanel();
    const form = pbody.querySelector("form"),
      out = form.querySelector("output"),
      save = form.querySelector("button[type=submit]");
    const title = form.querySelector("[name=title]"),
      text = form.querySelector("[name=text]");
    title.focus();
    const post = (note) =>
      projectAction(deliveryUrl + "/" + project + "/artifacts", note);
    const done = async () => {
      if (panelCard === session) closePanel();
      await loadDeliveryBoard();
    };
    const fail = (error) => {
      out.className = "bad";
      out.textContent = error.message;
      save.disabled = false;
    };
    const importFiles = async (files) => {
      const list = [...files].filter((file) =>
        /[.](md|markdown|txt)$/i.test(file.name),
      );
      out.className = "";
      out.textContent = "";
      if (!list.length) return fail(Error("Choose Markdown or text files."));
      try {
        const notes = [];
        for (const file of list)
          notes.push(noteFromFile(file.name, await file.text()));
        if (notes.length === 1) {
          title.value = notes[0].title;
          text.value = notes[0].text;
          text.focus();
          text.setSelectionRange(0, 0);
          text.scrollTop = 0;
          return;
        }
        save.disabled = true;
        for (let i = 0; i < notes.length; i++) {
          out.textContent = "Saving " + (i + 1) + " of " + notes.length;
          await post(notes[i]);
        }
        await done();
      } catch (error) {
        fail(error);
      }
    };
    form.querySelector("[data-note-import]").onchange = (e) => {
      void importFiles(e.target.files);
      e.target.value = "";
    };
    form.ondragover = (e) => {
      e.preventDefault();
      form.classList.add("drop");
    };
    form.ondragleave = () => form.classList.remove("drop");
    form.ondrop = (e) => {
      e.preventDefault();
      form.classList.remove("drop");
      void importFiles(e.dataTransfer.files);
    };
    form.onsubmit = async (e) => {
      e.preventDefault();
      save.disabled = true;
      try {
        const saved = await post({ title: title.value, text: text.value });
        await done();
        if (saved && saved.path) void openDocument(RAY + "/" + saved.path);
      } catch (error) {
        fail(error);
      }
    };
  }
  function openProjectRecordForm(project, kind) {
    if (!dropsEdits()) return;
    const spec = projectRecordForms[kind];
    if (!spec) return;
    const session = { project, kind };
    beginPanel(session);
    panelRender(
      <div class="pcard">
        <h2 key="title">{spec.title}</h2>
        <form key="form" class="task-edit">
          {spec.fields.flatMap(([name, label, max, rows]) => [
            <label key={"label:" + name} for={"record-" + name}>
              {label}
            </label>,
            rows ? (
              <textarea
                key={"field:" + name}
                id={"record-" + name}
                name={name}
                rows={String(rows)}
                maxlength={String(max)}
                required={true}
              />
            ) : (
              <input
                key={"field:" + name}
                id={"record-" + name}
                name={name}
                maxlength={String(max)}
                required={true}
              />
            ),
          ])}
          {kind === "decision" && workspaceView ? (
            <label key="about">
              About{" "}
              <select name="about">
                {(deliveryData?.projects || []).map((item) => (
                  <option value={item.id} selected={item.id === project}>
                    {item.title}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          <div key="actions" class="task-detail-actions">
            <button key="save" type="submit">
              Save
            </button>
          </div>
          <output key="out" class="bad" role="status" />
        </form>
      </div>,
    );
    showPanel();
    const form = pbody.querySelector("form");
    form.elements[0].focus();
    form.onsubmit = async (e) => {
      e.preventDefault();
      const button = form.querySelector("button");
      button.disabled = true;
      try {
        const { about = project, ...fields } = Object.fromEntries(
          new FormData(form),
        );
        await projectAction(
          deliveryUrl + "/" + about + "/" + spec.action,
          fields,
        );
        if (panelCard === session) closePanel();
        if (kind === "decision") await load(true);
        else if (kind === "skill") {
          detailCache.delete(project + ":skills");
          await loadProjectDetail(true);
        } else await loadDeliveryBoard();
      } catch (error) {
        form.querySelector("output").textContent = error.message;
        button.disabled = false;
      }
    };
  }

  // Project accounts stop before workspace settings, notifications and owner polling are mounted.
  if (access) {
    P = {
      name: RAY,
      editEnabled: false,
      results: [],
      decisionInbox: [],
      loading: true,
    };
    selectedProject = access.projectId;
    parallelChats = [
      { id: access.account, projectId: selectedProject, title: "Agent" },
    ];
    showView("project", false);
    await loadDeliveryBoard();
    const ref = new URLSearchParams(location.search).get("doc");
    if (ref) void openSourceInPanel(ref);
    const refresh = () => {
      if (!document.hidden) {
        void loadDeliveryBoard();
        void loadParallelChat();
      }
    };
    setInterval(refresh, 2000);
    document.addEventListener("visibilitychange", refresh);
    return;
  }
  const teamSettings = !!window.__arpehMe?.fullAccess;
  const workspaceSettingsButton = document.getElementById(
    "open-workspace-settings",
  );
  const workspaceSettingsDialog = document.getElementById(
    "workspace-settings-dialog",
  );
  const subscriptionWindow = document.getElementById("subscription-window");
  const workspaceProviderStatus = document.getElementById(
    "workspace-provider-status",
  );
  const workspaceModelTools = document.getElementById("workspace-model-tools");
  const workspaceChatSettings = document.getElementById(
    "workspace-chat-settings",
  );
  let workspaceApi = "/api/rays/" + encodeURIComponent(RAY);
  // Owner 11 Dec: General holds the name as a plain text field, the language agents reply in and the interface language.
  const workspaceNameInput = document.getElementById("workspace-name-input");
  const workspaceReplyLanguage = document.getElementById(
    "workspace-reply-language",
  );

  const workspaceGeneralStatus = document.getElementById(
    "workspace-general-status",
  );
  // Owner 19 Dec: Delete workspace in General: typing the workspace's name enables the button.
  const deleteWorkspaceInput = document.getElementById(
      "delete-workspace-confirm",
    ),
    deleteWorkspaceButton = document.getElementById("delete-workspace");
  if (deleteWorkspaceInput && deleteWorkspaceButton) {
    deleteWorkspaceInput.placeholder = RAY;
    deleteWorkspaceInput.oninput = () => {
      deleteWorkspaceButton.disabled =
        deleteWorkspaceInput.value.trim() !== RAY;
    };
    deleteWorkspaceButton.onclick = async () => {
      deleteWorkspaceButton.disabled = true;
      workspaceGeneralStatus.textContent = "Deleting\u2026";
      try {
        const r = await fetch(
          "/api/rays/" + encodeURIComponent(RAY) + "/settings",
          {
            method: "DELETE",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ confirm: RAY }),
          },
        );
        const d = await r.json().catch(() => ({}));
        if (!r.ok) throw Error(d.error || "Could not delete the workspace.");
        location.href = "/board";
      } catch (error) {
        workspaceGeneralStatus.textContent = error.message;
        deleteWorkspaceButton.disabled = false;
      }
    };
  }
  function workspaceGeneralNote(text, error = false) {
    workspaceGeneralStatus.textContent = text;
    workspaceGeneralStatus.classList.toggle("bad", error);
  }
  workspaceNameInput.onkeydown = (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      workspaceNameInput.blur();
    }
  };
  workspaceNameInput.onchange = async () => {
    const value = workspaceNameInput.value.trim();
    workspaceGeneralNote("Saving…");
    try {
      await post(workspaceApi + "/settings", { displayName: value });
      const shown = value || RAY;
      if (P) P.name = shown;
      workspaceNameInput.value = shown;
      document.getElementById("pick-name").textContent = shown;
      if (typeof tabs === "function") void tabs();
      workspaceGeneralNote("Saved");
    } catch (error) {
      workspaceGeneralNote(error.message, true);
    }
  };
  const workspaceBriefInputs = ["vision", "purpose"].map((field) => {
    const input = document.getElementById("workspace-" + field + "-input");
    input.onkeydown = (e) => {
      if (e.key === "Enter" && !e.isComposing) {
        e.preventDefault();
        input.blur();
      }
    };
    input.onchange = async () => {
      const value = input.value.trim();
      workspaceGeneralNote("Saving…");
      try {
        await post(API + "/edit", { op: "workspace-brief", [field]: value });
        if (P) P[field] = value;
        deliverySignature = "";
        renderDeliveryBoard();
        workspaceGeneralNote("Saved");
      } catch (error) {
        workspaceGeneralNote(error.message, true);
      }
    };
    return { field, input };
  });
  workspaceReplyLanguage.onchange = async () => {
    workspaceGeneralNote("Saving…");
    try {
      const data = await post(workspaceApi + "/settings", {
        replyLanguage: workspaceReplyLanguage.value,
      });
      workspaceReplyLanguage.value = data.replyLanguage || "";
      workspaceGeneralNote("Saved. Agents use it from their next reply.");
    } catch (error) {
      workspaceGeneralNote(error.message, true);
    }
  };

  let workspaceConnection;
  function workspaceStatus(text, error = false) {
    workspaceProviderStatus.textContent = text;
    workspaceProviderStatus.classList.toggle("bad", error);
  }
  function drawWorkspaceConnection(connection) {
    workspaceConnection = connection;
    drawWorkspaceSubscriptions();
  }
  // Owner 11 Dec: one shared list of every connected subscription, Claude and ChatGPT together; adding one asks the provider.
  // Owner 10 Dec: each workspace picks the subscription its agents use; without a pick it follows the board default.
  const workspaceSubscriptions = document.getElementById(
    "workspace-subscriptions",
  );
  const workspaceSubscriptionsStatus = document.getElementById(
    "workspace-subscriptions-status",
  );

  let workspaceSubscriptionData = null;
  function workspaceSubscriptionsNote(text, error = false) {
    workspaceSubscriptionsStatus.textContent = text;
    workspaceSubscriptionsStatus.classList.toggle("bad", error);
  }
  let workspaceSubscriptionBusy = false,
    workspaceAddOpen = false,
    workspaceHadSignIn = false;
  // Each row shows its own limits. Adding a subscription stays in this window.
  const workspaceUsage = new Map();
  let workspaceUsageBusy = false,
    workspaceUsageAsked = false;
  async function loadWorkspaceUsage(refresh) {
    const d = workspaceSubscriptionData,
      c = workspaceConnection;
    if (!d || !c || workspaceUsageBusy || (!refresh && workspaceUsageAsked))
      return;
    workspaceUsageAsked = true;
    const rows = (d.accounts || [])
      .filter(
        (a) =>
          (a.provider === "claude" || !a.own || !c.connected) && a.signedIn,
      )
      .map((a) => [a.provider + ":" + a.id, a.provider, a.id]);
    if (c.connected || c.local) rows.push(["chatgpt", "codex", "own"]);
    for (const url of d.customUrls || [])
      rows.push(["custom:" + url.id, url.providers[0] || "claude", url.id]);
    if (!rows.length) return;
    workspaceUsageBusy = true;
    for (const [key] of rows)
      workspaceUsage.set(key, {
        ...(workspaceUsage.get(key) || {}),
        loading: true,
        error: undefined,
      });
    drawWorkspaceSubscriptions();
    await Promise.all(
      rows.map(async ([key, provider, account]) => {
        const reading = await readUsage(provider, account, refresh, RAY);
        if (key === "chatgpt" && reading.error) workspaceUsage.delete(key);
        else workspaceUsage.set(key, reading);
        drawWorkspaceSubscriptions();
      }),
    );
    workspaceUsageBusy = false;
    drawWorkspaceSubscriptions();
  }
  function drawWorkspaceSubscriptions() {
    drawBranchChoice();
    drawSubscriptionLimits();
    const d = workspaceSubscriptionData,
      c = workspaceConnection;
    if (!d || !c) {
      tradRender(loadingSubscriptions(), workspaceSubscriptions);
      return;
    }
    const locked =
      !teamSettings && typeof P !== "undefined" && P?.editEnabled === false;
    const signingIn = subscriptionManager.signingIn(),
      on = branchModel();
    tradRender(
      WorkspaceSubscriptionList({
        team: teamSettings,
        provider: on.provider,
        model: on.model,
        asked:
          quotaData?.provider === on.provider ? quotaData.asked : undefined,
        accounts: d.accounts || [],
        connection: c,
        usage: workspaceUsage,
        locked,
        off: !!(locked || workspaceSubscriptionBusy || signingIn),
        adding: workspaceAddOpen && !signingIn,
        refreshing: workspaceUsageBusy,
        signIn: signingIn
          ? subscriptionManager.signInView(signingIn.provider)
          : null,
        customUrls: d.customUrls || [],
        customForm: subscriptionManager.customView(RAY),
        onCustomKey: (row) => subscriptionManager.openCustom(row),
        onFirst: (key) => void askSubscriptionFirst(key),
        onConnect: connectChatGPT,
        onRefresh: () => {
          // The order follows from the new readings, so it is asked for after them.
          void loadWorkspaceUsage(true).then(() => loadQuota(true));
        },
        onRemove: (a) => void removeWorkspaceSubscription(a),
      }),
      workspaceSubscriptions,
    );
    void loadWorkspaceUsage(false);
  }
  async function loadWorkspaceSubscriptions() {
    const at = RAY;
    try {
      const r = await fetch(
        "/api/board/subscriptions?workspace=" + encodeURIComponent(RAY),
        { cache: "no-store" },
      );
      if (!r.ok) throw Error("Could not load the subscriptions.");
      const data = await r.json();
      if (at !== RAY || !subscriptionWindow.open) return;
      workspaceSubscriptionData = data;
      // Asked again only now: a draw before this answer would read the old list and leave out a new subscription.
      workspaceUsageAsked = false;
      if (teamSettings)
        workspaceConnection = { provider: workspaceSubscriptionData.provider };
      drawWorkspaceSubscriptions();
    } catch (error) {
      tradRender(null, workspaceSubscriptions);
      workspaceSubscriptionsNote("Could not load the subscriptions.", true);
    }
  }
  async function workspaceConnectionPost(action) {
    const r = await withPageToken(
      workspaceApi + "/chatgpt-plan",
      JSON.stringify({ action }),
      AbortSignal.timeout(30000),
    );
    const data = await r.json();
    if (!r.ok) throw Error(data.error || "Could not update the connection.");
    if (data.url) {
      location.assign(data.url);
      return null;
    }
    workspaceConnection = data;
    return data;
  }
  async function reloadWorkspaceConnection() {
    const at = RAY,
      connection = await loadWorkspaceConnection();
    if (at === RAY && subscriptionWindow.open)
      drawWorkspaceConnection(connection);
  }
  /** Owner 1 Jan: this sets only the order. It never moves a branch or the workspace between Claude and GPT. */
  async function askSubscriptionFirst(key) {
    const at = key.indexOf(":"),
      kind = at < 0 ? "codex" : key.slice(0, at),
      id = at < 0 ? "own" : key.slice(at + 1),
      start = !teamSettings && !workspaceConnection?.provider;
    const label = workspaceSubscriptions.querySelector(
      '[data-subscription="' + CSS.escape(key) + '"] strong',
    )?.textContent;
    workspaceSubscriptionBusy = true;
    drawWorkspaceSubscriptions();
    workspaceStatus("");
    workspaceSubscriptionsNote("Saving…");
    try {
      if (
        start &&
        key === "chatgpt" &&
        !(await workspaceConnectionPost("direct"))
      )
        return;
      workspaceSubscriptionData = await subscriptionManager.post({
        action: "use",
        ...(kind === "custom" && !teamSettings ? {} : { provider: kind }),
        account: id,
        workspace: RAY,
      });
      if (
        start &&
        kind === "claude" &&
        !(await workspaceConnectionPost("claude"))
      )
        return;
      if (teamSettings)
        workspaceConnection = { provider: workspaceSubscriptionData.provider };
      else await reloadWorkspaceConnection();
      workspaceSubscriptionsNote(
        (label || "This subscription") +
          (start
            ? " answers this workspace."
            : " is asked first in this workspace."),
      );
      refreshWorkspaceConnectionControls();
    } catch (error) {
      workspaceSubscriptionsNote(error.message, true);
    } finally {
      workspaceSubscriptionBusy = false;
      drawWorkspaceSubscriptions();
    }
  }
  function connectChatGPT() {
    workspaceSubscriptionsNote("Opening ChatGPT…");
    workspaceConnectionPost("connect").then(
      () => drawWorkspaceSubscriptions(),
      (error) => {
        workspaceSubscriptionsNote(error.message, true);
        drawWorkspaceSubscriptions();
      },
    );
  }
  async function removeWorkspaceSubscription(a) {
    if (
      !confirm(
        "Remove " +
          a.label +
          " from this board? " +
          (a.url ? "Its address and key are" : "Its sign-in is") +
          (a.workspace ? " deleted." : " deleted for every workspace."),
      )
    )
      return;
    workspaceSubscriptionBusy = true;
    drawWorkspaceSubscriptions();
    workspaceSubscriptionsNote("Removing…");
    try {
      workspaceSubscriptionData = await subscriptionManager.post({
        action: "remove",
        provider: a.provider || "claude",
        account: a.id,
        workspace: RAY,
      });
      workspaceSubscriptionsNote("Removed " + a.label + ".");
      refreshWorkspaceConnectionControls();
    } catch (error) {
      workspaceSubscriptionsNote(error.message, true);
    } finally {
      workspaceSubscriptionBusy = false;
      drawWorkspaceSubscriptions();
    }
  }
  workspaceSubscriptions.addEventListener("click", (e) => {
    const button = e.target.closest && e.target.closest("button");
    if (!button) return;
    if (button.id === "workspace-add-subscription") {
      workspaceAddOpen = true;
      drawWorkspaceSubscriptions();
    } else if (button.hasAttribute("data-add-cancel")) {
      workspaceAddOpen = false;
      drawWorkspaceSubscriptions();
    } else if (button.dataset.addProvider === "custom") {
      workspaceAddOpen = false;
      subscriptionManager.openCustom();
    } else if (button.dataset.addProvider === "claude") {
      workspaceAddOpen = false;
      void subscriptionManager.signIn("claude", "");
    } else if (button.dataset.addProvider === "chatgpt") {
      if (teamSettings) {
        workspaceAddOpen = false;
        void subscriptionManager.signIn("codex", "");
        return;
      }
      workspaceAddOpen = false;
      connectChatGPT();
    }
  });
  function afterSubscriptionsDraw(now) {
    if (!subscriptionWindow.open) return;
    if (workspaceHadSignIn && !now) {
      workspaceAddOpen = false;
      void loadWorkspaceSubscriptions();
      refreshWorkspaceConnectionControls();
    }
    workspaceHadSignIn = now;
    drawWorkspaceSubscriptions();
  }
  function mirrorSubscriptionsNote(text, error) {
    if (
      subscriptionWindow.open &&
      !document.getElementById("subscriptions-dialog").open
    )
      workspaceSubscriptionsNote(text, error);
  }
  const settingsTabs = [
    ...workspaceSettingsDialog.querySelectorAll("[data-settings-tab]"),
  ].filter(
    (tab) =>
      !teamSettings || !["sharing", "models"].includes(tab.dataset.settingsTab),
  );
  function openSettingsTab(name, focus = false) {
    for (const tab of settingsTabs) {
      const on = tab.dataset.settingsTab === name;
      tab.setAttribute("aria-selected", String(on));
      tab.tabIndex = on ? 0 : -1;
      document.getElementById(tab.getAttribute("aria-controls")).hidden = !on;
      if (on && focus) tab.focus();
    }
    // Owner 19 Dec: Services and People are workspace settings.
    if (name === "people") void loadTeamPeople();
  }
  settingsTabs.forEach((button, i) => {
    button.onclick = () => openSettingsTab(button.dataset.settingsTab);
    button.onkeydown = (e) => {
      const next =
        e.key === "ArrowRight"
          ? (i + 1) % settingsTabs.length
          : e.key === "ArrowLeft"
            ? (i + settingsTabs.length - 1) % settingsTabs.length
            : -1;
      if (next >= 0) {
        e.preventDefault();
        openSettingsTab(settingsTabs[next].dataset.settingsTab, true);
      }
    };
  });
  // The sign-in address is shared across workspaces on this installation.
  const teamAddressForm = document.getElementById("team-address-form");
  async function loadTeamAddress() {
    if (!teamAddressForm) return;
    const input = teamAddressForm.elements.address,
      out = teamAddressForm.querySelector("output");
    const show = (d) => {
      input.value = d.address || "";
      input.placeholder = d.fallback || "No address yet";
      out.textContent = !d.enabled
        ? "Teammate logins are switched off: only you can sign in to this board."
        : !d.address && d.fallback
          ? "Sign-in uses " + d.fallback + "."
          : "";
    };
    teamAddressForm.onsubmit = (e) => e.preventDefault();
    input.disabled = typeof P !== "undefined" && P?.editEnabled === false;
    try {
      const r = await fetch("/api/board/team-address", { cache: "no-store" });
      const d = await r.json();
      if (!r.ok) throw Error(d.error || "Unavailable");
      show(d);
    } catch (e) {
      out.textContent = e.message;
    }
    input.onchange = async () => {
      out.textContent = "Saving…";
      try {
        const r = await withPageToken(
          "/api/board/team-address",
          JSON.stringify({ address: input.value.trim() }),
        );
        const d = await r.json();
        if (!r.ok) throw Error(d.error || "Not saved");
        show(d);
        if (d.address) out.textContent = "Saved.";
      } catch (e) {
        out.textContent = e.message;
      }
    };
  }
  /** Which provider this workspace starts on: the pick in the subscriptions window and the Models tab both need it. */
  async function loadWorkspaceConnection() {
    const r = await fetch(workspaceApi + "/chatgpt-plan", {
      cache: "no-store",
    });
    if (!r.ok)
      throw Error(
        r.status === 403
          ? "Open the board on the computer running Apetown to change the model connection."
          : "Could not load the model connection.",
      );
    return r.json();
  }
  // Owner 31 Dec: the subscriptions stand in the window the usage label opens, not in Settings.
  function openSubscriptionWindow(outcome) {
    if (!seesSubscriptions || subscriptionWindow.open) return;
    subscriptionManager.closeCustom();
    workspaceAddOpen = false;
    workspaceConnection = null;
    workspaceSubscriptionData = null;
    workspaceStatus("");
    workspaceSubscriptionsNote("");
    subscriptionWindow.showModal();
    drawWorkspaceSubscriptions();
    void loadQuota(true);
    void loadWorkspaceSubscriptions();
    if (teamSettings) return;
    reloadWorkspaceConnection().then(
      () => {
        if (outcome === "connected")
          workspaceSubscriptionsNote(
            "ChatGPT is connected. It answers branches that run on a GPT model.",
          );
        else if (outcome === "direct")
          workspaceStatus("ChatGPT is active in this workspace.");
        else if (outcome === "codex")
          workspaceStatus("This workspace is using the Codex sign-in.");
        else if (outcome === "claude")
          workspaceStatus("Claude is active in this workspace.");
      },
      (error) => {
        tradRender(null, workspaceSubscriptions);
        workspaceStatus(error.message, true);
      },
    );
  }
  subscriptionWindow.querySelector("[data-close]").onclick = () =>
    subscriptionWindow.close();
  function openWorkspaceSettings() {
    if (workspaceSettingsDialog.open) return;
    workspaceNameInput.value =
      document.getElementById("pick-name").textContent || RAY;
    workspaceNameInput.disabled = workspaceReplyLanguage.disabled =
      !teamSettings && (TASK_BOARD || P?.editEnabled === false);
    for (const { field, input } of workspaceBriefInputs) {
      input.value = P?.[field] || "";
      input.disabled = !P || workspaceNameInput.disabled;
    }

    workspaceGeneralNote("");
    workspaceModelTools.hidden = true;
    const controls = workspaceChatSettings.querySelectorAll("input");
    for (const input of controls) input.disabled = true;
    const feedback = workspaceChatSettings.querySelector("output");
    feedback.textContent = "";
    feedback.classList.remove("bad");
    workspaceSettingsDialog.showModal();
    openSettingsTab("general");
    if (!teamSettings) void loadTeamAddress();
    const modelsStatus = document.getElementById("settings-models-status");
    modelsStatus.textContent = "";
    if (!teamSettings) {
      void loadSpeechService();
      loadWorkspaceConnection().then(
        (connection) => {
          workspaceModelTools.hidden = !connection.provider;
          if (connection.provider) void loadModelDefaults();
        },
        (error) => {
          modelsStatus.textContent = error.message;
          modelsStatus.classList.add("bad");
        },
      );
    }
    fetch(workspaceApi + "/settings", { cache: "no-store" })
      .then(async (r) => {
        const data = await r.json();
        if (!r.ok) throw Error(data.error || "Could not load the chat limits.");
        for (const input of controls) {
          input.value = data[input.name];
          input.disabled = !teamSettings && P?.editEnabled === false;
        }
        workspaceReplyLanguage.value = data.replyLanguage || "";
      })
      .catch((error) => {
        feedback.textContent = error.message;
        feedback.classList.add("bad");
      });
  }
  function restoreWorkspaceSettings() {
    const url = new URL(location.href);
    if (url.searchParams.get("workspaceSettings") !== "1") return;
    const outcome = url.searchParams.get("gpt");
    url.searchParams.delete("workspaceSettings");
    url.searchParams.delete("gpt");
    history.replaceState(history.state, "", url);
    if (outcome) openSubscriptionWindow(outcome);
    else openWorkspaceSettings();
  }

  const subscriptionManager = mountSubscriptions({
    workspace: teamSettings ? RAY : undefined,
    withPageToken,
    onCustom: () => {
      if (!subscriptionWindow.open) return;
      void loadWorkspaceSubscriptions();
      if (!teamSettings) void reloadWorkspaceConnection().catch(() => {});
      refreshWorkspaceConnectionControls();
    },
    onDraw: afterSubscriptionsDraw,
    onNote: mirrorSubscriptionsNote,
    onChange: () => {
      if (!subscriptionWindow.open) void refreshSubscriptionQuota();
    },
  });

  function refreshWorkspaceConnectionControls() {
    workspaceModels = workspaceCatalog = undefined;
    parallelModel.removeAttribute("data-chat");
    if (!deliveryData?.connected && !TASK_BOARD) void loadDeliveryBoard();
    const chat = activeChat ? loadParallelChat() : undefined;
    if (!chat && TASK_BOARD) {
      modelLoaded = false;
      ensureModel();
    } else if (!chat) showPendingModel();
    void refreshSubscriptionQuota(chat);
  }
  const loadTeamPeople = mountTeamPeople(
    document.getElementById("people-list"),
    () => workspaceApi + "/people",
    withPageToken,
  );
  // Owner 19 Dec: the workspace repository and every service are tabs of the sidebar, not windows.
  let workspaceRepo = null,
    workspaceRepoError = "";
  async function loadWorkspaceRepo(skip = 0) {
    const at = RAY;
    try {
      const r = await fetch(workspaceApi + "/repo?skip=" + skip, {
        cache: "no-store",
      });
      if (!r.ok) throw Error("Could not load the workspace repository.");
      const d = (await r.json()).repo;
      if (at !== RAY) return;
      workspaceRepo =
        skip && workspaceRepo
          ? {
              ...workspaceRepo,
              commits: workspaceRepo.commits.concat(d.commits),
              more: d.more,
            }
          : d;
      workspaceRepoError = "";
    } catch (error) {
      workspaceRepo = null;
      workspaceRepoError = error.message;
    }
    renderProjectDetails();
  }
  function workspaceRepoNodes() {
    const projects = (deliveryData?.projects || []).map((p) => {
      const d = detailCache.get(p.id + ":code");
      return { id: p.id, title: p.title, repo: d?.repo, error: d?.error };
    });
    return [
      WorkspaceRepo({
        repo: workspaceRepo,
        error: workspaceRepoError,
        ray: RAY,
        projects,
      }),
    ];
  }
  async function loadServices() {
    if (servicesLoading) return;
    servicesLoading = true;
    const at = RAY;
    const load = async (remote) => {
      if (remote && window.__arpehMe?.guest) return;
      try {
        const route = remote
          ? "/api/rays/" + encodeURIComponent(RAY) + "/remote-services"
          : "/api/board/shared/services?project=" + encodeURIComponent(RAY);
        const response = await fetch(route, {
          cache: "no-store",
          signal: AbortSignal.timeout(remote ? 13000 : 6500),
        });
        if (remote && response.status === 403) {
          serverServices = [];
          serverError = "";
          return;
        }
        if (!response.ok) throw Error();
        const data = await response.json();
        if (at !== RAY) return;
        if (remote) {
          serverServices = data.services.map((s) => ({ ...s, ray: RAY }));
          serverError = "";
        } else {
          boardServices = (data.projects || []).flatMap((g) =>
            g.services
              .filter((s) => s.managed || s.approved || s.status !== "stopped")
              .map((s) => ({
                ...s,
                ray: g.ray,
                host: "local",
                localHost: data.localHost,
                checkedAt: new Date().toISOString(),
              })),
          );
          publicApps = (data.published || []).map((s) => ({
            ...s,
            ray: RAY,
            host: "public",
            name: s.site,
            label: s.site,
            address: s.url,
            logs: false,
          }));
          boardServicesError = "";
        }
      } catch {
        if (at !== RAY) return;
        if (remote) {
          serverServices = serverServices.map((s) => ({
            ...s,
            status: "unknown",
            pid: null,
            controls: null,
            outdated: false,
            issue: null,
            logs: false,
            dashboard: null,
            checkedAt: new Date().toISOString(),
          }));
          serverError = "Server status unknown. Check the private connection.";
        } else {
          boardServices = [];
          publicApps = [];
          boardServicesError = "Local services unavailable.";
        }
      } finally {
        renderProjectDetails();
      }
    };
    try {
      await Promise.all([load(false), load(true)]);
    } finally {
      if (at === RAY) {
        servicesLoading = false;
        servicesCheckedAt = Date.now();
      }
      renderProjectDetails();
    }
  }
  /** The project a service belongs to: started from its agent's checkout or from its repository. */
  function serviceProject(service) {
    if (service.binding || service.host === "public")
      return deliveryData?.projects.find((p) => p.id === service.project);
    const dir = (service.directory || "")
      .split(String.fromCharCode(92))
      .join("/");
    return deliveryData?.projects.find(
      (p) =>
        dir.includes("/chats/" + p.id + "/") ||
        (p.repository &&
          (dir === p.repository || dir.startsWith(p.repository + "/"))),
    );
  }
  // Owner 26 Dec: a status check replaced the whole list up to three times, and a click made in that moment was lost.
  // The rows stay in place and only what changed in them is drawn.
  function drawServices(project) {
    let list = projectDetails.firstElementChild;
    if (!list?.hasAttribute("data-services-pane")) {
      list = document.createElement("div");
      list.setAttribute("data-services-pane", "");
      projectDetails.replaceChildren(list);
    }
    projectDetails.rendered = null;
    tradRender(<div>{servicesNodes(project).filter(Boolean)}</div>, list);
  }
  const uploadsScope = () =>
    access ? "/api/team/project" : "/api/rays/" + encodeURIComponent(RAY);
  async function loadUploads() {
    if (uploadsLoading) return;
    uploadsLoading = true;
    const at = RAY;
    try {
      const items = await readUploads(uploadsScope());
      if (at !== RAY) return;
      uploads = items;
      uploadsFailed = false;
    } catch {
      if (at === RAY) uploadsFailed = true;
    } finally {
      if (at === RAY) {
        uploadsLoading = false;
        uploadsCheckedAt = Date.now();
        renderProjectDetails();
      }
    }
  }
  /** Reads what the Files and Services tabs would hold, so each stands in the row only where it has something. */
  function loadTabFacts() {
    if (TASK_BOARD) return;
    if (Date.now() - uploadsCheckedAt > 14000) void loadUploads();
    if (!access && Date.now() - servicesCheckedAt > 60000) void loadServices();
  }
  /** The files attached in the chats of the selected project, or of the whole workspace. */
  function placeUploads(project) {
    return (uploads || []).filter(
      (item) => workspaceView || item.project === project?.id,
    );
  }
  function drawUploads(project) {
    if (projectDetails.firstElementChild !== uploadsHost)
      projectDetails.replaceChildren(uploadsHost);
    projectDetails.rendered = null;
    showUploads(uploadsHost, {
      place: workspaceView ? RAY : project.id,
      ray: RAY,
      scope: uploadsScope(),
      items: uploads && placeUploads(project),
      failed: uploadsFailed,
      projectTitle: (id) =>
        (workspaceView &&
          deliveryData?.projects.find((item) => item.id === id)?.title) ||
        "",
    });
  }
  /** What runs from the selected project, or from the whole workspace, each with the project it belongs to. */
  function placeServices(project) {
    return foldForwards(
      foldPublished([
        ...publicApps,
        ...serverServices,
        ...(boardServices || []),
      ]),
    )
      .map((service) => ({ service, owner: serviceProject(service) }))
      .filter(
        ({ owner }) => workspaceView || (!!project && owner?.id === project.id),
      );
  }
  function servicesNodes(project) {
    const groups = new Map();
    for (const { service, owner } of placeServices(project)) {
      const key = owner?.id || "workspace";
      if (!groups.has(key))
        groups.set(key, {
          key,
          title: workspaceView ? owner?.title || "Workspace" : "",
          services: [],
        });
      groups.get(key).services.push(service);
    }
    const nodes = [
      <div key="bar" class="pane-bar">
        {servicesChecked() && !servicesLoading ? (
          <small key="checked" class="mute">
            {"Checked " +
              new Date(servicesChecked()).toLocaleTimeString([], {
                hour: "2-digit",
                minute: "2-digit",
              })}
          </small>
        ) : null}
        <button
          key="refresh"
          type="button"
          data-services-refresh="1"
          disabled={servicesLoading}
        >
          {servicesLoading ? "Checking…" : "Refresh status"}
        </button>
      </div>,
    ];
    if (boardServicesError || serverError)
      nodes.push(
        <p key="error" class="bad">
          {[boardServicesError, serverError].filter(Boolean).join(" ")}
        </p>,
      );
    if (
      groups.size ||
      (!servicesLoading && boardServices && !boardServicesError && !serverError)
    )
      nodes.push(
        ...serviceGroups([...groups.values()], (list) =>
          serviceRowNodes({ projects: [{ ray: list[0].ray, services: list }] }),
        ),
      );
    return nodes;
  }
  workspaceSettingsButton.onclick = () => openWorkspaceSettings();
  // Owner 10 Dec: subscriptions have their own window, opened from the app settings and from a workspace's settings.
  const subscriptionsDialog = document.getElementById("subscriptions-dialog");
  function openSubscriptions() {
    subscriptionManager.open();
    if (!subscriptionsDialog.open) subscriptionsDialog.showModal();
  }
  subscriptionsDialog.querySelector("[data-close]").onclick = () =>
    subscriptionsDialog.close();
  subscriptionsDialog.addEventListener("close", () => {
    if (subscriptionWindow.open) void loadWorkspaceSubscriptions();
  });
  document.addEventListener("click", (e) => {
    if (e.target.closest && e.target.closest("[data-open-subscriptions]")) {
      e.preventDefault();
      openSubscriptions();
    }
  });
  workspaceSettingsDialog.querySelector("[data-close]").onclick = () =>
    workspaceSettingsDialog.close();
  document.getElementById("workspace-refresh-models").onclick = async (e) => {
    const button = e.currentTarget,
      output = workspaceModelTools.querySelector("output");
    button.disabled = true;
    output.classList.remove("bad");
    output.textContent = "Refreshing…";
    try {
      const [r, defaults] = await Promise.all([
        withPageToken(
          workspaceApi + "/model",
          JSON.stringify({ refresh: true }),
          AbortSignal.timeout(180000),
        ),
        loadModelDefaults(true),
      ]);
      const data = await r.json();
      if (!r.ok) throw Error(data.error || "Could not refresh the models.");
      // Owner 22 Dec: what the refresh could not read, or an outdated Codex, is said in plain words.
      const notes = [
        ...new Set([...(data.notes || []), ...(defaults?.notes || [])]),
      ];
      // Owner 25 Dec: every model of every signed-in subscription is listed; the chat menu keeps the newest of each kind.
      const lists = data.lists || [],
        box = document.getElementById("workspace-model-lists"),
        total = new Set(lists.flatMap((s) => s.models.map((m) => m.id))).size;
      box.hidden = !lists.length;
      tradRender(
        <>
          {lists.flatMap((s, i) => [
            <dt key={"t" + i} data-no-translate="">
              {s.provider + " · " + s.label}
            </dt>,
            <dd key={"d" + i} data-no-translate="">
              {s.models.map((m) => m.name).join(", ") ||
                "No models could be read"}
            </dd>,
          ])}
        </>,
        box,
      );
      output.textContent =
        (lists.length
          ? total + " models. The chat menu shows the newest of each kind"
          : currentModels(data.models || []).length + " models") +
        (notes.length ? ". " + notes.join(" ") : "");
      output.classList.toggle("bad", notes.length > 0);
      workspaceModels = Promise.resolve(data);
      workspaceCatalog = data;
      if (activeChat) {
        const id = activeChat;
        await populateChatModels(
          parallelModel,
          activeChatData?.model,
          () => activeChat === id,
        );
        if (activeChat === id)
          modelEfforts(
            parallelEffort,
            activeChatData?.model,
            activeChatData?.effort,
          );
      } else if (TASK_BOARD) {
        modelLoaded = false;
        ensureModel();
      } else showPendingModel();
    } catch (error) {
      output.textContent = error.message;
      output.classList.add("bad");
    } finally {
      button.disabled = false;
    }
  };
  // Owner 22 Dec: next to Refresh models, the model and thinking level new workspaces start on (board-wide, owner only).
  const modelDefaultsForm = () => document.getElementById("model-defaults");
  const effortName = (e) =>
    e ? e[0].toUpperCase() + e.slice(1) : "Model default";
  function drawModelDefaults(data) {
    const form = modelDefaultsForm();
    if (!form) return;
    form.hidden = false;
    for (const provider of ["claude", "codex"]) {
      const pick = data[provider] || {},
        models = data.models?.[provider] || [];
      const modelSelect = form.querySelector(`[name=${provider}-model]`),
        effortSelect = form.querySelector(`[name=${provider}-effort]`);
      tradRender(
        <>
          {models.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name}
            </option>
          ))}
        </>,
        modelSelect,
      );
      modelSelect.value = pick.model;
      const efforts = models.find((m) => m.id === pick.model)?.efforts || [];
      tradRender(
        <>
          {["", ...efforts].map((e) => (
            <option key={e || "default"} value={e}>
              {effortName(e)}
            </option>
          ))}
        </>,
        effortSelect,
      );
      effortSelect.value = efforts.includes(pick.effort) ? pick.effort : "";
    }
  }
  async function loadModelDefaults(refresh = false) {
    const form = modelDefaultsForm();
    if (!form || access) return null;
    try {
      const r = refresh
        ? await withPageToken(
            "/api/board/model-defaults",
            JSON.stringify({ refresh: true }),
            AbortSignal.timeout(180000),
          )
        : await fetch("/api/board/model-defaults", { cache: "no-store" });
      if (!r.ok) {
        form.hidden = true;
        return null;
      }
      const data = await r.json();
      drawModelDefaults(data);
      return data;
    } catch {
      form.hidden = true;
      return null;
    }
  }
  if (modelDefaultsForm()) {
    modelDefaultsForm().onsubmit = (e) => e.preventDefault();
    modelDefaultsForm().onchange = async (e) => {
      const form = modelDefaultsForm(),
        provider = e.target.name.split("-")[0],
        out = form.querySelector("output");
      const model = form.querySelector(`[name=${provider}-model]`).value,
        effort = form.querySelector(`[name=${provider}-effort]`).value;
      out.classList.remove("bad");
      out.textContent = "Saving…";
      try {
        const r = await withPageToken(
          "/api/board/model-defaults",
          JSON.stringify({ [provider]: { model, effort } }),
          AbortSignal.timeout(30000),
        );
        const data = await r.json();
        if (!r.ok) throw Error(data.error || "Could not save.");
        drawModelDefaults(data);
        out.textContent = "Saved";
      } catch (error) {
        out.textContent = error.message;
        out.classList.add("bad");
      }
    };
  }
  // The key of the speech service: only the owner of the board sees this form, and the key never comes back.
  const speechForm = () => document.getElementById("speech-service");
  function drawSpeechService(data) {
    const form = speechForm();
    form.hidden = false;
    form.querySelector("[data-speech-state]").textContent = !data.set
      ? "Uses the browser's own recognition. Add a Fish Audio key to use the recognition VelenieBot has."
      : {
          ready: "Uses Fish Audio.",
          low: "The Fish Audio account is low on credit, so dictation uses the browser's own recognition.",
          unreadable:
            "This Fish Audio key may not read the account's balance. Dictation costs credit, so it uses the browser's own recognition. The personal agent speaks with Fish Audio's free voice model.",
          "voice only":
            "On this board the Fish Audio key is used only for the personal agent's free voice. Dictation costs credit, so it uses the browser's own recognition.",
          refused:
            "Fish Audio does not accept the saved key, so dictation uses the browser's own recognition.",
        }[data.state] ||
        "Fish Audio does not answer now, so dictation uses the browser's own recognition.";
    form.querySelector("[data-speech-remove]").hidden = !data.set;
  }
  async function loadSpeechService() {
    const form = speechForm();
    if (!form || access) return;
    try {
      const r = await fetch("/api/board/speech-service", { cache: "no-store" });
      if (!r.ok) throw Error();
      drawSpeechService(await r.json());
    } catch {
      form.hidden = true;
    }
  }
  async function saveSpeechKey(key, done) {
    const form = speechForm(),
      out = form.querySelector("output"),
      buttons = form.querySelectorAll("button");
    out.classList.remove("bad");
    out.textContent = key ? "Testing the key\u2026" : "Removing\u2026";
    buttons.forEach((b) => (b.disabled = true));
    try {
      const r = await withPageToken(
        "/api/board/speech-service",
        JSON.stringify({ key }),
        AbortSignal.timeout(20000),
      );
      const data = await r.json();
      if (!r.ok) throw Error(data.error || "Could not save the key.");
      form.elements.namedItem("key").value = "";
      drawSpeechService(data);
      dictation.refresh();
      out.textContent = done;
    } catch (error) {
      out.textContent = error.message;
      out.classList.add("bad");
    } finally {
      buttons.forEach((b) => (b.disabled = false));
    }
  }
  if (speechForm()) {
    speechForm().onsubmit = (e) => {
      e.preventDefault();
      const field = speechForm().elements.namedItem("key"),
        key = field.value.trim();
      if (!key) return field.focus();
      void saveSpeechKey(key, "Fish Audio accepted the key. It is saved.");
    };
    speechForm().querySelector("[data-speech-remove]").onclick = () =>
      void saveSpeechKey("", "The key is removed.");
  }
  workspaceChatSettings.onsubmit = (e) => e.preventDefault();
  workspaceChatSettings.onchange = async (e) => {
    const input = e.target;
    if (input.disabled || !input.reportValidity()) return;
    const feedback = workspaceChatSettings.querySelector("output");
    input.disabled = true;
    feedback.classList.remove("bad");
    feedback.textContent = "Saving…";
    try {
      const data = await post(workspaceApi + "/settings", {
        [input.name]: Number(input.value),
      });
      input.value = data[input.name];
      feedback.textContent = "Saved";
    } catch (error) {
      feedback.textContent = error.message;
      feedback.classList.add("bad");
    } finally {
      input.disabled = false;
    }
  };

  const assignments = FRAMED
    ? { follow() {} }
    : watchAssignments(RAY, (id) => openDecision(RAY, id, false, false, true));
  /** Opens an address as a step of its own, on the page beside the personal agent. */
  const goTo = (href) => {
    history.pushState(
      { pane: linkedPane(new URL(href, location.href)) },
      "",
      href,
    );
    dispatchEvent(new PopStateEvent("popstate", { state: history.state }));
  };
  /** A forwarded document, in its own workspace when that is another one. */
  const openForwarded = (ray, ref) => {
    if (!dropsEdits()) return;
    if (ray !== RAY)
      openPlace(
        {
          ray,
          project: /^(?:repo|artifact):([^/]+)/.exec(ref)?.[1] ?? "",
          card: "",
        },
        { pane: "overview" },
      );
    void openSourceInPanel(ref);
  };
  const openLetters = (person) =>
    showLetters(person, {
      openDecision: (ray, id) => openDecision(ray, id, false, false, true),
      openDocument: openForwarded,
      post: projectAction,
      reply: (name) => tellPersonal({ text: "Write to " + name + ": " }),
    });
  const notices =
    access || TASK_BOARD || window.__arpehMe?.projectId
      ? null
      : watchNotices({
          home: HOME,
          openLink: (href) =>
            FRAMED ? window.parent.__arpehPage?.go(href) : goTo(href),
          openDecision: (ray, id) =>
            FRAMED
              ? window.parent.__arpehPage?.decision(ray, id)
              : openDecision(ray, id, false, false, true),
          openDocument: (ray, ref) =>
            FRAMED
              ? window.parent.__arpehPage?.document(ray, ref)
              : openForwarded(ray, ref),
          openLetters: (person) =>
            FRAMED
              ? window.parent.__arpehPage?.letters(person)
              : openLetters(person),
          enlarge: FRAMED
            ? () => window.parent.__arpehPage?.enlarge()
            : undefined,
          silent: FRAMED && !HOME,
          post: projectAction,
          talking: () => conversation.on() || !!agentPane?.talking(),
          chat: () =>
            personalOpen || !activeChat ? "" : RAY + "/" + activeChat,
          news: FRAMED ? null : document.getElementById("agent-news"),
          covered: () => !!agentPane?.inSight(),
          changed() {
            tree?.paint();
            agentPane?.notices(notices?.unseen() ?? 0);
          },
        });
  if (notices) {
    const { reports } = notices;
    reports.onclick = parallelLog.onclick;
    reports.addEventListener("click", (event) => {
      if (event.target.closest("a,button")) reports.closest("dialog")?.close();
    });
    reports.addEventListener("click", openReplyLink);
    reports.addEventListener("click", openShownReply);
    reports.addEventListener("click", continueFromTurn);
    reports.addEventListener("click", deleteFromTurn);
  }
  // The personal conversation is private: a message that starts with a name goes to that teammate, and a name inside one calls
  // them once it is passed on to a chat. It offers everyone this person can write to.
  if (notices)
    mountMentions(chatBox.lines, chatText, () => (personalOpen ? "*" : RAY));
  // Browser notifications for turn ends and failed checks (see turn-notify-client.ts).
  const notifyBell = document.getElementById("notify-bell");
  const NOTIFY_KEY = "apetown-notify";
  const notifySeen = new Map();
  let notifyTimer = 0,
    notifyPrimed = false;
  const notifySupported = () => "Notification" in window;
  const notifyOn = () =>
    notifySupported() &&
    Notification.permission === "granted" &&
    localStorage.getItem(NOTIFY_KEY) === "on";
  function paintNotifyBell() {
    if (!notifyBell) return;
    const on = notifyOn(),
      denied = notifySupported() && Notification.permission === "denied";
    notifyBell.setAttribute("aria-pressed", String(on));
    notifyBell.title = !notifySupported()
      ? "Notifications need this board added to the Home Screen"
      : denied
        ? "Notifications are blocked in this browser's site settings"
        : on
          ? "Notifications on"
          : "Notifications off";
  }
  function chatOnScreen(id) {
    if (
      document.visibilityState !== "visible" ||
      VIEW !== "project" ||
      activeChat !== id
    )
      return false;
    return (
      TASK_BOARD ||
      personalOpen ||
      wideLayout.matches ||
      paneName() === "chat" ||
      (ONE_CHAT && !workspaceView && !!(selectedCard || selectedItem))
    );
  }
  async function showTurnNotice(chat, body, turn) {
    const title =
      deliveryData?.projects?.find((item) => item.id === chat.projectId)
        ?.title ||
      chat.title ||
      RAY;
    const data = {
      ray: RAY,
      chat: chat.id,
      project: chat.projectId || "",
      turn,
    };
    const options = { body, tag: "turn-" + chat.id + "-" + turn, data };
    try {
      const shown = new Notification(title, options);
      shown.onclick = () => {
        window.focus();
        shown.close();
        openTurnNotice(data);
      };
      return;
    } catch {}
    // Android and Home Screen apps on iPhone: only the service worker may show one.
    try {
      await (
        await navigator.serviceWorker?.ready
      )?.showNotification(title, options);
    } catch {}
  }
  function openTurnNotice(data) {
    if (!data?.chat || access || TASK_BOARD) return;
    openPlace(
      { ray: data.ray, project: data.project || "", card: "" },
      { topic: data.project ? data.chat : "" },
    );
    focusedAgentTurn = data.turn || "";
    if (activeChatData) revealAgentTurn();
  }
  async function pollTurnNotices() {
    if (!notifyOn()) return;
    let chats;
    try {
      chats =
        (await (await fetch(chatListUrl, { cache: "no-store" })).json())
          .chats || [];
    } catch {
      return;
    }
    for (const chat of chats) {
      if (!chat.projectId && !TASK_BOARD) continue;
      const was = notifySeen.get(chat.id) || {},
        now = {
          ended: chat.ended?.turn || "",
          checks: chat.checks?.turn || "",
        };
      notifySeen.set(chat.id, now);
      if (!notifyPrimed || chatOnScreen(chat.id)) continue;
      if (now.checks && now.checks !== was.checks && chat.checks.failed > 0) {
        const n = chat.checks.failed;
        void showTurnNotice(
          chat,
          n + (n === 1 ? " check failed" : " checks failed"),
          now.checks,
        );
      } else if (now.ended && now.ended !== was.ended) {
        void showTurnNotice(chat, chat.ended.line || "Turn ended", now.ended);
      }
    }
    notifyPrimed = true;
  }
  function startTurnNotices() {
    clearInterval(notifyTimer);
    notifySeen.clear();
    notifyPrimed = false;
    paintNotifyBell();
    if (!notifyOn()) return;
    void pollTurnNotices();
    notifyTimer = setInterval(pollTurnNotices, 10000);
  }
  notifyBell?.addEventListener("click", async () => {
    if (!notifySupported()) {
      paintNotifyBell();
      return;
    }
    if (Notification.permission === "default") {
      const answer = await Notification.requestPermission().catch(
        () => "default",
      );
      localStorage.setItem(NOTIFY_KEY, answer === "granted" ? "on" : "off");
    } else if (Notification.permission === "granted") {
      localStorage.setItem(NOTIFY_KEY, notifyOn() ? "off" : "on");
    }
    startTurnNotices();
  });
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker
      .register("/board/sw.js", { scope: "/board/" })
      .catch(() => {});
    navigator.serviceWorker.addEventListener("message", (event) => {
      if (event.data?.openTurn) openTurnNotice(event.data.openTurn);
    });
  }
  // A notification clicked with no board open starts one at ?chat=<id>&turn=<id>.
  (() => {
    const q = new URLSearchParams(location.search),
      chat = q.get("chat");
    if (!chat) return;
    const data = {
      ray: RAY,
      chat,
      turn: q.get("turn") || "",
      project: q.get("project") || "",
    };
    history.replaceState(history.state, "", location.pathname);
    let tries = 0;
    const wait = setInterval(() => {
      if (
        ++tries > 40 ||
        (deliveryData && parallelChats.some((item) => item.id === chat))
      ) {
        clearInterval(wait);
        if (tries <= 40) openTurnNotice(data);
      }
    }, 250);
  })();
  if (notifyBell && !FRAMED) startTurnNotices();

  const oldLibrary = {
    "#project-documents": "docs",
    "#project-decisions": "decisions",
  }[location.hash];
  if (VIEW === "project" && oldLibrary) {
    VIEW = oldLibrary;
    history.replaceState(history.state, "", placeHref(VIEW));
  }
  if (access) {
    const openSearch = mountSearch(access.account);
    document.getElementById("scoped-search").onclick = () => openSearch();
  }
  if (treeHost)
    tree = mountTree({
      host: treeHost,
      shell: document.querySelector(".board-shell"),
      toggle: pickBtn,
      place: () => ({
        ...place(),
        topic: workspaceView ? "" : ownRowChat(),
        turn:
          (messageOpen() === messageThread.id && messageThread.root) ||
          messageOpen(),
      }),
      // While another workspace loads, its rights are not known yet: the tree keeps the row it had.
      canCreate: () => mayCreate,
      needs: () =>
        allQuestions.reduce((sum, group) => sum + group.questions.length, 0),
      openNeeds: () => openList("needs"),
      go: (next) => openPlace(next, { pane: firstPane(next) }),
      near: (next) => void prefetch(next),
      personal: () =>
        access || window.__arpehMe?.projectId
          ? null
          : personalOpen || agentWide,
      openPersonal: () => void openPersonal(),
      notices: () => notices?.unseen() ?? 0,
      reading: () =>
        !personalOpen && !messageOpen() && chatOnScreen(activeChat),
    });
  /** Beside the personal agent a workspace or project opens as its page, unless its chat has something new. */
  function firstPane(next) {
    if (ONE_CHAT)
      return next.turn || (next.topic && !next.card && !next.item)
        ? "chat"
        : "overview";
    // An item opens as its page; its log stands beside it or one press away.
    if (next.item || (next.card && !next.topic)) return "overview";
    if (!agentPane?.on() || next.topic) return "chat";
    const home = treeList.find((item) => item.ray === next.ray),
      row = next.project
        ? home?.projects.find((item) => item.id === next.project)
        : home;
    return row?.unread ? "chat" : "overview";
  }
  if (treeHost && !TASK_BOARD && !window.__arpehMe?.projectId) {
    // A link pressed in the pane is pressed again here, so it opens as it would from a chat of this page.
    const relay = document.createElement("span");
    relay.hidden = true;
    document.body.append(relay);
    relay.addEventListener("click", openReplyLink);
    window.__arpehPage = {
      open(link) {
        const copy = document.importNode(link, true);
        copy.removeAttribute("id");
        relay.replaceChildren(copy);
        copy.click();
      },
      go: goTo,
      document: openForwarded,
      letters: openLetters,
      page: pageNow,
      target: openMessageTarget,
      quoted: showOriginal,
      enlarge: () => void openPersonal(),
      answered: (id) => agentPane?.answered(id),
      heard: () => agentPane?.paint(),
      decision: (ray, id) => openDecision(ray, id, false, false, true),
    };
    agentPane = mountPersonalPane({
      address: () =>
        "/board/p/" + encodeURIComponent(RAY) + "?personal=1&beside=1",
      changed(on) {
        if (on && (personalOpen || personalOpening)) {
          const url = new URL(location.href);
          url.searchParams.delete("personal");
          history.replaceState({ ...history.state, personal: false }, "", url);
          openPlace(place(), { push: false, pane: paneName() });
        } else if (!on && agentWide) {
          setAgentWide(false);
          void openPersonal({ push: false });
        }
      },
      full: () => void openPersonal(),
      toggled: () => notices?.paint(),
    });
    const listen = dictation.toggle;
    dictation.toggle = (...args) => {
      agentPane.quiet();
      return listen.apply(dictation, args);
    };
  } else {
    document.getElementById("personal-pane")?.remove();
    document.getElementById("personal-open")?.remove();
    document.getElementById("agent-news")?.remove();
  }
  if (FRAMED) {
    followPageLook();
    window.__arpehPersonal = {
      add: takeWords,
      destination: showDestination,
      focus: () => personalScreen.focus(),
      talking: () => conversation.on(),
      stop: () => {
        if (conversation.on()) conversation.stop("", "press");
      },
    };
    // The button in the corner shows a running voice conversation while the window is closed.
    new MutationObserver(() => window.parent.__arpehPage?.heard()).observe(
      dictationStatus,
      { childList: true, characterData: true, subtree: true, attributes: true },
    );
    document.addEventListener("click", (e) => {
      if (e.target.closest?.("[data-agent-size]"))
        window.parent.__arpehPage?.enlarge();
    });
    document.addEventListener(
      "click",
      (e) => {
        const link = e.target.closest?.("a[href]");
        if (
          !link ||
          e.ctrlKey ||
          e.metaKey ||
          e.shiftKey ||
          e.altKey ||
          e.button ||
          link.hasAttribute("download") ||
          link.getAttribute("href").startsWith("#") ||
          link.closest(".notice-row,.quote-ref")
        )
          return;
        const url = new URL(link.href);
        if (link.target === "_blank" && url.origin !== location.origin) return;
        if (url.pathname.includes("/chat-images/")) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        if (HOME && ["http:", "https:"].includes(url.protocol))
          window.parent.location.assign(link.href);
        else window.parent.__arpehPage?.open(link);
      },
      true,
    );
  }
  mountQuoteButton(
    [
      parallelLog,
      projectDetails,
      pbody,
      listBody,
      rpm,
      notices?.reports,
    ].filter(Boolean),
    (area) =>
      // Inside the personal agent only its own messages can be selected. They stay in this chat.
      ONE_CHAT && !personalOpen
        ? canTalk()
        : area === parallelLog && !!activeChat && !compose.hidden,
    (quotes) =>
      addQuotes(
        quotes.map((quote) => ({
          ...quote,
          ...quotedFrom(
            activeChatData?.turns.find((turn) => turn.id === quote.turn),
            quote.part,
          ),
        })),
      ),
    {
      allowed: showsElsewhere,
      quote: (quotes) =>
        void quoteElsewhere(
          quotes
            .filter((quote) => quote.part === "reply")
            .map((quote) =>
              replyEmbedLine(replyHref(quote.turn), ...endsOf(quote.text)),
            ),
        ),
    },
  );
  load(true);
  if (!FRAMED) {
    tabs();
    restoreWorkspaceChat();
    loadDeliveryBoard();
  }
  setInterval(() => {
    if (VIEW === "docs" && !document.hidden) loadDocs();
  }, 15000);
  showView(VIEW, false);
  restoreWorkspaceSettings();
  {
    const query = new URLSearchParams(location.search),
      documentRef = query.get("doc"),
      edit = query.get("editDoc") === "1";
    // From a board-wide page, such as Home.
    // The round button is in sight before this code has loaded; a press made until then is carried out now.
    const early = document.getElementById("personal-open"),
      pressed = !!early?.dataset.pressed;
    if (pressed) delete early.dataset.pressed;
    if (query.get("personal") === "1" && !TASK_BOARD && !access)
      void openPersonal({ push: false });
    else if (
      pressed &&
      !(
        agentPane?.on() &&
        document.getElementById("personal-pane").classList.contains("open")
      )
    )
      early.click();
    const lettersWith = query.get("letters");
    if (lettersWith && !FRAMED && !TASK_BOARD && !access) {
      const url = new URL(location.href);
      url.searchParams.delete("letters");
      history.replaceState(history.state, "", url);
      openLetters(lettersWith);
    }
    if (documentRef?.startsWith("doc:"))
      void openDocument(documentRef.slice(4), edit);
    else if (documentRef)
      void openSourceInPanel(documentRef, query.get("line"), edit);
    if (documentRef && query.get("page") === "1") {
      panelFull = true;
      paintDock();
    }
  }
  // 29 Nov (desktop: nine board windows hold about 3 GB): a hidden window stops polling and redrawing; it catches up
  // the moment it is shown again.
  const whenShown = (fn) => () => {
    if (document.visibilityState !== "hidden") fn();
  };
  if (TASK_BOARD) {
    primeChat();
    loadChat();
    loadShared("workers");
    setInterval(whenShown(loadChat), 2000);
  }
  // The pane follows its own conversation only; the page around it asks for everything else.
  if (FRAMED) {
    const follow = whenShown(() => {
      if (!parallelLoading) void loadParallelChat();
    });
    setInterval(follow, 2000);
    document.addEventListener("visibilitychange", follow);
    return;
  }
  loadTabFacts();
  setInterval(whenShown(loadTabFacts), 15000);
  void loadNeeds();
  setInterval(whenShown(loadNeeds), 60000);
  setInterval(whenShown(load), 15000);
  setInterval(whenShown(loadDeliveryBoard), 2000);
  setInterval(
    whenShown(() => {
      if (!parallelLoading) void loadParallelChat();
    }),
    2000,
  );
  setInterval(whenShown(loadParallelChats), 5000);
  // The switcher light follows running turns in every workspace; a rename being typed in the menu is left alone.
  setInterval(
    whenShown(() => {
      if (!pickMenu?.contains(document.activeElement)) tabs().catch(() => {});
    }),
    5000,
  );
  if (TASK_BOARD)
    setInterval(
      whenShown(() => loadShared("workers")),
      5000,
    );
  setInterval(
    whenShown(() => {
      if (VIEW === "code" || VIEW === "services") loadShared(VIEW);
      else if (VIEW === "skills") loadShared(VIEW);
    }),
    30000,
  );
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") {
      load();
      loadDeliveryBoard();
      if (TASK_BOARD) {
        loadChat();
        loadShared("workers");
      }
      if (["services", "code", "skills"].includes(VIEW)) loadShared(VIEW);
    }
  });
}
