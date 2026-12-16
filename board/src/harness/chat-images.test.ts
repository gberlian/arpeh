import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { extract } from "jsx-ai";
import { chatGPTRequest } from "./chatgpt-responses.ts";
import { CHAT_IMAGE_ROUTE, chatFileNote, chatImageAttachments, chatImageView, parseChatImages, saveChatImages, serveChatImage } from "./chat-images.ts";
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

test("a zip or any other file is saved under its extension, served as a download and named to the agent by its path", async () => {
  const root = mkdtempSync(path.join(tmpdir(), "apetown-chat-file-"));
  try {
    const bytes = Buffer.from("PK\u0003\u0004 zip body"), zip = { name:"folder/data.zip", mimeType:"application/zip", data:bytes.toString("base64") };
    const saved = saveChatImages(root, "gallery", parseChatImages([zip, upload]));
    expect(saved[0]!.file).toMatch(/\.zip$/);
    expect(chatImageView(saved)[0]).toEqual({ name:"data.zip", file:saved[0]!.file });
    expect(CHAT_IMAGE_ROUTE.test("/api/rays/gallery/chat-images/" + saved[0]!.file)).toBe(true);
    const response = serveChatImage(root, "gallery", saved[0]!.file);
    expect(response.headers.get("content-type")).toBe("application/octet-stream");
    expect(response.headers.get("content-disposition")).toBe("attachment");
    expect(Buffer.from(await response.arrayBuffer()).equals(bytes)).toBe(true);
    // Only the picture is shown to the model; the zip reaches the agent as a path in the message.
    expect(chatImageAttachments(root, "gallery", saved)).toHaveLength(1);
    const note = chatFileNote(root, "gallery", saved);
    expect(note).toContain("- data.zip: ");
    expect(note).toContain(saved[0]!.file);
    expect(note).not.toContain(saved[1]!.file);
    expect(chatFileNote(root, "gallery", [saved[1]!])).toBe("");
    expect(parseChatImages([{ ...zip, name:"fake.png" }])[0]!.ext).toBe("bin");
    expect(() => parseChatImages([{ ...zip, data:"" }])).toThrow("could not be read");
  } finally {
    rmSync(root, { recursive:true, force:true });
  }
});
