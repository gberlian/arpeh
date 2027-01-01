/** Owner 31 Dec: a new branch prepares its name, goal and test in its own chat and asks the person to confirm them. After
 * their yes it builds and shows the result on its page, asks whether to merge, and merges after a second yes. */
import { existsSync } from "node:fs";
import path from "node:path";
import {
  addBoardTask,
  boardTask,
  saveBoardTask,
  withTaskCheck,
  type BoardTask,
} from "./board-tasks.ts";
import { taskLane } from "./card-lane.ts";
import {
  DeliveryError,
  getBoardProject,
  projectCodeRepository,
} from "./delivery-projects.ts";
import {
  answeredMessage,
  checkoutPath,
  openCardTopic,
  queueProjectChat,
  type ProjectChat,
} from "./harness/project-chats.ts";

type BranchChat = Pick<ProjectChat, "id" | "projectId" | "topic">;

/** The box on a project's page: the branch opens its chat at once, and its agent starts from the words typed there. */
export async function startBranch(
  root: string,
  ray: string,
  project: string,
  body: Record<string, unknown>,
  who: { by?: string; author?: string; ownerAccess?: boolean },
  target?: BoardTask["target"],
) {
  const made = addBoardTask(
    root,
    ray,
    project,
    body,
    {
      stage: "goal",
      chat: "",
    },
    target,
  );
  const topic = await openCardTopic(
    root,
    ray,
    getBoardProject(root, ray, project),
    made.id,
    { by: who.by, author: who.author },
  );
  const task =
    made.branch && !made.branch.chat
      ? saveBoardTask(root, ray, {
          ...made,
          branch: { stage: "goal", chat: topic.id },
        })
      : made;
  // The branch's ID is also the message's, so a repeated Add starts nothing twice.
  queueProjectChat(root, ray, topic.id, {
    id: made.id,
    text: made.text,
    ...who,
    queue: true,
  });
  return { ...task, checking: false, topic: topic.id };
}

/** The requirement of a chat whose branch is not merged for the first time yet. */
export function newBranch(root: string, ray: string, chat: BranchChat) {
  const card = chat.topic?.card;
  if (!card || !chat.projectId) return;
  try {
    const task = boardTask(root, ray, chat.projectId, card);
    return task.branch ? task : undefined;
  } catch (error) {
    if (error instanceof DeliveryError) return;
    throw error;
  }
}

/** Its work stays on the branch until a person says yes to merging. */
export const waitsForYes = (task?: Pick<BoardTask, "branch">) =>
  !!task?.branch && task.branch.stage !== "merge";

/** Where a check runs: an unmerged new branch is tested in its own checkout, because the project lacks its work. */
export function checkFolder(
  root: string,
  ray: string,
  task: Pick<BoardTask, "project" | "branch">,
) {
  const own = task.branch?.chat && checkoutPath(root, ray, task.branch.chat);
  return own && existsSync(path.join(own, ".git"))
    ? own
    : projectCodeRepository(root, ray, task.project) || path.join(root, ray);
}

const flat = (text: string) => text.replace(/\s+/g, " ").trim().toLowerCase();

/** Takes a new branch one step on. The yes has to stand in the person's message, sent after the agent asked. */
export async function confirmStep(
  root: string,
  ray: string,
  chat: BranchChat,
  turnId: string | undefined,
  step: unknown,
  words: unknown,
) {
  const task = newBranch(root, ray, chat);
  if (!task?.branch)
    throw new DeliveryError(
      "Nothing to confirm: this branch was merged before, and its work merges at the end of every turn.",
    );
  if (step !== "goal" && step !== "merge")
    throw new DeliveryError("Choose the step goal or merge.");
  const { stage, asked } = task.branch;
  if (step === "merge" && stage === "merge") return task;
  if (step === "goal" && stage !== "goal")
    throw new DeliveryError("The goal is already confirmed. Build it.");
  if (step === "merge" && stage === "goal")
    throw new DeliveryError("The goal is not confirmed yet.");
  if (step === "goal" && (!task.name || !task.plan))
    throw new DeliveryError(
      "Write the name, the goal and the test with requirement_edit first, then ask the person.",
    );
  const said = turnId ? answeredMessage(root, ray, chat.id, turnId) : undefined,
    yes = typeof words === "string" ? flat(words) : "";
  if (!said || !asked || said.id === asked)
    throw new DeliveryError(
      "Not confirmed: the person has not answered yet. Ask them and end your reply.",
    );
  if (!yes || !flat(said.text).includes(yes))
    throw new DeliveryError(
      "Not confirmed: give the exact words of their newest message that say yes. When it has none, ask them and end your reply.",
    );
  return withTaskCheck(root, ray, task.project, task.id, async (now) =>
    saveBoardTask(root, ray, {
      ...now,
      branch: {
        chat: chat.id,
        stage: step === "goal" ? "build" : "merge",
        asked: said.id,
      },
    }),
  );
}

/** A branch whose goal and test no person agreed to, such as one made before these steps, starts at the first step when
 * its own agent writes the test. The check that was written without them goes, with its runs. */
export function prepareAgain(
  task: BoardTask,
  chat?: BranchChat,
): BoardTask | undefined {
  if (task.branch || task.agreed || !chat || chat.topic?.card !== task.id)
    return;
  return {
    ...task,
    branch: { stage: "goal", chat: chat.id },
    script: undefined,
    planCheck: undefined,
    proves: undefined,
    explained: undefined,
    reason: undefined,
    question: undefined,
    verdict: undefined,
    error: undefined,
    runs: undefined,
    worked: undefined,
  };
}

/** After its first merge a branch is like any other. A check that runs at that moment holds the requirement for a while. */
export async function branchMerged(
  root: string,
  ray: string,
  chat: BranchChat,
) {
  const task = newBranch(root, ray, chat);
  if (task?.branch?.stage !== "merge") return;
  for (let n = 0; ; n++)
    try {
      await withTaskCheck(root, ray, task.project, task.id, async (now) =>
        saveBoardTask(root, ray, {
          ...now,
          branch: undefined,
          agreed: now.branch?.asked,
        }),
      );
      return;
    } catch (error) {
      if (n >= 60) return console.error("Closing a merged branch:", error);
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
}

/** What the button on a new branch says for the person. */
export function nextMessage(task: BoardTask) {
  const { stage, asked } = task.branch ?? {};
  if (stage === "goal")
    return asked
      ? "The goal is right. Build it."
      : "Prepare the name, the goal and the test of this branch.";
  if (stage === "merge" || (stage && taskLane(task) === "passing"))
    return "Merge it into the project.";
}
