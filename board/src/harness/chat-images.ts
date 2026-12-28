import {
  CHAT_IMAGE_TYPES,
  inMB,
  MAX_CHAT_IMAGE_BYTES,
  MAX_CHAT_IMAGES,
  MAX_INLINE_BYTES,
} from "../chat-image-limits.ts";
export {
  CHAT_IMAGE_TYPES,
  MAX_CHAT_FILE_BYTES,
  MAX_CHAT_IMAGE_BYTES,
  MAX_CHAT_IMAGES,
} from "../chat-image-limits.ts";
import { createHash, randomUUID } from "node:crypto";
import {
  constants,
  copyFileSync,
  existsSync,
  linkSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import type { MessageAttachment } from "jsx-ai";
import { fileResponse } from "../file-response.ts";
import {
  chatFileExtension,
  chatFileName,
  formats,
  stagedFile,
  type Format,
} from "./file-uploads.ts";
import { harnessDir } from "./inbox.ts";

const extensions = Object.keys(formats) as Format[];
export const MAX_CHAT_IMAGE_JSON =
  Math.ceil(MAX_INLINE_BYTES / 3) * 4 + 128 * 1024;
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
  /** The file itself, or where it is on this disk. */
  bytes?: Buffer;
  from?: { file: string; small?: string; staged?: boolean };
};
const imageDirectory = (root: string, ray: string) =>
  path.join(harnessDir(root, ray), "chat-images");

/** `person`: who sends the message; only their own uploads can go with it. */
export function parseChatImages(
  value: unknown,
  person = "",
): ChatImageUpload[] {
  if (value == null) return [];
  if (!Array.isArray(value) || value.length > MAX_CHAT_IMAGES)
    throw new ChatImageError("Attach up to four files.");
  let size = 0;
  return value.map((item) => {
    if (typeof item?.upload === "string") {
      const file = stagedFile(item.upload, person);
      if (!file)
        throw new ChatImageError(
          (chatFileName(item.name) || "A file") +
            " did not arrive completely. Attach it again.",
        );
      return file;
    }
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
    if (size > MAX_INLINE_BYTES)
      throw new ChatImageError("Attachments can total up to 32 MB.");
    if (bytes.toString("base64") !== data)
      throw new ChatImageError("The file could not be read.");
    const filename = chatFileName(name);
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
        throw new ChatImageError(
          "An image inside a message can be up to " +
            inMB(MAX_CHAT_IMAGE_BYTES) +
            ".",
        );
      ext = found;
    } else {
      ext = chatFileExtension(filename);
    }
    return {
      name: filename || "File",
      ext,
      bytes,
      hash: createHash("sha256").update(bytes).digest("hex"),
    };
  });
}

const smallerCopy = (file: string) =>
  file.slice(0, -path.extname(file).length) + ".small.webp";
/** An upload is linked, so it takes no second space and a message sent again still finds it. */
function place(from: string, to: string, staged?: boolean) {
  if (staged)
    try {
      return linkSync(from, to);
    } catch {}
  copyFileSync(from, to, constants.COPYFILE_EXCL | constants.COPYFILE_FICLONE);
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
    for (const { name, hash, bytes, from, ext } of uploads) {
      const file = randomUUID() + "." + ext,
        target = path.join(dir, file);
      saved.push({ name, hash, file });
      if (from) {
        place(from.file, target, from.staged);
        if (from.small) place(from.small, smallerCopy(target), from.staged);
      } else writeFileSync(target, bytes!, { flag: "wx", mode: 0o600 });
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
  for (const image of images) {
    const file = path.join(imageDirectory(root, ray), image.file);
    rmSync(file, { force: true });
    rmSync(smallerCopy(file), { force: true });
  }
}

/** A saved file as an upload again, so that it can go with a task into another chat. */
export function savedUpload(
  root: string,
  ray: string,
  image: ChatImage,
): ChatImageUpload {
  const file = path.join(imageDirectory(root, ray), image.file),
    small = smallerCopy(file);
  return {
    name: image.name,
    hash: image.hash,
    ext: path.extname(image.file).slice(1),
    from: { file, ...(existsSync(small) ? { small } : {}) },
  };
}

export const mimeOf = (ext: string) =>
  ext in formats ? formats[ext as Format].mime : "application/octet-stream";
/** Files inside the message itself, for a message to another board. */
export const sentImages = (uploads: readonly ChatImageUpload[]) =>
  uploads.map(({ name, ext, bytes, from }) => ({
    name,
    mimeType: mimeOf(ext),
    data: (bytes ?? readFileSync(from!.file)).toString("base64"),
  }));

const isPicture = (image: ChatImage) =>
  path.extname(image.file).slice(1) in formats;
/** A picture larger than a model takes. */
const oversized = (root: string, ray: string, image: ChatImage) => {
  if (!isPicture(image)) return false;
  const file = path.join(imageDirectory(root, ray), image.file);
  return (
    existsSync(smallerCopy(file)) ||
    (statSync(file, { throwIfNoEntry: false })?.size ?? 0) >
      MAX_CHAT_IMAGE_BYTES
  );
};

/** The pictures as the model sees them: a large one as its smaller copy. */
export function chatImageAttachments(
  root: string,
  ray: string,
  images: readonly ChatImage[] = [],
): MessageAttachment[] {
  return images.filter(isPicture).flatMap((image) => {
    const file = path.join(imageDirectory(root, ray), image.file),
      large = oversized(root, ray, image);
    if (large && !existsSync(smallerCopy(file))) return [];
    return [
      {
        type: "image" as const,
        path: large ? smallerCopy(file) : file,
        alt: image.name,
        mimeType: large
          ? formats.webp.mime
          : formats[path.extname(image.file).slice(1) as Format].mime,
      },
    ];
  });
}

/** Attachments that are not pictures, and pictures the model sees only smaller, by name and saved path, added to the message so the agent can open them. */
export function chatFileNote(
  root: string,
  ray: string,
  images: readonly ChatImage[] = [],
) {
  const files = images.filter(
    (image) => !isPicture(image) || oversized(root, ray, image),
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
      const file = path.join(imageDirectory(root, ray), image.file),
        size = statSync(file).size,
        bytes = size <= limit ? readFileSync(file) : undefined;
      let text: string | null = null;
      if (bytes && !bytes.includes(0)) {
        try {
          text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
        } catch {}
      }
      return text === null
        ? `\n\nAttached file ${image.name} (${Math.ceil(size / 1024)} KB) is not text, so it cannot be read here.`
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

export function serveChatImage(
  root: string,
  ray: string,
  file: string,
  range?: string | null,
) {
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
    return fileResponse(
      target,
      {
        "content-type": format?.mime ?? "application/octet-stream",
        ...(format
          ? {}
          : {
              "content-disposition": "attachment",
              "x-content-type-options": "nosniff",
            }),
        "cross-origin-resource-policy": "same-origin",
      },
      range,
    );
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    return new Response("Image not found", { status: 404 });
  }
}
