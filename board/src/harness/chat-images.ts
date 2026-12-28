import {
  CHAT_IMAGE_TYPES,
  MAX_CHAT_FILE_BYTES,
  MAX_CHAT_IMAGE_BYTES,
  MAX_CHAT_IMAGES,
} from "../chat-image-limits.ts";
export {
  CHAT_IMAGE_TYPES,
  MAX_CHAT_FILE_BYTES,
  MAX_CHAT_IMAGE_BYTES,
  MAX_CHAT_IMAGES,
} from "../chat-image-limits.ts";
import { createHash, randomUUID } from "node:crypto";
import {
  lstatSync,
  closeSync,
  mkdirSync,
  openSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import type { MessageAttachment } from "jsx-ai";
import { harnessDir } from "./inbox.ts";

const png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const formats = {
  png: {
    mime: "image/png",
    valid: (b: Buffer) => b.subarray(0, 8).equals(png),
  },
  jpg: {
    mime: "image/jpeg",
    valid: (b: Buffer) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  },
  gif: {
    mime: "image/gif",
    valid: (b: Buffer) => /^GIF8[79]a$/.test(b.toString("ascii", 0, 6)),
  },
  webp: {
    mime: "image/webp",
    valid: (b: Buffer) =>
      b.toString("ascii", 0, 4) === "RIFF" &&
      b.toString("ascii", 8, 12) === "WEBP",
  },
} as const;
type Format = keyof typeof formats;
const extensions = Object.keys(formats) as Format[];
export const MAX_CHAT_IMAGE_JSON =
  Math.ceil(MAX_CHAT_FILE_BYTES / 3) * 4 + 128 * 1024;
export const CHAT_IMAGE_ROUTE =
  /^\/api\/rays\/([a-z0-9-]+)\/chat-images\/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\.[a-z0-9]{1,8})$/;
export const CHAT_IMAGE_SEND_ROUTE =
  /^\/api\/(?:personal\/(?:talk|chats\/[a-z0-9-]+)|rays\/[a-z0-9-]+\/(?:chat|chats\/[a-z0-9-]+|projects\/[a-z0-9-]+\/chat)|board\/project\/[a-z0-9-]+\/chat|team\/project)$/;
export class ChatImageError extends Error {
  readonly status = 400;
}

export type ChatImage = { file: string; name: string; hash: string };
export type ChatImageUpload = Omit<ChatImage, "file"> & {
  ext: string;
  bytes: Buffer;
};
const imageDirectory = (root: string, ray: string) =>
  path.join(harnessDir(root, ray), "chat-images");

export function parseChatImages(value: unknown): ChatImageUpload[] {
  if (value == null) return [];
  if (!Array.isArray(value) || value.length > MAX_CHAT_IMAGES)
    throw new ChatImageError("Attach up to four files.");
  let size = 0;
  return value.map((item) => {
    const { name, data, mimeType } = item ?? {};
    if (
      typeof data !== "string" ||
      !data.length ||
      data.length > MAX_CHAT_IMAGE_JSON ||
      data.length % 4 !== 0
    ) {
      throw new ChatImageError("The file could not be read.");
    }
    const bytes = Buffer.from(data, "base64");
    size += bytes.length;
    if (size > MAX_CHAT_FILE_BYTES)
      throw new ChatImageError("Attachments can total up to 32 MB.");
    if (bytes.toString("base64") !== data)
      throw new ChatImageError("The file could not be read.");
    const filename =
      typeof name === "string"
        ? name
            .split(/[\\/]/)
            .at(-1)
            ?.replace(/[\u0000-\u001f\u007f]/g, "")
            .slice(0, 160)
        : "";
    let ext: string;
    if (CHAT_IMAGE_TYPES.includes(mimeType)) {
      // A picture is shown to the model, so its bytes must be what its type says.
      const found = extensions.find(
        (key) => formats[key].mime === mimeType && formats[key].valid(bytes),
      );
      if (!found)
        throw new ChatImageError(
          "Attach a valid PNG, JPEG, GIF or WebP image.",
        );
      if (bytes.length > MAX_CHAT_IMAGE_BYTES)
        throw new ChatImageError("An image can be up to 8 MB.");
      ext = found;
    } else {
      // Any other file keeps its own extension; one named like a picture but not sent as one is not treated as a picture.
      const named = /\.([a-z0-9]{1,8})$/.exec(
        (filename || "").toLowerCase(),
      )?.[1];
      ext = named && !(named in formats) ? named : "bin";
    }
    return {
      name: filename || "File",
      ext,
      bytes,
      hash: createHash("sha256").update(bytes).digest("hex"),
    };
  });
}

export function saveChatImages(
  root: string,
  ray: string,
  uploads: readonly ChatImageUpload[],
): ChatImage[] {
  if (!uploads.length) return [];
  const dir = imageDirectory(root, ray),
    saved: ChatImage[] = [];
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  try {
    for (const { name, hash, bytes, ext } of uploads) {
      const file = randomUUID() + "." + ext;
      const fd = openSync(path.join(dir, file), "wx", 0o600);
      saved.push({ name, hash, file });
      try {
        writeFileSync(fd, bytes);
      } finally {
        closeSync(fd);
      }
    }
    return saved;
  } catch (error) {
    discardChatImages(root, ray, saved);
    throw error;
  }
}

export function discardChatImages(
  root: string,
  ray: string,
  images: readonly ChatImage[],
) {
  for (const image of images)
    rmSync(path.join(imageDirectory(root, ray), image.file), { force: true });
}

/** A saved file as an upload again, so that it can go with a task into another chat. */
export function savedUpload(
  root: string,
  ray: string,
  image: ChatImage,
): ChatImageUpload {
  return {
    name: image.name,
    hash: image.hash,
    ext: path.extname(image.file).slice(1),
    bytes: readFileSync(path.join(imageDirectory(root, ray), image.file)),
  };
}

/** Files in the form a board's page sends them, for a message to another board. */
export const sentImages = (uploads: readonly ChatImageUpload[]) =>
  uploads.map(({ name, ext, bytes }) => ({
    name,
    mimeType:
      ext in formats ? formats[ext as Format].mime : "application/octet-stream",
    data: bytes.toString("base64"),
  }));

export function chatImageAttachments(
  root: string,
  ray: string,
  images: readonly ChatImage[] = [],
): MessageAttachment[] {
  return images
    .filter((image) => path.extname(image.file).slice(1) in formats)
    .map((image) => ({
      type: "image",
      path: path.join(imageDirectory(root, ray), image.file),
      alt: image.name,
      mimeType: formats[path.extname(image.file).slice(1) as Format].mime,
    }));
}

/** Attachments that are not pictures, by name and saved path, added to the message so the agent can open them. */
export function chatFileNote(
  root: string,
  ray: string,
  images: readonly ChatImage[] = [],
) {
  const files = images.filter(
    (image) => !(path.extname(image.file).slice(1) in formats),
  );
  if (!files.length) return "";
  return (
    "\n\nAttached files, saved on this machine (open them with shell commands; unpack an archive into a new empty folder):\n" +
    files
      .map(
        (image) =>
          "- " +
          image.name +
          ": " +
          path.join(imageDirectory(root, ray), image.file),
      )
      .join("\n")
  );
}

/** For an agent without a shell (a project-only teammate's): each attached text file's contents in the message, any other file by name. */
export function chatFileContents(
  root: string,
  ray: string,
  images: readonly ChatImage[] = [],
  limit = 200_000,
) {
  return images
    .filter((image) => !(path.extname(image.file).slice(1) in formats))
    .map((image) => {
      const bytes = readFileSync(
        path.join(imageDirectory(root, ray), image.file),
      );
      let text: string | null = null;
      if (bytes.length <= limit && !bytes.includes(0)) {
        try {
          text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
        } catch {}
      }
      return text === null
        ? `\n\nAttached file ${image.name} (${Math.ceil(bytes.length / 1024)} KB) is not text, so it cannot be read here.`
        : `\n\nAttached file ${image.name}:\n~~~~\n${text}\n~~~~`;
    })
    .join("");
}

/** Owner 20 Dec: a picture a tool returned (view_image) is kept beside the chat's pictures, so turn details shows it. */
export function keepToolImages(
  root: string,
  ray: string,
  attachments: readonly MessageAttachment[] = [],
): { file: string; name: string }[] {
  const kept: { file: string; name: string }[] = [];
  for (const attachment of attachments) {
    const source = (attachment as { path?: string }).path;
    if (attachment.type !== "image" || !source) continue;
    const ext = path
      .extname(source)
      .slice(1)
      .toLowerCase()
      .replace("jpeg", "jpg");
    if (!(ext in formats)) continue;
    try {
      const bytes = readFileSync(source);
      if (bytes.length > MAX_CHAT_IMAGE_BYTES) continue;
      const dir = imageDirectory(root, ray),
        file = randomUUID() + "." + ext;
      mkdirSync(dir, { recursive: true, mode: 0o700 });
      writeFileSync(path.join(dir, file), bytes, { mode: 0o600, flag: "wx" });
      kept.push({ file, name: path.basename(source) });
    } catch (error) {
      console.error(
        "Could not keep a tool's picture:",
        (error as Error).message,
      );
    }
  }
  return kept;
}

export function chatImageView(images: readonly ChatImage[] = []) {
  return images.map(({ file, name }) => ({ file, name }));
}

export function serveChatImage(root: string, ray: string, file: string) {
  const format: { mime: string } | undefined =
    formats[path.extname(file).slice(1) as Format];
  try {
    const dir = imageDirectory(root, ray),
      target = path.join(dir, file);
    if (
      !CHAT_IMAGE_ROUTE.test(`/api/rays/${ray}/chat-images/${file}`) ||
      !lstatSync(dir).isDirectory() ||
      !lstatSync(target).isFile()
    )
      return new Response("File not found", { status: 404 });
    const bytes = readFileSync(target);
    return new Response(bytes, {
      headers: {
        "content-type": format?.mime ?? "application/octet-stream",
        ...(format
          ? {}
          : {
              "content-disposition": "attachment",
              "x-content-type-options": "nosniff",
            }),
        "cross-origin-resource-policy": "same-origin",
      },
    });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    return new Response("Image not found", { status: 404 });
  }
}
