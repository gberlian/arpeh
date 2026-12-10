import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { extract } from "jsx-ai";
import { chatGPTRequest } from "./chatgpt-responses.ts";
import { chatImageAttachments, chatImageView, parseChatImages, saveChatImages, serveChatImage } from "./chat-images.ts";
import { projectChatRequest } from "./project-chat-prompt.ts";

const data = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jWioAAAAASUVORK5CYII=";
const upload = { name:"folder/screenshot.png", mimeType:"image/png", data };

test("chat images are served with their detected type and sent as user attachments", async () => {
  const root = mkdtempSync(path.join(tmpdir(), "apetown-chat-image-"));
  try {
    const images = saveChatImages(root, "gallery", parseChatImages([upload]));
    const image = images[0]!;
    expect(chatImageView(images)).toEqual([{ name:"screenshot.png", file:image.file }]);
    const response = serveChatImage(root, "gallery", image.file);
    expect(response.headers.get("content-type")).toBe("image/png");
    expect(Buffer.from(await response.arrayBuffer()).toString("base64")).toBe(data);
    expect(serveChatImage(root, "another-workspace", image.file).status).toBe(404);
    const attachments = chatImageAttachments(root, "gallery", images);
    const toolHistory = [{ role:"assistant" as const, content:"I see it." }];
    const prompt = projectChatRequest("System text", { type:"fragment", children:[] }, "Context", "What is this?", "Owner", toolHistory, attachments);
    const { messages } = extract(prompt);
    expect(messages).toHaveLength(2);
    expect(messages[0]).toMatchObject({ role:"user", attachments });
    expect(messages[1]).toMatchObject({ role:"assistant", content:"I see it." });
    const request = chatGPTRequest(prompt, "gpt-6.2-sol");
    expect(request.body.input).toMatchObject([{ role:"user", content:[
      { type:"input_text" }, { type:"input_image", image_url:"data:image/png;base64," + data },
    ] }, { role:"assistant" }]);
  } finally {
    rmSync(root, { recursive:true, force:true });
  }
});

test("chat image uploads reject unrelated bytes, mismatched media types and excess images", () => {
  expect(() => parseChatImages([{ ...upload, data:Buffer.from("text").toString("base64") }])).toThrow("valid PNG");
  expect(() => parseChatImages([{ ...upload, mimeType:"image/jpeg" }])).toThrow("valid PNG");
  expect(() => parseChatImages(Array(5).fill(upload))).toThrow("up to four");
});
