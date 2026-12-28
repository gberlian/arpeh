/** A file on its way into a chat. The page sends it in parts, every part is written to disk as it arrives, and the message
 * then names the upload instead of carrying the file. */
import { createHash, randomUUID } from "node:crypto";
import {
  createReadStream,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statfsSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { open } from "node:fs/promises";
import type { IncomingMessage } from "node:http";
import path from "node:path";
import {
  CHAT_IMAGE_TYPES,
  inMB,
  MAX_CHAT_FILE_BYTES,
  MAX_CHAT_IMAGE_BYTES,
  tooLarge,
} from "../chat-image-limits.ts";
import { installDir } from "../config.ts";

export const UPLOAD_ROUTE =
  /^[/]api[/]board[/]uploads(?:[/]([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})(?:[/]([0-9]{1,12}|cancel))?)?$/;
/** Added only by the board: whose uploads a message may name. */
export const UPLOADER_HEADER = "x-arpeh-uploader";
/** An upload nobody continues or sends is removed after this long, one that went with a message sooner, ms. */
const ABANDONED = 24 * 3600_000,
  SENT = 3600_000;
/** Disk that stays free for the board's own work. */
const SPARE = 1024 * 1024 * 1024;
const PER_PERSON = 12;
/** The longer side of a picture's smaller copy. */
const SMALLER = 2000;
/** Claude refuses a picture with a longer side than this. */
const WIDEST = 8000;
/** Shrinking takes four bytes of memory for each of these; a picture with more goes to the agent as a file. */
const PIXELS = 80_000_000;

const png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
export const formats = {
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
export type Format = keyof typeof formats;

/** The last part of a path from any system, without control characters. */
export const chatFileName = (name: unknown) =>
  typeof name === "string"
    ? [...path.win32.basename(name)]
        .filter((c) => c >= " " && c !== String.fromCharCode(127))
        .join("")
        .slice(0, 160)
    : "";
/** A file named like a picture but not sent as one is not treated as a picture. */
export function chatFileExtension(name: string) {
  const named = /[.]([a-z0-9]{1,8})$/.exec(name.toLowerCase())?.[1];
  return named && !(named in formats) ? named : "bin";
}

class UploadError extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
  }
}
type Upload = {
  person: string;
  name: string;
  mime: string;
  size: number;
  /** Set when the whole file is here and was checked. */
  hash?: string;
  ext?: string;
  small?: boolean;
  /** It went with a message, which keeps its own link to the file. */
  sent?: boolean;
};
const folder = () => path.join(installDir(), "uploads"),
  contentOf = (id: string) => path.join(folder(), id, "content"),
  smallOf = (id: string) => path.join(folder(), id, "small.webp"),
  remove = (id: string) =>
    rmSync(path.join(folder(), id), { recursive: true, force: true });
function read(id: string): Upload | undefined {
  try {
    return JSON.parse(
      readFileSync(path.join(folder(), id, "upload.json"), "utf8"),
    );
  } catch {
    return undefined;
  }
}
const keep = (id: string, upload: Upload) =>
  writeFileSync(
    path.join(folder(), id, "upload.json"),
    JSON.stringify(upload),
    { mode: 0o600 },
  );
const received = (id: string) =>
  statSync(contentOf(id), { throwIfNoEntry: false })?.size ?? 0;

/** The part being written of each upload. */
const writing = new Map<
  string,
  { req: IncomingMessage; over: Promise<void> }
>();

/** Removes what was abandoned or already went with a message. */
export function sweepUploads() {
  const now = Date.now();
  if (!existsSync(folder())) return;
  for (const id of readdirSync(folder())) {
    if (writing.has(id)) continue;
    const upload = read(id),
      touched = Math.max(
        ...[contentOf(id), path.join(folder(), id, "upload.json")].map(
          (file) => statSync(file, { throwIfNoEntry: false })?.mtimeMs ?? 0,
        ),
      );
    if (!upload || now - touched > (upload.sent ? SENT : ABANDONED)) remove(id);
  }
}

function begin(person: string, asked: Record<string, unknown>) {
  const name = chatFileName(asked.name) || "File",
    size = Number(asked.size);
  if (!Number.isSafeInteger(size) || size <= 0)
    throw new UploadError("An empty file cannot be attached.");
  if (size > MAX_CHAT_FILE_BYTES) throw new UploadError(tooLarge(name), 413);
  mkdirSync(folder(), { recursive: true, mode: 0o700 });
  sweepUploads();
  const waiting = readdirSync(folder()).flatMap((id) => {
    const upload = read(id);
    return upload && !upload.sent ? [{ ...upload, id }] : [];
  });
  // A person's oldest one gives way: a page that was closed cannot send or remove its files any more.
  const own = waiting
    .filter((upload) => upload.person === person && !writing.has(upload.id))
    .sort(
      (a, b) =>
        (statSync(contentOf(a.id), { throwIfNoEntry: false })?.mtimeMs ?? 0) -
        (statSync(contentOf(b.id), { throwIfNoEntry: false })?.mtimeMs ?? 0),
    );
  if (own.length >= PER_PERSON) remove(own[0]!.id);
  const { bavail, bsize } = statfsSync(folder()),
    promised = waiting.reduce(
      (sum, upload) => sum + upload.size - received(upload.id),
      0,
    );
  if (size > bavail * bsize - promised - SPARE)
    throw new UploadError(noRoom(name, size), 507);
  const id = randomUUID();
  mkdirSync(path.join(folder(), id), { mode: 0o700 });
  writeFileSync(contentOf(id), "", { mode: 0o600 });
  keep(id, { person, name, size, mime: String(asked.mimeType ?? "") });
  return id;
}
const noRoom = (name: string, size: number) =>
  "The computer that runs this board has too little free disk space for " +
  name +
  " (" +
  inMB(size) +
  "). It was not uploaded.";

/** A copy that a model accepts, of a picture that is too large for it. */
async function smaller(id: string, heavy: boolean) {
  try {
    // An older Bun has no pictures; the agent then gets the picture as a file.
    const Picture = (Bun as any).Image;
    if (!Picture) return false;
    const picture = () => new Picture(contentOf(id), { maxPixels: PIXELS });
    if (!heavy) {
      const { width, height } = await picture().metadata();
      if (Math.max(width, height) <= WIDEST) return false;
    }
    await Bun.write(
      smallOf(id),
      await picture()
        .resize(SMALLER, SMALLER, { fit: "inside", withoutEnlargement: true })
        .webp({ quality: 85 })
        .bytes(),
    );
    return statSync(smallOf(id)).size <= MAX_CHAT_IMAGE_BYTES;
  } catch (error) {
    console.error("No smaller copy of a picture: " + (error as Error).message);
    return false;
  }
}

/** One picture at a time, so that several large ones do not fill the memory together. */
let shrinking: Promise<unknown> = Promise.resolve();
async function finish(id: string, upload: Upload) {
  const hash = createHash("sha256");
  let head: Buffer | undefined;
  for await (const piece of createReadStream(contentOf(id))) {
    head ??= Buffer.from(piece.subarray(0, 16));
    hash.update(piece);
  }
  let ext: string = chatFileExtension(upload.name),
    small = false;
  if (CHAT_IMAGE_TYPES.includes(upload.mime)) {
    // A picture is shown to the model, so its bytes must be what its type says.
    const found = (Object.keys(formats) as Format[]).find(
      (key) => formats[key].mime === upload.mime && formats[key].valid(head!),
    );
    if (!found) {
      remove(id);
      throw new UploadError("Attach a valid PNG, JPEG, GIF or WebP image.");
    }
    ext = found;
    const made = shrinking.then(() =>
      smaller(id, upload.size > MAX_CHAT_IMAGE_BYTES),
    );
    shrinking = made;
    small = await made;
  }
  keep(id, { ...upload, hash: hash.digest("hex"), ext, small });
}

/** Writes one part from where the file ends. A part that starts elsewhere is not written: the answer says where to go on. */
async function append(
  id: string,
  upload: Upload,
  from: number,
  req: IncomingMessage,
) {
  // A page that lost its connection sends again while the board may still wait for the old one.
  for (let old; (old = writing.get(id));) {
    old.req.destroy();
    await old.over;
  }
  let over = () => {};
  writing.set(id, { req, over: new Promise((done) => (over = done)) });
  try {
    let size = received(id);
    if (from === size && size < upload.size) {
      const out = await open(contentOf(id), "a");
      try {
        for await (const piece of req) {
          size += piece.length;
          if (size > upload.size)
            throw new UploadError("The file changed while it was uploaded.");
          await out.appendFile(piece);
        }
      } finally {
        await out.close();
      }
    }
    if (received(id) === upload.size && !upload.hash) await finish(id, upload);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOSPC") throw error;
    remove(id);
    throw new UploadError(noRoom(upload.name, upload.size), 507);
  } finally {
    writing.delete(id);
    over();
  }
}

/** The whole file a message names, or nothing when it is not this person's or not all here. */
export function stagedFile(id: string, person: string) {
  const upload = UPLOAD_ROUTE.test("/api/board/uploads/" + id)
    ? read(id)
    : undefined;
  if (!upload?.hash || upload.person !== person || !existsSync(contentOf(id)))
    return;
  if (!upload.sent) keep(id, { ...upload, sent: true });
  return {
    name: upload.name,
    hash: upload.hash,
    ext: upload.ext!,
    from: {
      file: contentOf(id),
      ...(upload.small ? { small: smallOf(id) } : {}),
      staged: true,
    },
  };
}

/** POST: announces a file. POST /<id>/<from>: its next part. POST /<id>/cancel. GET /<id>: how much is here.
 * It reads the request itself, so that no part is collected in memory. */
export async function handleUploads(
  req: IncomingMessage,
  route: string,
  person: string,
  trusted: boolean,
): Promise<Response> {
  const json = (body: object, status = 200) =>
    Response.json(body, { status, headers: { "cache-control": "no-store" } });
  const [, id, action] = UPLOAD_ROUTE.exec(route) ?? [];
  if (req.method !== "GET" && req.method !== "POST")
    return json({ error: "Method not allowed." }, 405);
  if (req.method === "POST" && !trusted)
    return json({ error: "Forbidden" }, 403);
  try {
    if (!id) {
      if (req.method !== "POST") return json({ error: "Not found." }, 404);
      let text = "";
      for await (const piece of req) {
        text += piece;
        if (text.length > 8192) throw new UploadError("Invalid request.");
      }
      let asked: unknown;
      try {
        asked = JSON.parse(text);
      } catch {}
      if (!asked || typeof asked !== "object")
        throw new UploadError("Invalid request.");
      return json({
        id: begin(person, asked as Record<string, unknown>),
        received: 0,
      });
    }
    const upload = read(id);
    if (!upload || upload.person !== person)
      return json(
        { error: "This upload is gone. Attach the file again." },
        404,
      );
    if (req.method === "POST" && action === "cancel") {
      const part = writing.get(id);
      part?.req.destroy();
      await part?.over;
      remove(id);
      return json({ cancelled: true });
    }
    if (req.method === "POST") {
      if (!action) return json({ error: "Not found." }, 404);
      await append(id, upload, Number(action), req);
    }
    return json({ received: received(id), ready: !!read(id)?.hash });
  } catch (error) {
    if (error instanceof UploadError)
      return json({ error: error.message }, error.status);
    // The connection ended in the middle of a part: what arrived is kept and the page goes on from there.
    if (req.destroyed) return json({ error: "The connection was lost." }, 503);
    throw error;
  }
}
