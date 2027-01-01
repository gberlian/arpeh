import { expect, test } from "bun:test";
import { personalAgentPrompt } from "./personal-agent.ts";
import {
  projectMessageTool,
  workspaceMessageTool,
} from "./project-chat-prompt.ts";

// Owner 1 Jan: ChatGPT answered "Request blocked." when an agent passed on work. The same saved requests went through once
// the form's field named thinking, which only meant the effort, was called effort.
test("no form an agent fills to pass on work has a field named thinking", () => {
  const forms = {
    personal: JSON.stringify(personalAgentPrompt({})),
    project: JSON.stringify(projectMessageTool()),
    workspace: JSON.stringify(workspaceMessageTool()),
  };
  for (const form of Object.values(forms)) {
    expect(form).toContain('"name":"effort"');
    expect(form).not.toContain('"name":"thinking"');
  }
});
