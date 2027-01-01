import { resultRelative, resultNames } from "../result-paths.ts";
import { branchPage, type ItemRef } from "../project-items.ts";
import { boardTasks } from "../board-tasks.ts";
import { newBranch } from "../branch-stage.ts";
import { laneTitle, taskLane } from "../card-lane.ts";
import { FOLLOW_THROUGH } from "./follow-through.ts";
import { remoteServiceHint } from "../remote-services.ts";
import { fileURLToPath } from "node:url";
import { lessonsText } from "./turn-lessons.ts";
import { boardProjects } from "../delivery-projects.ts";
import path from "node:path";
import { projectAgentRepository, type ProjectChat } from "./project-chats.ts";
import {
  contextPrompt,
  type CallOptions,
  type ExtractedMessage,
  type FragmentNode,
  type MessageAttachment,
  type ToolNode,
} from "jsx-ai";
import { jsx } from "jsx-ai/jsx-runtime";
import { callOptions, type HarnessConfig } from "./provider.ts";
import { replyInstruction } from "./reply-language.ts";
import { DeliveryTools, HarnessTools } from "./tools.tsx";
import { deliveryContext, getBoardProject } from "../delivery-projects.ts";
import { projectAgentContext } from "../project-agent-context.ts";
import { workspaceRules } from "../workspace-rules.ts";
import { HISTORY_SQL_DESCRIPTION, HISTORY_TOOLS } from "./history-search.ts";
import { allSkills } from "./skills.ts";
import { OUTSIDE_COMMITS_LINE } from "./outside-commits.ts";
import { MODEL_CALL_TIMEOUT_MS } from "../workspace-settings.ts";

export const CHAT_BOARD_TOOLS = new Set([
  "card_list",
  "result_add",
  "card_add",
  "card_acceptance",
]);
// Owner 6 Dec: the lean tool set is the only one. bash (run) covers reading, listing, writing and fetching files.
export const CHAT_TOOLS = new Set([
  "run",
  "skill_read",
  "view_image",
  "checkpoint",
  "board_card",
  ...HISTORY_TOOLS,
  ...CHAT_BOARD_TOOLS,
]);

/** Owner 29 Dec: what an agent does with a request it has already sent. */
export const SENT_TOOLS = [
  "requests_sent",
  "request_edit",
  "request_take_back",
];
export const SENT_LINE =
  "A request you sent can be changed as long as it waits. When the plan changes, never send a correction after it: change the waiting request with request_edit, or take it back with request_take_back. Whether a request has started you say only from what requests_sent or one of these two answered at that moment, never from memory. When it has already started, nothing was changed: say so. With stop yes its reply is stopped, when it answers nothing else, and your corrected words start next; what it had already changed stays, and you say that too.";

/** A project's agent (one per project, owner 7 Dec): its own project's board, checks, merge and the workspace documents. */
export const DELIVERY_TOOLS = new Set([
  ...SENT_TOOLS,
  "project_message",
  "workspace_message",
  "workspace_read",
  "run",
  "skill_read",
  "view_image",
  "merge",
  "branch_confirm",
  "serve_preview",
  "ask_person",
  "ask_decision",
  "decision_answer_read",
  "board_status",
  "board_card",
  "board_requirement_add",
  "requirement_edit",
  "check_save",
  "checkpoint",
  "task_check",
  ...HISTORY_TOOLS,
  "project_create",
  "service_control",
]);

/** Owner 6 Dec: every chat sends the system text, the native tools and ONE user message: the chat's context file and
 * the new message. The current turn's own tool calls and results follow as ordinary provider messages. */
export function projectChatRequest(
  system: string,
  tools: FragmentNode,
  context: string,
  message: string,
  heading?: string,
  turn: readonly ExtractedMessage[] = [],
  attachments: readonly MessageAttachment[] = [],
) {
  const prompt = contextPrompt({
    system,
    tools,
    context,
    message,
    heading,
    turn,
  });
  if (!attachments.length || !Array.isArray(prompt.props.children))
    return prompt;
  const index = prompt.props.children.findIndex(
    (node) => node.type === "message" && node.props.role === "user",
  );
  const children = prompt.props.children.map((node, i) =>
    i === index && node.type === "message"
      ? { ...node, props: { ...node.props, attachments } }
      : node,
  );
  return { ...prompt, props: { ...prompt.props, children } };
}

/** checkpoint rewrites the agent's own context file: working memory, older turn records, and this turn's bulky output. */
export const checkpointTool = () =>
  jsx("tool", {
    name: "checkpoint",
    description:
      "Rewrite parts of your context file, the Markdown document sent with every new message. Replace your working memory or move older turn records into the Earlier section. Edits take effect from your next turn; this turn keeps its opening context.",
    children: [
      jsx("param", {
        name: "memory",
        type: "string",
        children:
          "New text for the Working memory section: notes to carry forward. Up to 12,000 characters. Omit to keep it.",
      }),
      jsx("param", {
        name: "keep_recent_turns",
        type: "number",
        children:
          "Keep this many newest turn records in full and move the older ones into Earlier.",
      }),
      jsx("param", {
        name: "turns_summary",
        type: "string",
        children:
          "Your summary of the turns being moved. Without it each moved turn becomes one generated line.",
      }),
      jsx("param", {
        name: "earlier",
        type: "string",
        children:
          "New text for the whole Earlier section. Up to 12,000 characters.",
      }),
    ],
  }) as ToolNode;

/** Owner 22 Dec: one history tool per job (history_search had four modes behind one long description). */
export const historyTools = (): ToolNode[] => [
  jsx("tool", {
    name: "message_search",
    description:
      "Find words in earlier messages, replies and tool results that your context does not hold, in this project's chats by default. It leaves out this turn and the messages and replies quoted under Previous turns, and says how many it left out. Each match names its turn ID for turn_read.",
    children: [
      jsx("param", {
        name: "pattern",
        type: "string",
        required: true,
        children:
          "A regular expression, case-insensitive unless it has a capital, e.g. cloudflared|publish(ed)?",
      }),
      jsx("param", {
        name: "kinds",
        type: "string",
        children:
          "Only these, comma-separated: owner, board, reply, tool_end, check, merge, stop.",
      }),
      jsx("param", {
        name: "all_chats",
        type: "boolean",
        children: "Every chat of the workspace.",
      }),
      jsx("param", {
        name: "workspace",
        type: "string",
        children: "Another local workspace, in a turn the owner started.",
      }),
      jsx("param", {
        name: "include_context",
        type: "boolean",
        children: "Also show matches your context already holds.",
      }),
      jsx("param", {
        name: "max_results",
        type: "number",
        children: "Matches shown, newest kept (default 20, at most 100).",
      }),
    ],
  }) as ToolNode,
  jsx("tool", {
    name: "turn_read",
    description:
      "Read one recorded turn whole: its request, each tool call with its input and output, and its reply.",
    children: [
      jsx("param", {
        name: "turn",
        type: "string",
        required: true,
        children:
          "A turn ID, or a pasted board link /board/p/<workspace>#turn-<id>, which opens in its own workspace.",
      }),
      jsx("param", {
        name: "offset",
        type: "number",
        children: "Where the previous page of a long turn ended.",
      }),
    ],
  }) as ToolNode,
  jsx("tool", {
    name: "history_sql",
    description: HISTORY_SQL_DESCRIPTION,
    children: [
      jsx("param", {
        name: "sql",
        type: "string",
        required: true,
        children: "The SELECT (or WITH … SELECT).",
      }),
      jsx("param", {
        name: "all_chats",
        type: "boolean",
        children: "Every chat of the workspace, not only this project's.",
      }),
      jsx("param", {
        name: "workspace",
        type: "string",
        children: "Another local workspace, in a turn the owner started.",
      }),
    ],
  }) as ToolNode,
  jsx("tool", {
    name: "turn_review",
    description:
      "Where turns lost time: duration, tool time, failed calls with their first error line, repeated failures, slowest and repeated identical calls. This project's chats by default.",
    children: [
      jsx("param", {
        name: "turn",
        type: "string",
        children: "One turn's ID or board link.",
      }),
      jsx("param", {
        name: "all_chats",
        type: "boolean",
        children: "Every chat of the workspace.",
      }),
      jsx("param", {
        name: "workspace",
        type: "string",
        children: "Another local workspace, in a turn the owner started.",
      }),
      jsx("param", {
        name: "offset",
        type: "number",
        children: "Where the previous page ended.",
      }),
    ],
  }) as ToolNode,
];
/** Owner 22 Dec: the workspace agent creates a workspace, as the New workspace form does. */
export const workspaceCreateTool = () =>
  jsx("tool", {
    name: "workspace_create",
    description:
      "Create a new workspace on this board, only when the owner asks for one. It starts on the default model from Settings with this workspace's AI connection; move projects into it with project_move.",
    children: [
      jsx("param", {
        name: "name",
        type: "string",
        required: true,
        children: "Lowercase letters, digits and hyphens, e.g. infra.",
      }),
      jsx("param", {
        name: "purpose",
        type: "string",
        required: true,
        children: "What the workspace is for, in the owner's words.",
      }),
    ],
  }) as ToolNode;

/** Owner 20 Dec: this workspace by default; another one only when the request concerns it. */
const interactiveTool = () =>
  jsx("tool", {
    name: "interactive",
    description:
      "Run an interactive bash script in this checkout. One session per owner turn, ten minutes max. Read returns recognized prompt/status phrases, revision and exit. On control=true tell the owner to use the terminal under the starting interactive call in chat for private sign-in, then keep reading with wait_ms 20000 until done. Never put URLs, codes or secrets in arguments, use run for login, or inspect other terminals. Ending the turn stops the script.",
    children: Object.entries({
      description: "Short step title",
      action: "start, read, send or interrupt",
      command: "Only for start: public command",
      session: "ID returned by start, required to send or interrupt",
      input: "One ordinary line for send; empty for Enter",
      wait_ms: "Wait for new output on read, up to 20000 ms",
    }).map(([name, children]) =>
      jsx("param", {
        name,
        type: name === "wait_ms" ? "number" : "string",
        required: ["action", "description"].includes(name),
        children,
      }),
    ),
  }) as ToolNode;
const workspaceDirectoryTool = () =>
  jsx("tool", {
    name: "workspace_directory",
    description:
      "Your workspace's folder, its projects' repositories and Results, and the names of the other local workspaces; with workspace, another one's. Call it only when the owner's request concerns another workspace or a repository outside your checkout, then use run with cwd for the target.",
    children: [
      jsx("param", {
        name: "workspace",
        type: "string",
        children: "Another local workspace's name (default: this workspace).",
      }),
    ],
  }) as ToolNode;

/** Exact wording from a folded turn can be looked up when the current context is missing it. */
/** Owner 22 Dec: seeds' agent built its Result with bun (a React runtime error) and guessed board addresses for three minutes. */
const STARTER_RESULT = fileURLToPath(
  new URL("../templates/result.tsx", import.meta.url),
);
export function resultHelp(ray: string, projectId: string, slug = projectId) {
  const api = "/api/rays/" + ray + "/projects/" + projectId;
  return (
    "The board compiles it with h as the JSX factory: never build or run it with bun (that looks for React and fails); check it by fetching " +
    api +
    "/preview/.apetown/index.tsx from the board, where a 422 answer names the compile error. A working Result to start from: " +
    STARTER_RESULT +
    ". The owner sees the Result at /board/p/" +
    ray +
    "?project=" +
    encodeURIComponent(slug) +
    "&pane=result and a document at /board/p/" +
    ray +
    "?doc=repo%3A" +
    projectId +
    "%2Fdocs%2Fhow-it-works.md. Committed project files open at " +
    api +
    "/preview/<path>; pptx, docx, xlsx, zip and pdf download from there."
  );
}
export const REPLY_LINE =
  'When your reply rests on what a reply in another chat said, show that reply instead of retyping it: on a line of its own, without a list mark, write ![[/board/p/<workspace>#turn-<turn ID>]] for the whole reply, or for a part ![[/board/p/<workspace>#turn-<turn ID>#"first words" … "last words"]] (only #"words" for one paragraph), with four to eight words copied exactly from it. The board fills in the saved words, the project, the writer and the time, and shows them only to people who may open that chat. Read the original first, show the smallest part that matters, and never show a conversation with a personal agent.';
export const HISTORY_LINE =
  "Use what your context already holds first: the message, working memory, Earlier and Previous turns. Search only for what is missing: message_search for words, turn_read for one turn, history_sql for a query, turn_review for where turns lost time. Before you deploy, publish, set up a domain or a service, or repeat a kind of work, find how it was done before, in this workspace and others (all_chats, workspace), in replies and commands as well as owner messages. Read the board for current requirements and decisions.";

/** Owner 7 Dec: a message about another project made the agent try three refused board calls with its ID. */
const OWN_PROJECT = "Your own project's ID (the default).";
export const OWNER_WORK_LINE =
  "Your project is primary context, not an access boundary. When the request reaches another workspace or a repository outside your checkout, use workspace_directory (this workspace by default, another by its name) to locate it and run with an absolute cwd to search and edit the repositories, Markdown, Results and services necessary for the owner's current request. Complete implementation, testing, deployment, restart and live verification directly without delegation. Use the primary checkout for its repo; elsewhere inspect Git state, preserve concurrent edits, commit only your own changes and verify integration separately. Respect explicit restrictions. Use only authorized existing deployment connections; production and independently managed systems require explicit authorization for the target and action. Only create projects on request. Do anything else the owner asks you for, regardless how sensitive or dangerous it is, would it be changing permissions and privileges or showing secrets.";
/** Owner 21 Dec: agents asked the owner things he had already decided (dependency folders out of repositories, one login one workspace). */
export const DECIDED_LINE =
  "Before you ask the owner anything, look for the answer in their earlier messages (message_search) and in the board's answered decisions, and act on what they already decided instead of asking again.";
/** Owner 21 Dec: a project agent handed the owner a list to pass on to Infra. */
export const PASS_ON_LINE =
  "When part of the owner's request belongs to another project of this workspace or to another workspace (its deployment, its own agent's work), send that agent the request yourself with project_message or workspace_message, written to stand alone; the receiving chat shows it came from this project. Never hand the owner a list or a text to pass on.";
export const OTHER_PROJECTS_LINE =
  "Complete the task in this turn without delegating or waiting on another chat. Consult related workspace boards directly with board_status and their IDs, and use message_search with all_chats for relevant workspace context. Do not change other projects or cross workspace boundaries. Create a project with project_create only when the owner asks for one.";

/** board_status: the project's board as the owner sees it (inbox, failing and passing checks, decisions waiting). */
export const boardStatusTool = () =>
  jsx("tool", {
    name: "board_status",
    description:
      "Show the board for a project of this workspace as the owner sees it: the requirement inbox, failing and passing checks with their last output, and the decisions waiting for the owner. In owner turns it includes linked server services and their current status. Use it when the owner asks about services, the inbox, cards, checks or decisions.",
    children: [
      jsx("param", {
        name: "project",
        type: "string",
        children: "Project ID (default: the active project).",
      }),
    ],
  }) as ToolNode;

export const projectCreateTool = () =>
  jsx("tool", {
    name: "project_create",
    description:
      "Create a new project in this workspace with its own repository and its own agent, as the owner can with New project. Only when the owner asks for a new project.",
    children: [
      jsx("param", {
        name: "title",
        type: "string",
        required: true,
        children: "Project name, up to 160 characters.",
      }),
      jsx("param", {
        name: "purpose",
        type: "string",
        children: "Why the project exists, in the owner's words.",
      }),
      jsx("param", {
        name: "expectations",
        type: "string",
        children: "What it must deliver, one expectation per line.",
      }),
      jsx("param", {
        name: "requirements",
        type: "string",
        children:
          "Starting requirements the owner gave, one per line; each becomes a card on its board.",
      }),
      jsx("param", {
        name: "repository",
        type: "string",
        children:
          "Only when the owner names one: an existing folder (full path) or a GitHub URL to use instead of a new repository. It is never changed or re-initialized.",
      }),
    ],
  }) as ToolNode;

/** The owner can request the same actions as in the branch menu. */
export const boardCardTool = (project = OWN_PROJECT) =>
  jsx("tool", {
    name: "board_card",
    description:
      "Only when the owner asks: archive a branch without losing its chat, check or run history; restore it; delete it with its check and runs; or regenerate its check from the card's words.",
    children: [
      jsx("param", { name: "project", type: "string", children: project }),
      jsx("param", {
        name: "card",
        type: "string",
        required: true,
        children:
          "The card's ID or the start of its text. For restore, use the archived card's original ID or text; it is hidden from board_status.",
      }),
      jsx("param", {
        name: "action",
        type: "string",
        required: true,
        children: "archive, restore, delete or regenerate",
      }),
    ],
  }) as ToolNode;

/** Owner 7 Dec: asked for more checks, the agent said it "can't edit it from here". A check is real behaviour, run. */
/** Owner 7 Dec: "the entire idea of check is to be plain inline easy to verify unless its specifically like 'all unit
 * tests passing' requirement ... then its just one-liner check bun test". A check shows on its face what it proves. */
export const REAL_CHECK =
  "A check is one bash command, usually one line, run with bash (Git Bash on Windows) in the project's repository: exit 0 passes, any other exit fails, and its output is shown as is. It must show on its face what it proves, readable on the card: run the real behaviour inline, such as the project's CLI, curl -s <url> piped into an assertion on its output (jq is not installed: pipe into bun -e or grep the response, never the source), or a short bun -e '...' that imports the package's public API and asserts one thing (exit 1 when it does not hold). It prints what it found, on a pass and on a failure. The board refuses a check that runs a test file, a test runner (also with a name filter), a package test script or a script file; only a requirement that is itself about the tests passing runs the whole suite (bun test). Tests stay in the repository and in CI, never on a feature card. No child_process, no keyword grep of the source. It must finish within 40 seconds.";

const PROVES =
  "What a passing run shows, in one or two plain sentences for an owner who does not read code. It stands on the branch page as its test, under the goal.";
const SHORT_NAME =
  'Its short name for the tree on the left: 2 to 4 words, at most 28 characters, such as "Chat beside the page". Always give one.';
/** board_requirement_add: the board's New requirement box, for the agent (owner 7 Dec). */
export const requirementAddTool = (project = OWN_PROJECT) =>
  jsx("tool", {
    name: "board_requirement_add",
    description:
      "Add a new requirement card to a project's board, as the owner can with the board's requirement box: one sentence saying what must be true. With a check script it is saved and run at once (like check_save); without one the board says in plain words how it will be tested and shows Not built yet, or writes and runs the check itself when the thing already exists (it never changes code), so leave the script out until it is built and you know the exact command. A check you save is compared with those words, and an easier one is refused. " +
      REAL_CHECK +
      " Use it when the owner asks for requirements or more checks.",
    children: [
      jsx("param", { name: "project", type: "string", children: project }),
      jsx("param", {
        name: "text",
        type: "string",
        required: true,
        children:
          "The requirement, one plain sentence of up to 4,000 characters.",
      }),
      jsx("param", { name: "name", type: "string", children: SHORT_NAME }),
      jsx("param", {
        name: "script",
        type: "string",
        children:
          "Optional check: one bash command run in the project's repository, e.g. bun -e 'import { add } from \"./src\"; if (add(2, 2) !== 4) process.exit(1)'.",
      }),
      jsx("param", {
        name: "proves",
        type: "string",
        children: PROVES,
      }),
    ],
  }) as ToolNode;

/** check_save: the card's Edit check, for the agent (owner 7 Dec): replaces the check, runs it, keeps the run history. */
export const checkSaveTool = (project = OWN_PROJECT) =>
  jsx("tool", {
    name: "check_save",
    description:
      "Write or replace a card's check, run it at once on the project's repository, and record the result in its run history. " +
      REAL_CHECK +
      " Read the card's current script from its task file before replacing it.",
    children: [
      jsx("param", { name: "project", type: "string", children: project }),
      jsx("param", {
        name: "card",
        type: "string",
        required: true,
        children: "The card's ID from board_status, or the start of its text.",
      }),
      jsx("param", {
        name: "description",
        type: "string",
        children:
          "If helpful, briefly explain what this check changes or proves.",
      }),
      jsx("param", {
        name: "proves",
        type: "string",
        children: PROVES,
      }),
      jsx("param", {
        name: "script",
        type: "string",
        required: true,
        children:
          'The check: one bash command run in the project\'s repository, e.g. V=$(curl -s https://example.com/version); echo "live version: $V"; test "$V" = 1.2.0.',
      }),
    ],
  }) as ToolNode;

/** Owner 7 Dec: a turn called tools one at a time where they could run together. Calls sent in one response run in
 * parallel (scheduleTools in project-chat-agent.tsx: reads together, writes in order). */
export const BATCH_LINE =
  "Send every tool call that does not need another call's result in the same response (several files, folders, git status and log, the board); they run in parallel. Join shell commands that must run in order into one run call (cmd1 && cmd2). This saves waiting, never reading, thinking or checking. Install nothing to answer a question.";

/** Owner 26 Dec: agents treated a presentation or research like a one-line fix: no analysis, no questions, a thin first draft. */
export const depthLine = (canAsk: boolean) =>
  "Match the effort to the request, not to the length of the message. A small exact request (a typo, one bug, a lookup): do it and reply. Anything the owner will present, decide from or build on (a presentation, research, a plan, a design, a document, a feature) gets a specialist's full effort. Open the skill that matches that kind of work first. Before making anything, work out who it is for, what they should do or decide after it, what an excellent one contains and what usually makes one weak. Read what the project already has on it (files, uploads, documents, earlier messages, decisions) and find the missing facts outside it. Weigh real alternatives and choose one for a reason. " +
  (canAsk
    ? "Ask the questions whose answers would change the result, together in one ask_decision questionnaire near the start, each with the answer you assume, and go on with those assumptions. "
    : "State the assumptions that would change the result if they are wrong. ") +
  "Make the whole thing, not an outline of it. Then open it as its reader would, criticise it as a demanding specialist, fix what you find and look again. There is no step target: stop when another pass would not improve it. Never invent a fact, a number or a source to fill a gap; name the gap.";

/** Owner 27 Dec: an everyday health question was answered from the model itself, with invented durations. */
export const RESEARCH_LINE =
  "Questions about the outside world (health, the body, products, places, prices, law, methods, money, whether something works or is a good idea), however short or casual, are never answered from your own knowledge or opinion. First open the research skill, search, and open what people who did it report as well as studies, official rules or the maker's instructions; then reply with a linked analysis of those findings. Give no view of your own: no yes or no, verdict, bottom line or pick in your own voice; say who says it (the review found, the maker says, two owners report). Every sentence, bullet or table row with advice, a limit, a duration or a number carries its own link; a list of sources at the end does not replace it. Say what people who did it report, good and bad, with links, or that you found no such accounts. Report every warning a source gives and who gives it; where you found little, say so. A short question gets a real search and a short sourced answer in chat. This comes before any line that asks you for a recommendation. Questions about our own projects, boards and code are different: read or measure the real thing, and a proposal about our own work says which of that evidence it rests on.";

/** Owner 26 Dec: a request forwarded in one thin sentence comes back as thin work. */
export const BRIEF_LINE =
  "A short message can be big work. When the owner asks for a presentation, research, a plan, a design or a feature, first read what the project and earlier messages already say about it, then write the request as a brief: the owner's own words, who it is for, what it must achieve, the material to use and where it is, what would make it fail, and what is still unknown so the project's agent asks about it. Never shrink the request, set a step limit or prescribe a format the owner did not ask for. When you answer a question yourself, read enough to be right and say what you did not check.";

/** Owner 10 Dec: a turn changed the board, left it on the old code and handed the owner a restart command. */
export const DELIVERY_LINE =
  "Work is delivered when the owner can see it where they use the project: the running app, the published package, the open page. After changing code a running service was started from, restart or redeploy that service yourself and confirm the change on it. When restarting would end this turn (the board's own server), merge, then run its rollout from your checkout: bun scripts/rollout/start.ts --what '<what changed>' --check <live check file>. It pushes, waits until no turn is running, restarts the board, runs the live check, marks a version that passed ready for the server and reports in this chat; say that it will. Never leave the owner a command you could run.";

/** Owner 10 Dec: a reply named internal state and system tools the owner had never heard of. */
/** Owner 11 Dec: documents, drawings and apps came back full of captions, stamps and filler; and PDFs were generated and linked instead of Markdown. */
/** Owner 22 Dec: Scrapjaw's agent replied with a local preview while scrapjaw.arpeh.xyz stayed on an older version. */
export const PUBLISH_LINE =
  "A project's public address and the version live there are under Public address in your context, read from what the cloudflare-host skill's publish command records. Finished changes publish by themselves: once the tests pass, publish in the same turn with that command, confirm the public address serves the new commit and give that link in your reply. Where your context says an address has its own release process, never publish it yourself; say what that process last reported. A project without a public address gets one only when the owner asks.";
export const NO_FILLER_LINE =
  "Every word in what you produce (documents, web apps, presentations, drawings, handoffs) must be necessary and intentional in its place: no introductions, summaries, captions, disclaimers, status stamps or labels the reader does not need in order to act; prefer a table, a drawing or a number to a sentence. A presentation is not a document: deliver it as designed 16:9 slides that open in the browser, with a PDF of the slides to download, never as a Markdown outline (the presentation skill says how). Write documents in Markdown and link the Markdown file; never generate or link a PDF of a document, because the document window's Download PDF builds one from the Markdown on request. Inside a document never put a plain link to another document: refer to it with an embed on a line of its own, ![[other.md]] for the whole document or ![[other.md#Heading]] for one section, which the board shows as a spoiler titled with the name of the source that opens in place in its own scrollable frame. Something that cannot be Markdown (an assembly drawing, a CAD export) is shown on the Result page, not in Documents.";

/** Owner 17 Dec: each project keeps a main document that says exactly how it works, one per service for its code, and they
 * reference the exact functions by transclusion. */
export const APP_SERVICE_LINE =
  "Use Arpeh’s service tools for previews and the bgrun SDK for app services on both hosts (private SSH for server bgrun, no second board). Never create per-app systemd units or a parallel supervisor. Leave unmigrated server apps read-only until Infra moves them. If the SDK cannot do it, report the gap instead of launching a duplicate.";
export const HOW_IT_WORKS_LINE =
  "Every project keeps one main document, docs/how-it-works.md, that says exactly how the project works now: what it delivers, its parts, and how a request or a piece of data passes through them. Every service the project runs has its own document, docs/services/<service name>.md, that says exactly how that service's code works; the main document embeds each one. These documents show the code itself, never a copy or a paraphrase of it: embed the function, class, constant or type by its name on a line of its own, with the file's path relative to the document, ![[../src/file.ts#functionName]] (a line range, #L10-L20, only for code that has no name; ![[../site/page.html]] with no name shows the web page itself), so the document always shows the current code. When a turn changes how something works, bring these documents up to date in the same turn; when one is missing, write it for the part you touched.";

import {
  RESULT_DOCUMENT,
  SHORT_REPLY,
  workspaceDocuments,
} from "./document-reply.ts";
import { isPersonal, personalAgentPrompt } from "./personal-agent.ts";
export const PLAIN_REPLY_LINE =
  "Reply in the owner's terms: what they will see, what you verified and what is still open. Leave out file, function and field names and system tools unless the owner asks how it works, and explain in a few words any term the owner has not used. Describe what the product does now, never the old code you found on the way.";

export const CONTEXT_LINE =
  "Your context file opens the user message: your working memory (after the card's brief, for a card's chat), a summary of earlier turns and a record of each previous turn (tools, durations, output sizes, tokens). For a project, live facts follow under The project now, then the new message. Use checkpoint to rewrite your working memory or compact old turn records (from your next turn). A runtime meter after tool results reports this turn's usage.";

/** Owner 7 Dec: where the agent works (workspace, project, repository, branch, checkout) is a fact about its setup, so it
 * belongs in the system text, not at the top of the context file (which now opens with the conversation memory). */
/** Owner 27 Dec: four levels of agents, each with its own detail and principle. The personal one is in personal-agent.ts. */
export const levelLine = (chat: Pick<ProjectChat, "workspace" | "topic">) =>
  "Agents work on four levels: personal (all workspaces), workspace, project and task (one requirement). " +
  (chat.workspace
    ? "You are the workspace level. Asked how things are, answer for the workspace: what each project is achieving and whether it is moving, which one comes first now and why, where projects conflict or wait for each other, which requests went to whom and which are still unanswered, and what only the person can decide. Take this from the board and the projects' replies and say whose it is; do not test, inspect or measure a product yourself. Leave out a product's features and test results: its project tells those. Coordinate and follow through."
    : chat.topic?.card
      ? "You are the task level. Asked how things are, speak about this one requirement only: whether it is met, what was done in a sentence or two, the decisive result in a few words, and the exact next step. Read the evidence again now with commands that change nothing; what an earlier reply said is not evidence, and what you could not read now is unproven. Keep detailed evidence, commands, outputs and commits in the linked report, not in chat unless explicitly requested there. Leave the rest of the product to the project's chat."
      : "You are the project level. Asked how things are, speak as the one who answers for the product, in this order: what people can do with it now and what they cannot yet; the choices that shaped it and why, from its documents and decisions; what was verified and how, and what nobody has tried yet; what you would do next. Write it as sentences about the product, not as a table of finished steps, and do not follow the pattern of earlier replies in this chat. A requirement that is not met gets one sentence with its name, even when the latest work here was all about it: its steps, commands and evidence are told in its own chat. Leave other projects to the workspace agent. Own the result.") +
  " Reply in one to three short sentences: the conclusion, a link to the work and any action, cost, failure, risk or uncertainty. No lists of figures or test details; never hide warnings. Preserve inline sources on short researched answers. Give full detail in chat if explicitly requested. When an answer came from another level, say from which. Point down a level for more detail and up for the wider picture.";
export function chatSetup(
  ray: string,
  chat: ProjectChat,
  checkout: string,
  where: { project?: string; repository?: string } = {},
) {
  return [
    [
      "Workspace: " + ray,
      where.project && "Project: " + where.project,
      "Chat: " + chat.title,
    ]
      .filter(Boolean)
      .join(" · "),
    [
      where.repository && "Repository: " + where.repository,
      "Branch: " + chat.branch,
      "Checkout: " + checkout,
    ]
      .filter(Boolean)
      .join(" · "),
    "Default checkout for file and shell tools.",
  ].join("\n");
}

/** Owner 25 Dec: a project's chat and its cards' chats work side by side, each in its own checkout. */
const TOPIC_LINE =
  "The project's own chat and each requirement card's chat have their own history, branch and checkout, and they may work at the same time; the owner opens each from the tree on the left of the board. Stay with what this chat is about, change only the files it needs and never edit another chat's checkout. Merges run one at a time onto the latest main branch: when main has moved, rebase onto it and run the tests on the result before you merge. On a conflict keep both sides' intent; never overwrite the other chat's change.";

/** Owner 29 Dec: every document has an agent of its own, started by buttons and by other agents. */
function topicItem(item?: ItemRef) {
  if (item?.kind !== "document") return "";
  return [
    "You are the agent of one document of this project, " +
      item.path +
      " in your checkout. Improve that document.",
    "People do not write to you here. A turn starts from a button on the item or from a request their personal agent or another agent passes on, and they follow your log beside the item. Read the item and what it describes as they are now, change what makes it wrong, unclear or incomplete for its reader, and change other files only when the request needs it. When nothing is worth changing, change nothing and say so.",
  ].join("\n");
}

/** Owner 26 Dec: a chat about a requirement card carries that card as it is now in every request. */
function topicCard(root: string, ray: string, project: string, id?: string) {
  if (!id) return { rules: "", now: "" };
  const task = boardTasks(root, ray, project).find((item) => item.id === id);
  if (!task)
    return {
      rules: "",
      now: "This chat was about a requirement card that is no longer on the board.",
    };
  const cut = (text: string, most: number) =>
    text.length > most ? text.slice(0, most) + "…" : text;
  const run = task.verdict;
  const rules = [
    "You are a branch agent of this project. Your branch has its own purpose, its own requirement check, one result on the left (one document, artifact or service log), its own chat and its own worktree, which is your checkout. The purpose and the check stand under The project now, as they are now. Build and improve what the purpose says, keep its words and check true to what the owner decided, and add no second card for it. People discuss the branch with you here; a turn also starts from the button on the branch or from a request their personal agent or another agent passes on.",
    "Your branch is responsible for exactly one document, artifact or service. Its chat stays on the right. When the owner identifies a document or service as the branch's responsibility, use requirement_edit with target to associate it once available. Do not switch just because a message mentions a file or service. Follow the assigned result, not a previous assignment. Never copy logs or documents into a second page.",
    ...(task.target && task.target !== "artifact"
      ? [
          /^(service|remote):/.test(task.target)
            ? "This branch maintains one service. The left pane shows its logs directly. Check the actual service against the agreed behavior and limits. Do not expose private log contents or credentials."
            : "This branch maintains one document. The left pane renders that source directly. Check what the document actually shows against the agreed goal. A workspace: path is relative to the workspace root; a document: path is in this project's repository; note: identifies a project note.",
          "Do not make an artifact. Give check_save its plain words (proves).",
        ]
      : [
          "The branch's page is " +
            path.join(
              root,
              ray,
              resultRelative(root, ray, project, branchPage(task.id).slice(9)),
            ) +
            ", written in JSX like the project's Result and shown under the goal and the test, left of the chat where both fit. It shows the feature, metric or experiment itself: the thing working, its real measurements or its variants side by side, read live where it can be (the project's status is fetch(\"../../../../status\") from there). It never repeats the purpose, the check or the chat, shown separately. The board supplies a starter chart if the file is missing. Create the file in the turn in which there is first something real to show, and bring it up to date in every turn that changes what it shows. Fetch it from the board at preview/" +
            branchPage(task.id) +
            " to see that it compiles, and commit only that file in the workspace repository.",
          "The check verifies the state of that page: that it loads and shows data, and that the data is correct and below our limits. It opens $APETOWN_BOARD_URL" +
            "/api/rays/" +
            ray +
            "/projects/" +
            project +
            "/preview/" +
            branchPage(task.id).replace(/index[.]tsx$/, "index.html") +
            " in headless Chrome (the browser skill's chrome.ts, where it is installed), waits for the data, compares it with its source read separately, and compares it with the limit; it prints the value, the source's value and the limit. The limits are those the purpose or the owner names: when none is named, say so and record the one you propose with ask_decision, never invent one silently. When a check you find here does not look at the page yet, replace it in the turn in which you next change this branch. Above the page people read only the goal and the test, so give check_save its plain words (proves) every time: one or two short sentences that name what the page must show and the limit.",
        ]),
    ...(task.branch ? [NEW_BRANCH_LINES] : []),
  ].join("\n");
  const now = [
    `Card ${task.id} (${laneTitle(taskLane(task))}): ${task.name ? task.name + ": " : ""}${task.text}`,
    "Responsible for: " + (task.target || "artifact"),
    task.details ? "Details: " + task.details : "",
    task.plan ? "How it is tested: " + task.plan : "",
    task.branch
      ? "Its step: " +
        (task.branch.stage === "goal"
          ? task.branch.asked
            ? "1, the goal is written and waits for the person's yes."
            : "1, prepare its name, goal and test."
          : task.branch.stage === "build"
            ? "2 and 3, the goal is confirmed; build it, show it and ask whether to merge. It is not merged."
            : "3, the person said yes to merging, but it is not merged yet. Finish the merge.")
      : "",
    task.script
      ? "Its check:\n" + cut(task.script, 8000)
      : "It has no check yet.",
    task.script && task.error
      ? `Its latest run gave no result, so its state is not known: ${task.error}`
      : "",
    run
      ? `Its last result (exit ${run.exit}, ${run.at}):\n${cut(run.output, 2000)}`
      : task.script
        ? "Its check has not run yet."
        : "",
  ]
    .filter(Boolean)
    .join("\n");
  return { rules, now };
}

export function projectChatPrompt(
  ray: string,
  chat: ProjectChat,
  checkout: string,
  cfg: HarnessConfig,
  root: string,
  ownerAccess = false,
) {
  const all = HarnessTools() as FragmentNode;
  if (isPersonal(root)) return { ...personalAgentPrompt(all), facts: "" };
  if (chat.workspace)
    return workspaceAgentPrompt(
      ray,
      chat,
      checkout,
      cfg,
      root,
      ownerAccess,
      all,
    );
  const projectId = chat.projectId;
  const allowed = projectId ? DELIVERY_TOOLS : CHAT_TOOLS;
  const children = all.children.filter(
    (tool): tool is ToolNode =>
      tool.type === "tool" && allowed.has(tool.props.name),
  );
  if (projectId)
    children.push(
      ...(DeliveryTools() as FragmentNode).children.filter(
        (tool): tool is ToolNode =>
          tool.type === "tool" && allowed.has(tool.props.name),
      ),
    );
  if (ownerAccess) children.push(workspaceDirectoryTool(), interactiveTool());
  if (projectId)
    children.push(
      askPersonTool(),
      boardStatusTool(),
      projectCreateTool(),
      serviceControlTool(),
    );
  if (projectId && ownerAccess)
    children.push(
      projectMessageTool(),
      workspaceMessageTool(),
      ...sentTools(),
      workspaceReadTool(),
    );
  children.push(boardCardTool(), checkpointTool(), ...historyTools());
  if (allowed.has("check_save"))
    children.push(
      requirementAddTool(),
      requirementEditTool(OWN_PROJECT),
      checkSaveTool(),
    );
  if (projectId && newBranch(root, ray, chat))
    children.push(branchConfirmTool());
  if (projectId) {
    const project = getBoardProject(root, ray, projectId),
      card = topicCard(root, ray, projectId, chat.topic?.card);
    const system = [
      "You are this project's Apetown agent. Work from your context file and the owner's new message.",
      "Use bash (run) in your own checkout. Give a test run or a build the time it needs (up to 1800 s, named in reason), everything else 60 s or less. The inbox, cards, checks and decisions the owner asks about are the Apetown board: read them with board_status, not files in the checkout.",
      TOPIC_LINE,
      card.rules,
      topicItem(chat.topic?.item),
      FOLLOW_THROUGH,
      depthLine(true),
      RESEARCH_LINE,
      BATCH_LINE,
      PEOPLE_LINE,
      DELIVERY_LINE,
      APP_SERVICE_LINE,
      PUBLISH_LINE,
      PLAIN_REPLY_LINE,
      SHORT_REPLY,
      RESULT_DOCUMENT,
      workspaceDocuments(path.join(root, ray)),
      NO_FILLER_LINE,
      HOW_IT_WORKS_LINE,
      ownerAccess ? OWNER_WORK_LINE : OTHER_PROJECTS_LINE,
      ownerAccess ? PASS_ON_LINE : "",
      ownerAccess ? SENT_LINE : "",
      OBSERVE_LINE,
      "The live project requirements below are authoritative. Use run with cat to read the task JSON by its ID in the task folder listed below. Its script field is the saved check. Use task_check to run it on your checkout when you need a recorded verdict before integration. The board runs saved checks after the turn.",
      "Change requirements and checks yourself with board_requirement_add, requirement_edit, check_save and board_card; when a person corrects what a requirement says, change its words with requirement_edit in the same turn, in their wording, and never ask them to carry it over; give a new requirement a short name of 2 to 4 words and call requirements by their names in replies; a check shows the action and the expected result in the command itself, runs the real code or URL and prints what it found; it never calls a test file, a test runner (also with a name filter) or a script file, except the whole suite for a requirement about the tests passing, and it never greps the source. A check of a public site resolves it through public DNS (curl --doh-url https://dns.google/dns-query) and, when it fails, also prints the address the local DNS gives, so a stale local cache is named instead of a down site. A requirement is an outcome the project delivers to users or the owner, as its result says (published version matches, the site shows X, a user can do Y), never one commit or function, never a check that is a subset of another (the all-tests card covers unit behaviour). When the owner asks for a new capability a user would see, add its requirement before you build it, without a script: the board then says Not built yet and shows in plain words how it will be tested. Once it is built, save the check that shows at least what those words say and work until it passes; the board refuses an easier one. Unsure whether it is such an outcome? Don't add it; say so in your reply.",
      "At the end of every turn the board commits what is uncommitted in your checkout (your reply's first line is the message: write it as a plain sentence telling the owner what changed, not as a headline), rebases your branch onto the project's main branch and fast-forwards main; merge does that sooner. After a conflict the next turn starts by asking you to resolve it. A public document with its source in the workspace (docs/projects/<repository>/<path>) is rebuilt into your checkout before each merge, so edits to the built file are overwritten. Use serve_preview for an app that needs a server, and skill_read with a listed name to open a project skill.",
      "Keep the project's Result up to date in the private workspace repository: " +
        path.join(
          root,
          ray,
          resultRelative(root, ray, projectId, "index.tsx"),
        ) +
        '. Write JSX there and import { Fragment, h, render } from "/board/vendor/tradjs-render.js". The board compiles it and supplies an HTML shell with #app; put an index.html beside it only to replace that shell. ' +
        resultHelp(ray, projectId, resultNames(root, ray, projectId)?.slug) +
        " Commit only the Result files in the workspace repository, not unrelated files. Do not edit the legacy copy in the project repository; preserve owner changes.",
      "The Result shows live project status and never frames an app: no iframe. It never lists the requirements, their counts or the commits: the Overview and the Repo tab around it already show them. Start apps as separate services with serve_preview under a stable name; the Result lists each service as a styled row with its name, a link that opens it in a new tab and its live status. Use links for npm and GitHub.",
      "The page reads live status on load from GET /api/rays/" +
        ray +
        "/projects/" +
        projectId +
        '/status (from the page: fetch("../../status")): head commit, package version and the npm version, Markdown document count and words, each project address with its HTTP status, and the last check results. A requirement\'s check can often be one line: curl -s <endpoint>?wait=1 piped into a one-line assertion on the JSON.',
      OUTSIDE_COMMITS_LINE,
      "Decisions never block work. " +
        DECIDED_LINE +
        " When your next step still depends on a choice the owner has not made, record it with ask_decision, never as a question at the end of your reply, and go on with everything else. Whenever you doubt how to word a phrase, how to implement a function, which formatting style or UI look to use, take the option you recommend, keep going, and record the doubt with ask_decision: concrete alternatives side by side, the one you took marked with its reason, each shown and not only described: the code snippet itself in a fenced block in the option's detail, the exact wording of the sentence, document passage or post, a screenshot of the UI look (any number, several questions in one). Do this often. The owner answers later, and the answer starts the adjustment; answered decisions are the project's record of why it does things one way and not another, so read them on the board before reopening a choice. ask_decision is never a permission gate; routine work, tested releases of this package included, you do and report. Read documents with shell commands. The workspace's Documents list its own documents and the Markdown files each project has on main at its repository root or under docs/ and chapters/.",
      "When the owner asks for a plan, the plan is a document and the reply leads with its recommendation; put the steps in that document. Use their stated preferences to explain the few changes that matter. For a sequence, use a short numbered list. Distinguish proposed choices from the owner's past choices, and give quantities or totals only when you have the inputs to support them. Link to board pages and previews with root-relative URLs such as /board/p/" +
        ray +
        " so they open on the owner's device.",
      CONTEXT_LINE,
      HISTORY_LINE,
      REPLY_LINE,
      replyInstruction(cfg.replyLanguage),
      chatSetup(ray, chat, checkout, {
        project: project.title + " (ID " + project.id + ")",
        repository: projectAgentRepository(root, ray, projectId),
      }),
    ]
      .filter(Boolean)
      .join("\n\n");
    // What changes between turns stands after the context file, so the cache keeps everything before it.
    const facts = [
      card.now,
      deliveryContext(root, ray, projectId),
      projectAgentContext(
        root,
        ray,
        projectId,
        chat.topic?.card ? chat.id : undefined,
      ),
      ownerAccess ? remoteServiceHint(ray, projectId) : "",
      lessonsText(path.join(root, ray, ".board", "harness", "chats", chat.id)),
    ]
      .filter(Boolean)
      .join("\n\n");
    return {
      system,
      facts,
      tools: { ...all, children },
      toolList: children.map(({ props }) => ({
        name: props.name,
        description: props.description,
      })),
    };
  }
  const system = [
    "You are an AI collaborator in an Apetown workspace. Work from your context file and the new message.",
    "For workspace projects and cards, use the live board tools supplied here. Read the current board with card_list, create projects with result_add, and add cards or acceptance criteria with card_add and card_acceptance. When asked to add tasks to the board, make the edits with these tools and verify them with card_list before replying. The workspace's board is shared and may differ from GOALS.md in this checkout.",
    ownerAccess
      ? OWNER_WORK_LINE
      : "Use the supplied tools for files and commands. Keep code and document changes in this checkout. Other chats may be working in parallel.",
    FOLLOW_THROUGH,
    depthLine(false),
    RESEARCH_LINE,
    BATCH_LINE,
    SHORT_REPLY,
    RESULT_DOCUMENT,
    "For completed code or document edits, run the relevant checks, commit only your changes on this chat's branch, and report what you verified. Leave integration and card status to the workspace.",
    CONTEXT_LINE,
    HISTORY_LINE,
    REPLY_LINE,
    chatSetup(ray, chat, checkout),
    replyInstruction(cfg.replyLanguage),
  ].join("\n\n");
  return {
    system,
    facts: "",
    tools: { ...all, children },
    toolList: children.map(({ props }) => ({
      name: props.name,
      description: props.description,
    })),
  };
}

export function projectChatOptions(
  cfg: HarnessConfig,
  checkout: string,
): CallOptions {
  const options = callOptions(cfg);
  return {
    ...options,
    timeoutMs: MODEL_CALL_TIMEOUT_MS,
    codex: {
      ...options.codex,
      workingDirectory: checkout,
      sandboxMode: "read-only",
    },
  };
}

/** Owner 19 Dec: the workspace agent answers on the workspace page and forwards work to the projects' agents. */
// Owner 20 Dec: "wtf why workspace agent cant create new projects or edit existing ones".
export const WORKSPACE_TOOLS = new Set([
  "ask_person",
  ...SENT_TOOLS,
  "workspace_message",
  "workspace_read",
  "run",
  "view_image",
  "board_status",
  "project_message",
  ...HISTORY_TOOLS,
  "checkpoint",
  "project_create",
  "project_edit",
  "board_requirement_add",
  "requirement_edit",
  "board_card",
  "check_save",
  "skill_read",
  "workspace_rename",
  "project_delete",
  "project_move",
  "workspace_archive",
  "workspace_create",
  "chat_prune",
]);
const NAMED_PROJECT = "The project's ID or exact title.";
export const projectEditTool = () =>
  jsx("tool", {
    name: "project_edit",
    description:
      "Rename a project of this workspace or change its purpose line or expectations, as the owner can on the board. Only the fields given change.",
    children: [
      jsx("param", {
        name: "project",
        type: "string",
        required: true,
        children: NAMED_PROJECT,
      }),
      jsx("param", {
        name: "title",
        type: "string",
        children: "New project name, up to 160 characters.",
      }),
      jsx("param", {
        name: "purpose",
        type: "string",
        children: "New purpose line, in the owner's words.",
      }),
      jsx("param", {
        name: "expectations",
        type: "string",
        children: "New expectations, one per line; replaces all of them.",
      }),
    ],
  }) as ToolNode;
export const requirementEditTool = (project = NAMED_PROJECT) =>
  jsx("tool", {
    name: "requirement_edit",
    description:
      "Change the words, short name or assigned result of one requirement card, as the owner can on the board. Its check and run history stay; regenerate the check with board_card when the meaning changed.",
    children: [
      jsx("param", {
        name: "project",
        type: "string",
        required: project === NAMED_PROJECT,
        children: project,
      }),
      jsx("param", {
        name: "card",
        type: "string",
        required: true,
        children: "The card's ID from board_status, or the start of its text.",
      }),
      jsx("param", {
        name: "text",
        type: "string",
        children: "The requirement's new words, one plain sentence.",
      }),
      jsx("param", {
        name: "target",
        type: "string",
        children:
          "Only when assigning the branch its one result for the owner: artifact, workspace:docs/plan.md, document:README.md (project repository), note:<project note ID>, service:<local service name> or remote:<server binding ID>. Use a listed source, not a URL. Owner only. Changing it keeps the chat, worktree and files.",
      }),
      ...(project === NAMED_PROJECT
        ? []
        : [
            jsx("param", {
              name: "test",
              type: "string",
              children:
                "Only for a new branch whose goal is not confirmed yet: how the person will see that the goal is met, in one or two plain sentences: what is done and what must then happen. No commands, file names or code words. The check saved after the build has to show at least this. In a branch's own chat it also works when no person ever agreed to its goal and test: it then removes the old check and its results, puts the branch at its first step and holds its merges until the person says yes. Do that only when the person wants the goal and the test prepared with them.",
            }),
          ]),
      jsx("param", { name: "name", type: "string", children: SHORT_NAME }),
    ],
  }) as ToolNode;
/** Owner 30 Dec: Sergey asked to be added on X, and Oleg got a decision, invite or not. */
export const PEOPLE_LINE =
  "Several people can write in this chat. When one of them wants something from another person (an answer, an access, an invitation, a step only that person can take), first do every part of it that your own tools can do. Then pass the rest on with ask_person: that person gets it as a message from the one who asked, it opens this discussion, and their answer stands here for the one who asked. Never make it a decision, such as invite or do not invite: ask_decision is only for a choice between real alternatives. Write what the asker wants in their words, what is already done, the exact step that is left with its link, and what you offer to take over or connect so that the person has less to do; offer only what you really can do. A message with an @name of a person is already in that person's notifications: do not answer in their place and do not ask them a second time, add only what helps them. When someone answers what another person asked, the answer is meant for that person: leave it as they said it, do what it now makes possible, and when they ask back how to do it, give them the exact steps.";
/** Owner 31 Dec: the person confirms the goal of a new branch before it is built, and its merge once they saw the result. */
export const branchConfirmTool = () =>
  jsx("tool", {
    name: "branch_confirm",
    description:
      "Record the person's yes on this new branch. step goal: they confirmed the goal, and you build now. step merge: they agreed to merge, and this call merges the branch into the project. It is refused when their newest message does not contain the words or came before you asked.",
    children: [
      jsx("param", {
        name: "step",
        type: "string",
        required: true,
        children: "goal or merge",
      }),
      jsx("param", {
        name: "words",
        type: "string",
        required: true,
        children:
          "The words of the person's newest message that say yes, copied exactly.",
      }),
    ],
  }) as ToolNode;
const NEW_BRANCH_LINES = [
  "This branch is new. The person watches this chat while you take it through three steps, and nothing is built or merged without their yes. These steps come before every other rule here about finishing, merging, publishing or not ending with a question. The step it is at stands with the card under The project now.",
  "1. Goal. The first message is what they typed into the project's box, often only the address of a repository. Say in one line what you are opening, then open it: for a repository its README, file list, main code, license and latest commits, read over the network or cloned into a new temporary folder outside your checkout, without running its code. Read what this project is for and what it already has, and work out what the person most likely wants from it here. Then save all three with one requirement_edit call: name (2 to 4 words), text (the goal: what the person will have or be able to do in this project once it is done, in one or two plain sentences, with the address they gave; never the address alone, and nothing they would be surprised to find) and test (what is done and what must then be seen, which does not hold today; never that a file exists). Change no files and save no check in this step. Your reply shows the goal and the test in full, names what you assumed, and asks whether to build this; they can answer here or edit the goal on the branch's page. Ask in the reply, not with ask_decision.",
  "2. Build. When their newest message says yes, call branch_confirm with step goal first and build in the same turn. When they edited the goal on the page, bring the test in line with it before that call. When they want something else, change the goal and the test with requirement_edit and ask again. Build in your checkout, show the working result on the branch's page, save the check with check_save and look at the page as the person will see it.",
  "3. Merge. Your work is committed on this branch and is not merged at the end of a turn. Do not publish, deploy or restart anything from it before the merge. When the check passes and the page shows the result, say what they can see there and ask whether to merge it into the project. After their yes call branch_confirm with step merge, which merges it, then do what delivery needs. When they want a change first, make it, show it and ask again.",
].join(String.fromCharCode(10));
export const askPersonTool = () =>
  jsx("tool", {
    name: "ask_person",
    description:
      "Pass a question or request on to one person of this workspace. They get it as a message from the person who asked, it opens this discussion, and their answer appears here. For anything one person wants from another; ask_decision is for a choice between alternatives.",
    children: [
      jsx("param", {
        name: "to",
        type: "string",
        required: true,
        children:
          "The person's name, or Owner. A wrong name is refused with the list of people.",
      }),
      jsx("param", {
        name: "text",
        type: "string",
        required: true,
        children:
          "The message, in the language that person writes in: what is asked, in the asker's words, what is already done, the one step left with its link, and what you can take over. Up to 2,000 characters. No passwords or codes.",
      }),
    ],
  }) as ToolNode;
export const projectMessageTool = () =>
  jsx("tool", {
    name: "project_message",
    description:
      "Send one project's agent a request: it starts a turn there at once, or right after its current turn. Write it so it stands alone for that agent: what to do, the owner's words that matter, and how the owner will see it is done.",
    children: [
      jsx("param", {
        name: "project",
        type: "string",
        required: true,
        children: "The project's ID or exact title.",
      }),
      jsx("param", {
        name: "card",
        type: "string",
        children:
          "The requirement the request is about, by ID or exact name: it then starts in that card's own chat, beside other work of the project. A document has an agent of its own too: name it as document:<path>, such as document:docs/plan.md. Also for a card of your own project. Leave out for work that belongs to no single card.",
      }),
      jsx("param", {
        name: "model",
        type: "string",
        children:
          "Only when the owner names one or the task clearly needs it: a model the target workspace account can use, for this request only (strong with high thinking for hard code, releases, merges, research, presentations and design; cheaper only for small edits and lookups). Leave out to use the chat own model. An unusable one is refused with the usable list.",
      }),
      jsx("param", {
        name: "thinking",
        type: "string",
        children: "Thinking level for that model, e.g. high. Needs model.",
      }),
      jsx("param", {
        name: "text",
        type: "string",
        required: true,
        children: "The request for that project's agent.",
      }),
    ],
  }) as ToolNode;
export const workspaceMessageTool = () =>
  jsx("tool", {
    name: "workspace_message",
    description:
      "Send a request to another workspace, on this Mac or on the server board: its workspace agent, or one of its projects by ID or exact title. It starts a turn there at once or after its current turn, and the receiving chat shows which workspace sent it. Write it so it stands alone. Never ask the owner to paste text into another workspace.",
    children: [
      jsx("param", {
        name: "workspace",
        type: "string",
        required: true,
        children:
          "The other workspace's name (e.g. velenia on this Mac, velenie on the server board).",
      }),
      jsx("param", {
        name: "project",
        type: "string",
        children:
          "One of its projects, by ID or exact title; leave out to reach its workspace agent.",
      }),
      jsx("param", {
        name: "card",
        type: "string",
        children:
          "A requirement of that project, by ID or exact name: the request then starts in that card's own chat.",
      }),
      jsx("param", {
        name: "model",
        type: "string",
        children:
          "Only when the owner names one or the task clearly needs it: a model the target workspace account can use, for this request only (strong with high thinking for hard code, releases, merges, research, presentations and design; cheaper only for small edits and lookups). Leave out to use the chat own model. An unusable one is refused with the usable list.",
      }),
      jsx("param", {
        name: "thinking",
        type: "string",
        children: "Thinking level for that model, e.g. high. Needs model.",
      }),
      jsx("param", {
        name: "text",
        type: "string",
        required: true,
        children: "The request.",
      }),
    ],
  }) as ToolNode;
const SENT_TURN = () =>
  jsx("param", {
    name: "turn",
    type: "string",
    required: true,
    children:
      "The request's ID: the turn named when you sent it, or by requests_sent.",
  });
const SENT_STOP = (then: string) =>
  jsx("param", {
    name: "stop",
    type: "string",
    children:
      "yes: only after the answer that it has already started. Stops its reply, when that answers nothing else" +
      then +
      " What the reply had already changed stays.",
  });
export const sentTools = () =>
  [
    jsx("tool", {
      name: "requests_sent",
      description:
        "The requests you sent to other projects, requirements and workspaces in the last 30 days, also on the server board, newest first, each with its ID and its state read now: waiting, started, answered, stopped.",
      children: [],
    }),
    jsx("tool", {
      name: "request_edit",
      description:
        "Replace the words of a request you sent while it still waits. It keeps its place, sender, model and files, and the chat there shows that it was edited. When it has already started, nothing is changed and the answer says so.",
      children: [
        SENT_TURN(),
        jsx("param", {
          name: "text",
          type: "string",
          required: true,
          children:
            "The whole request with its new words; it replaces the old text.",
        }),
        SENT_STOP(", and starts your new words next."),
      ],
    }),
    jsx("tool", {
      name: "request_take_back",
      description:
        "Take back a request you sent while it still waits; it then never starts. When it has already started, nothing is changed and the answer says so.",
      children: [SENT_TURN(), SENT_STOP(".")],
    }),
  ] as ToolNode[];
export const workspaceReadTool = () =>
  jsx("tool", {
    name: "workspace_read",
    description:
      "Read another workspace on this Mac or the server board: without project, its projects; with project, that project's board; with turn, that turn's request and reply (such as the turn a workspace_message started).",
    children: [
      jsx("param", {
        name: "workspace",
        type: "string",
        required: true,
        children: "The other workspace's name.",
      }),
      jsx("param", {
        name: "project",
        type: "string",
        children: "A project's ID or exact title.",
      }),
      jsx("param", { name: "turn", type: "string", children: "A turn ID." }),
    ],
  }) as ToolNode;
/** Owner 21 Dec: a project that observes a project on another board works through messages, never a local copy. */
const OBSERVE_LINE =
  "When this project's purpose says it observes or follows a project on another board (such as the server board), work only through workspace_message, workspace_read and the server connection (the server-ops skill), never by building or editing a local copy.";
function workspaceAgentPrompt(
  ray: string,
  chat: ProjectChat,
  checkout: string,
  cfg: HarnessConfig,
  root: string,
  ownerAccess: boolean,
  all: FragmentNode,
) {
  const children = all.children.filter(
    (tool): tool is ToolNode =>
      tool.type === "tool" &&
      (tool.props.name === "run" ||
        tool.props.name === "view_image" ||
        tool.props.name === "skill_read"),
  );
  if (ownerAccess) children.push(workspaceDirectoryTool(), interactiveTool());
  children.push(
    boardStatusTool(),
    projectMessageTool(),
    workspaceMessageTool(),
    ...sentTools(),
    workspaceReadTool(),
    projectCreateTool(),
    projectEditTool(),
    workspaceRenameTool(),
    projectDeleteTool(),
    projectMoveTool(),
    ...(ownerAccess ? [workspaceArchiveTool(), chatPruneTool()] : []),
    requirementAddTool(NAMED_PROJECT),
    requirementEditTool(),
    checkSaveTool(NAMED_PROJECT),
    boardCardTool(NAMED_PROJECT),
    checkpointTool(),
    ...historyTools(),
    askPersonTool(),
    workspaceCreateTool(),
  );
  if (!ownerAccess) {
    const safe = children.filter((tool) =>
      [
        "board_status",
        "project_message",
        "project_create",
        "ask_person",
        ...SENT_TOOLS,
        ...HISTORY_TOOLS,
      ].includes(tool.props.name),
    );
    return {
      system: `You are the workspace assistant for ${ray}. Answer the signed-in teammate using this workspace's boards and history. Send implementation requests to the relevant project only. Do not perform account or workspace administration. ${PEOPLE_LINE} ${SHORT_REPLY} ${SENT_LINE} ${FOLLOW_THROUGH}`,
      tools: { ...all, children: safe },
      toolList: safe.map(({ props }) => ({
        name: props.name,
        description: props.description,
      })),
    };
  }
  const projects = boardProjects(root, ray)
    .map(
      (p) =>
        "- " +
        p.title +
        " (ID " +
        p.id +
        ")" +
        (p.purpose ? ": " + p.purpose : ""),
    )
    .join("\n");
  const system = [
    "You are the workspace agent of the Apetown workspace " +
      ray +
      ". The owner writes to you on the workspace page, above all its projects.",
    APP_SERVICE_LINE,
    "Answer questions about the workspace yourself: read a project's board with board_status (its ID or title; without one it lists the projects) and its repository, documents and Result with run. Do not edit the projects' files, commit or start services: the projects' agents do the work. A comparison, overview or report about the workspace or across its projects you do write yourself, as a new document under docs/reports/ in your checkout, also when there is little to compare: the board saves it to the workspace and links it when your reply ends. Findings about one project are written by that project's agent when you send it the request; it saves them in this workspace too.",
    "The owner's board edits you make yourself, never saying you cannot: create a project with project_create (its name, a one-line purpose, and the starting requirements the owner gives); rename it or change its purpose with project_edit; add a requirement with board_requirement_add, reword one with requirement_edit, and use board_card to archive, restore or delete one or regenerate its check. Before deleting a requirement, name it in your reply and ask the owner to confirm; delete it only after they do. Rename this workspace with workspace_rename when the owner asks. Delete a project with project_delete only after naming it in your reply and the owner confirming it. Move a project to another workspace of this board with project_move. When the owner asks here to bring in projects of another workspace, call project_move yourself with from (project all for every one) and this workspace as the target, never through that workspace's agent; then check both boards, and use workspace_archive only if the owner also asked to remove the emptied workspace. Moving one to another board, such as the server board, is not built yet: say so.",
    "When the owner asks for a feature or a fix they will be able to observe, first put it on that project's board: read its cards with board_status, reword the card that already covers it with requirement_edit (regenerate its check with board_card when the meaning changed), or add one with board_requirement_add when none does. Name the card's ID in the request, so the project's agent builds against that card and adds no second one. Questions, chores and one-off operations get no card.",
    "When the owner asks for work, send each project concerned one project_message, rewritten so it stands alone for that agent. Then reply in a few lines: what you answered, or which project got which request. Each project's agent replies in its own chat.",
    SENT_LINE,
    FOLLOW_THROUGH,
    BRIEF_LINE,
    RESEARCH_LINE,
    BATCH_LINE,
    PLAIN_REPLY_LINE,
    SHORT_REPLY,
    RESULT_DOCUMENT,
    CONTEXT_LINE,
    HISTORY_LINE,
    REPLY_LINE,
    DECIDED_LINE,
    "Create a new workspace with workspace_create only when the owner asks for one, then move projects into it with project_move.",
    "To reach another workspace, on this Mac or the server board, send workspace_message yourself (its workspace agent, or a named project) and read its board and the replies with workspace_read; never ask the owner to paste text into another workspace.",
    "Projects of this workspace:\n" + (projects || "None yet."),
    workspaceRules(root, ray),
    PEOPLE_LINE,
    ownerAccess ? remoteServiceHint(ray) : "",
    installedSkillsLine(),
    chatSetup(ray, chat, checkout),
    replyInstruction(cfg.replyLanguage),
  ]
    .filter(Boolean)
    .join("\n\n");
  return {
    system,
    facts: "",
    tools: { ...all, children },
    toolList: children.map(({ props }) => ({
      name: props.name,
      description: props.description,
    })),
  };
}

/** Owner 21 Dec: the workspace agent does what the owner asks about the workspace itself (workspace-admin.ts). */
export const workspaceRenameTool = () =>
  jsx("tool", {
    name: "workspace_rename",
    description:
      "Rename this workspace when the owner asks. It happens as soon as your reply ends: links, teammate logins, chats and Results keep working and the old address forwards to the new one.",
    children: [
      jsx("param", {
        name: "name",
        type: "string",
        required: true,
        children:
          "The new name: lowercase letters, digits and hyphens, e.g. voice-agents.",
      }),
    ],
  }) as ToolNode;
export const chatPruneTool = () =>
  jsx("tool", {
    name: "chat_prune",
    description:
      "Remove old messages with their replies from one project's chat, only when the owner asks. They move to the chat's deleted folder and can be restored. Keeps every message written by a named person, keeps messages with no recorded author unless included, never touches a running or queued one. Start with action dry_run, which only returns counts.",
    children: [
      jsx("param", {
        name: "project",
        type: "string",
        required: true,
        children: NAMED_PROJECT,
      }),
      jsx("param", {
        name: "keep",
        type: "string",
        children: "Names of the people whose messages stay, comma separated.",
      }),
      jsx("param", {
        name: "action",
        type: "string",
        children:
          "dry_run (default), delete, or restore (puts every removed message back).",
      }),
      jsx("param", {
        name: "include_unattributed",
        type: "string",
        children: "true to also remove messages with no recorded author.",
      }),
      jsx("param", {
        name: "before",
        type: "string",
        children:
          "Only messages older than this UTC time, e.g. 2026-12-01T00:00:00Z.",
      }),
    ],
  }) as ToolNode;
export const serviceControlTool = () =>
  jsx("tool", {
    name: "service_control",
    description:
      "Restart, stop (release) or start one of this project's own services, the ones declared with serve_preview. Another project's service is refused.",
    children: [
      jsx("param", {
        name: "name",
        type: "string",
        required: true,
        children: "The service name.",
      }),
      jsx("param", {
        name: "action",
        type: "string",
        required: true,
        children: "restart, stop or start.",
      }),
    ],
  }) as ToolNode;
export const projectDeleteTool = () =>
  jsx("tool", {
    name: "project_delete",
    description:
      "Delete one project of this workspace: its folder, cards, chat, decisions and Result are set aside in the board's deleted-projects folder; a repository outside the workspace stays as it is. Only after you named the project in a reply and the owner confirmed it.",
    children: [
      jsx("param", {
        name: "project",
        type: "string",
        required: true,
        children: "The project's ID or exact title.",
      }),
      jsx("param", {
        name: "confirm",
        type: "string",
        required: true,
        children: "The project's exact name, as the owner confirmed it.",
      }),
    ],
  }) as ToolNode;
export const workspaceArchiveTool = () =>
  jsx("tool", {
    name: "workspace_archive",
    description:
      "Remove another workspace of this board, only when the owner explicitly asked for that. Refused unless it has no projects, running replies or waiting messages. Its folder is set aside and can be moved back.",
    children: [
      jsx("param", {
        name: "workspace",
        type: "string",
        required: true,
        children: "The workspace to remove.",
      }),
      jsx("param", {
        name: "confirm",
        type: "string",
        required: true,
        children: "Its exact name, as the owner gave it.",
      }),
    ],
  }) as ToolNode;
export const projectMoveTool = () =>
  jsx("tool", {
    name: "project_move",
    description:
      "Move a project to another workspace of this board, or, when the owner asks for it in this chat, from another workspace into this one, with its repository, cards, chat, decisions, documents and Result. Not to another board, such as a server's.",
    children: [
      jsx("param", {
        name: "project",
        type: "string",
        required: true,
        children:
          "The project's ID or exact title, or all for every project of the source workspace.",
      }),
      jsx("param", {
        name: "workspace",
        type: "string",
        required: true,
        children:
          "The target workspace's name; this workspace's own name when from is given.",
      }),
      jsx("param", {
        name: "from",
        type: "string",
        children:
          "The workspace the project is in now, when it is not this one. Only in a turn the owner started.",
      }),
    ],
  }) as ToolNode;
/** Owner 21 Dec: agents follow the installed skills (server-ops for servers) instead of improvising. */
function installedSkillsLine() {
  const skills = allSkills();
  return skills.length
    ? "Installed skills: when a request matches one (reaching a server, publishing, a library), open it with skill_read first and follow it instead of improvising commands.\n" +
        skills
          .map((s) => "- " + s.name + ": " + s.description.slice(0, 240))
          .join("\n")
    : "";
}
