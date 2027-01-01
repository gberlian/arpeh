#!/usr/bin/env bun
/** Plain-file decision inbox. A ray owns its files; only answers are written by the board. */
import { archivedChat } from "./board-tasks.ts";
import { memberAuthor, memberName } from "./people.ts";
import { randomBytes } from "node:crypto";
import {
  closeSync,
  existsSync,
  linkSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  readSync,
  readdirSync,
  realpathSync,
  renameSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseRpm, linkStepDecision } from "./rpm.ts";
import { boardProjects } from "./delivery-projects.ts";
import { overAnswerLimit } from "./decision-limits.ts";
import { projectNames, validName } from "./projects.ts";

export const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
export const MAX_JSON_BYTES = 128 * 1024;
/** One answer as sent: a character can take several bytes. */
export const MAX_ANSWER_BYTES = 1024 * 1024;
/** An answer file also keeps the answers it replaced. */
const MAX_ANSWER_FILE = 16 * 1024 * 1024;
export const INITIAL_ID = "project-onboarding-v1";
export const RESEARCH_ID = "domain-discovery-v1";
export const isOnboardingId = (id: string) =>
  id === INITIAL_ID || id === RESEARCH_ID;
const ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/;
const RAY = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/;
const KEY = /^[A-Za-z0-9][A-Za-z0-9_-]{0,39}$/;
const ISO = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/;
const MIME: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".avif": "image/avif",
};
export type DecisionOption = {
  key: string;
  label: string;
  images?: string[];
  detail?: string;
};
export type DecisionQuestion = {
  key: string;
  question: string;
  options?: DecisionOption[];
  text?: boolean;
  required?: boolean;
};
export type QuestionAnswer = { key?: string; note?: string };
export type Decision = {
  id: string;
  title: string;
  question: string;
  options: DecisionOption[];
  allowNote: boolean;
  questions?: DecisionQuestion[];
  deadline?: string;
  createdAt: string;
  project?: string;
  /** The project chat that asked it: the owner's answer starts a turn there (owner 7 Dec). */ chat?: string;
};
/** earlier: the answers this one replaced, oldest first. */
export type DecisionAnswer = (
  | { key: string; note: string; at: string; answers?: never }
  | {
      answers: Record<string, QuestionAnswer>;
      at: string;
      key?: never;
      note?: never;
    }
) & { earlier?: DecisionAnswer[] } & Answerer;
/** Who answered: a named person, or the owner. Answers saved before 25 Dec carry neither. */
export type Answerer = { by?: string; author?: string; owner?: true };
export type InboxItem = {
  ray: string;
  id: string;
  state: "pending" | "answered" | "error";
  decision?: Decision;
  answer?: DecisionAnswer;
  applicationPending?: boolean;
  error?: string;
  card?: { result: string; index: number; text: string };
  folder: "pending" | "answered";
};

export class DecisionError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
    this.name = "DecisionError";
  }
}
function issue(msg: string): never {
  throw new DecisionError(400, msg);
}
const object = (x: unknown): x is Record<string, unknown> =>
  !!x && typeof x === "object" && !Array.isArray(x);
const string = (x: unknown, field: string, limit: number): string => {
  if (
    typeof x !== "string" ||
    !x.trim() ||
    x.length > limit ||
    x.includes("\0")
  )
    issue(`${field} must be nonempty text (max ${limit} characters)`);
  return x;
};
const timestamp = (x: unknown, field: string): string => {
  if (
    typeof x !== "string" ||
    !ISO.test(x) ||
    !Number.isFinite(Date.parse(x)) ||
    new Date(x).toISOString().slice(0, 19) !== x.slice(0, 19)
  )
    issue(`${field} must be a UTC ISO 8601 timestamp`);
  return x;
};
const relPath = (x: unknown): string => {
  if (
    typeof x !== "string" ||
    !x ||
    x.length > 500 ||
    x.includes("\0") ||
    x.includes(":") ||
    path.isAbsolute(x) ||
    path.win32.isAbsolute(x) ||
    x.startsWith("/") ||
    x.startsWith("\\") ||
    x.split(/[\\/]/).some((p) => !p || p === "." || p === "..")
  )
    issue(
      `image path must be relative and remain inside the ray: ${String(x).slice(0, 80)}`,
    );
  return x.replace(/\\/g, "/");
};
function validateOptions(raw: unknown): DecisionOption[] {
  if (!Array.isArray(raw) || raw.length < 1 || raw.length > 50)
    issue("options must contain 1–50 choices");
  const used = new Set<string>();
  return raw.map((entry, i) => {
    if (!object(entry)) issue(`options[${i}] must be an object`);
    if (typeof entry.key !== "string" || !KEY.test(entry.key))
      issue(`options[${i}].key must be 1–40 letters, digits, - or _`);
    const key = entry.key as string;
    if (used.has(key)) issue(`duplicate option key: ${key}`);
    used.add(key);
    const label = string(entry.label, `options[${i}].label`, 140);
    if (
      entry.images !== undefined &&
      (!Array.isArray(entry.images) || entry.images.length > 12)
    )
      issue(`options[${i}].images must be an array of at most 12 paths`);
    const images =
      entry.images === undefined
        ? undefined
        : (entry.images as unknown[]).map((p) => relPath(p));
    const detail =
      entry.detail === undefined
        ? undefined
        : string(entry.detail, `options[${i}].detail`, 6000);
    return {
      key,
      label,
      ...(images === undefined ? {} : { images }),
      ...(detail === undefined ? {} : { detail }),
    };
  });
}
/** Validate a JSON object, including option keys and safe relative image path syntax. */
export function validateDecision(raw: unknown, filenameId?: string): Decision {
  if (!object(raw)) issue("decision must be a JSON object");
  if (typeof raw.id !== "string" || !ID.test(raw.id))
    issue(
      "id must be 1–80 letters, digits, - or _ (starting with a letter/digit)",
    );
  if (filenameId !== undefined && raw.id !== filenameId)
    issue(`id must match filename ${filenameId}.json`);
  const title = string(raw.title, "title", 200);
  let questions: DecisionQuestion[] | undefined;
  if (raw.questions !== undefined) {
    if (
      !Array.isArray(raw.questions) ||
      raw.questions.length < 1 ||
      raw.questions.length > 30
    )
      issue("questions must contain 1–30 questions");
    const used = new Set<string>();
    questions = raw.questions.map((q, i) => {
      if (!object(q) || typeof q.key !== "string" || !KEY.test(q.key))
        issue(`invalid questions[${i}].key`);
      if (used.has(q.key)) issue(`duplicate question key: ${q.key}`);
      used.add(q.key);
      const question = string(q.question, `questions[${i}].question`, 2000);
      const options =
        q.options === undefined ? undefined : validateOptions(q.options);
      if (
        (q.text !== undefined && typeof q.text !== "boolean") ||
        (q.required !== undefined && typeof q.required !== "boolean")
      )
        issue("text and required must be booleans");
      if (!options && q.text !== true) issue("question needs options or text");
      return {
        key: q.key,
        question,
        ...(options ? { options } : {}),
        ...(q.text === undefined ? {} : { text: q.text as boolean }),
        ...(q.required === undefined
          ? {}
          : { required: q.required as boolean }),
      };
    });
  }
  const question =
    questions && (raw.question === undefined || raw.question === "")
      ? ""
      : string(raw.question, "question", 2000);
  const options =
    questions &&
    (raw.options === undefined ||
      (Array.isArray(raw.options) && !raw.options.length))
      ? []
      : validateOptions(raw.options);
  if (questions && options.length)
    issue("questionnaires cannot have top-level options");
  if (
    (!questions || raw.allowNote !== undefined) &&
    typeof raw.allowNote !== "boolean"
  )
    issue("allowNote must be true or false");
  const createdAt = timestamp(raw.createdAt, "createdAt");
  const deadline =
    raw.deadline === undefined
      ? undefined
      : timestamp(raw.deadline, "deadline");
  const project = raw.project;
  if (
    project !== undefined &&
    (typeof project !== "string" || !/^[0-9a-f-]{1,36}$/.test(project))
  )
    issue("invalid project ID");
  const chat = raw.chat;
  if (
    chat !== undefined &&
    (typeof chat !== "string" || !/^[0-9a-f-]{36}$/.test(chat))
  )
    issue("invalid chat ID");
  return {
    id: raw.id as string,
    title,
    question,
    options,
    allowNote: raw.allowNote === true,
    ...(questions ? { questions } : {}),
    createdAt,
    ...(deadline === undefined ? {} : { deadline }),
    ...(typeof project === "string" ? { project } : {}),
    ...(typeof chat === "string" ? { chat } : {}),
  };
}
export function validateAnswer(
  raw: unknown,
  decision: Decision,
  saved = false,
): DecisionAnswer {
  // The limit is for new answers; one saved before it still opens.
  const fits = (length: number) => {
    const over = overAnswerLimit(length);
    if (over && !saved) issue(over);
  };
  if (decision.questions) {
    if (
      !object(raw) ||
      !object(raw.answers) ||
      raw.key !== undefined ||
      raw.note !== undefined
    )
      issue("answer must contain an answers object");
    const answers: Record<string, QuestionAnswer> = Object.create(null);
    for (const [key, value] of Object.entries(raw.answers)) {
      const q = decision.questions.find((q) => q.key === key);
      if (!q || !object(value)) issue(`invalid answer for question: ${key}`);
      if (
        value.key !== undefined &&
        (typeof value.key !== "string" ||
          !q.options?.some((o) => o.key === value.key))
      )
        issue(`invalid option for question: ${key}`);
      if (
        value.note !== undefined &&
        (typeof value.note !== "string" ||
          value.note.includes("\0") ||
          (value.key !== undefined && !q.text))
      )
        issue(`invalid text for question: ${key}`);
      const note =
        typeof value.note === "string" && value.note.trim()
          ? value.note
          : undefined;
      if (value.key !== undefined || note !== undefined)
        answers[key] = {
          ...(value.key === undefined ? {} : { key: value.key as string }),
          ...(note === undefined ? {} : { note }),
        };
    }
    for (const q of decision.questions)
      if (q.required && !Object.hasOwn(answers, q.key))
        issue(`answer required for question: ${q.key}`);
    fits(
      Object.values(answers).reduce((sum, a) => sum + (a.note?.length ?? 0), 0),
    );
    return {
      answers: Object.fromEntries(Object.entries(answers)),
      at: timestamp(raw.at, "answer.at"),
    };
  }
  if (
    !object(raw) ||
    raw.answers !== undefined ||
    typeof raw.key !== "string" ||
    typeof raw.note !== "string"
  )
    issue("answer must contain string key and note");
  const key = raw.key,
    note = raw.note;
  fits(note.length);
  if (note.includes("\0")) issue("answer note contains an invalid character");
  if (key && !decision.allowNote && note.trim())
    issue("notes are disabled for this decision");
  // Owner 27 Nov: "some decisions I have nothing to say to": "dismissed" is always allowed and means drop the question.
  if (key === "dismissed")
    return {
      key,
      note: note.trim() && decision.allowNote ? note : "",
      at: timestamp(raw.at, "answer.at"),
    };
  if (key && !decision.options.some((o) => o.key === key))
    issue(`answer key is not an option: ${key}`);
  if (!key && !note.trim()) issue("choose an option or write your own answer");
  return { key, note, at: timestamp(raw.at, "answer.at") };
}
/** A saved answer. 1 Dec: a session wrote a questionnaire answer by hand as {key, note}, and the decision showed
 * as broken ("answer must contain an answers object"); such an answer is read as a note on the first question
 * that takes text (the first question otherwise). New answers are still checked strictly. */
export function storedAnswer(raw: unknown, decision: Decision): DecisionAnswer {
  const earlier =
    object(raw) && Array.isArray(raw.earlier)
      ? raw.earlier.flatMap((old) => {
          try {
            return [oneStored(old, decision)];
          } catch {
            return [];
          }
        })
      : [];
  return {
    ...oneStored(raw, decision),
    ...(earlier.length ? { earlier } : {}),
  };
}
const answererOf = (raw: unknown): Answerer =>
  object(raw) && typeof raw.by === "string"
    ? {
        by: raw.by,
        ...(typeof raw.author === "string" ? { author: raw.author } : {}),
      }
    : object(raw) && raw.owner === true
      ? { owner: true }
      : {};
function oneStored(raw: unknown, decision: Decision): DecisionAnswer {
  try {
    return { ...validateAnswer(raw, decision, true), ...answererOf(raw) };
  } catch (e) {
    if (
      !decision.questions?.length ||
      !object(raw) ||
      raw.answers !== undefined ||
      (typeof raw.key !== "string" && typeof raw.note !== "string")
    )
      throw e;
    const q = decision.questions.find((x) => x.text) ?? decision.questions[0]!;
    const key =
      typeof raw.key === "string" && q.options?.some((o) => o.key === raw.key)
        ? raw.key
        : undefined;
    const note = [
      typeof raw.key === "string" && !key && raw.key !== "other" ? raw.key : "",
      typeof raw.note === "string" ? raw.note : "",
    ]
      .filter(Boolean)
      .join(": ");
    return {
      answers: {
        [q.key]: { ...(key ? { key } : {}), ...(note ? { note } : {}) },
      },
      at: timestamp(raw.at, "answer.at"),
    };
  }
}
const inside = (base: string, target: string): boolean => {
  const rel = path.relative(base, target);
  return (
    rel !== "" &&
    rel !== ".." &&
    !rel.startsWith(".." + path.sep) &&
    !path.isAbsolute(rel)
  );
};
const real = (file: string) => realpathSync.native(file);
const samePath = (a: string, b: string) =>
  process.platform === "win32"
    ? path.normalize(a).toLowerCase() === path.normalize(b).toLowerCase()
    : path.normalize(a) === path.normalize(b);
const regularFile = (file: string): void => {
  const stat = lstatSync(file);
  if (!stat.isFile() || stat.isSymbolicLink())
    issue("symlinks/junctions or non-files are not allowed");
};
/** A project must have a valid portable slug and remain physically inside the configured root. */
export function rayFolder(
  root: string,
  ray: string,
  allowUnlisted = false,
): string {
  if (
    !validName(ray) ||
    !RAY.test(ray) ||
    (!allowUnlisted && !projectNames(root).includes(ray))
  )
    throw new DecisionError(404, "project not found");
  let base: string, folder: string;
  try {
    base = real(root);
    folder = real(path.join(root, ray));
  } catch {
    throw new DecisionError(404, "ray folder not found");
  }
  if (
    !samePath(folder, path.join(base, ray)) ||
    !inside(base, folder) ||
    !statSync(folder).isDirectory()
  )
    issue("ray folder escapes rays root");
  return folder;
}
function decisionDir(
  folder: string,
  area: "pending" | "answered",
  create = false,
): string {
  const target = path.join(folder, "decisions", area);
  if (create) {
    const parent = path.join(folder, "decisions");
    if (!existsSync(parent)) {
      try {
        mkdirSync(parent);
      } catch (e) {
        if (!object(e) || e.code !== "EEXIST") throw e;
      }
    }
    if (!samePath(real(parent), parent) || !statSync(parent).isDirectory())
      issue("decisions directory is redirected");
    if (!existsSync(target)) {
      try {
        mkdirSync(target);
      } catch (e) {
        if (!object(e) || e.code !== "EEXIST") throw e;
      }
    }
  }
  const targetReal = real(target);
  if (
    !samePath(targetReal, target) ||
    !inside(folder, targetReal) ||
    !statSync(targetReal).isDirectory() ||
    path.relative(folder, targetReal).split(path.sep)[0] !== "decisions"
  )
    issue("decisions directory escapes the ray");
  return targetReal;
}
/** Receipts live beside decisions, not in the inbox. They indicate completed materialization, not completed work. */
export function applicationReceipt(folder: string, id: string): string {
  if (!isOnboardingId(id)) issue("invalid onboarding id");
  const dir = path.join(folder, "decisions");
  if (!samePath(real(dir), dir) || !statSync(dir).isDirectory())
    issue("decisions directory is redirected");
  return path.join(dir, `${id}.applied`);
}
export function applicationComplete(folder: string, id: string): boolean {
  const file = applicationReceipt(folder, id);
  try {
    regularFile(file);
  } catch (e) {
    if (object(e) && e.code === "ENOENT") return false;
    throw e;
  }
  if (readFileSync(file, "utf8") !== `${id}\n`)
    issue("invalid onboarding receipt");
  return true;
}
function legacyRecord(file: string, folder: string, value: unknown): unknown {
  return path.dirname(file) === path.join(folder, "decisions") && object(value)
    ? {
        allowNote: false,
        createdAt: statSync(file).mtime.toISOString(),
        ...value,
      }
    : value;
}
function readJson(file: string, limit = MAX_JSON_BYTES): unknown {
  regularFile(file);
  if (statSync(file).size > limit) issue("JSON file is too large");
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch (e) {
    issue(`invalid JSON: ${e instanceof Error ? e.message : String(e)}`);
  }
}
function imageType(ext: string, buf: Buffer): boolean {
  if (ext === ".png")
    return buf
      .subarray(0, 8)
      .equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  if (ext === ".jpg" || ext === ".jpeg")
    return buf[0] === 255 && buf[1] === 216 && buf[2] === 255;
  if (ext === ".gif")
    return (
      buf.toString("ascii", 0, 6) === "GIF87a" ||
      buf.toString("ascii", 0, 6) === "GIF89a"
    );
  if (ext === ".webp")
    return (
      buf.toString("ascii", 0, 4) === "RIFF" &&
      buf.toString("ascii", 8, 12) === "WEBP"
    );
  if (ext === ".avif")
    return (
      buf.toString("ascii", 4, 8) === "ftyp" &&
      ["avif", "avis"].includes(buf.toString("ascii", 8, 12))
    );
  return false;
}
/** Check extension, magic bytes, byte cap and real path. SVG/HTML and junction escapes are refused. */
export function safeImage(
  folder: string,
  input: string,
): { file: string; mime: string; size: number } {
  const relative = relPath(input);
  const ext = path.extname(relative).toLowerCase(),
    mime = MIME[ext];
  if (!mime) issue("unsupported image type (use PNG, JPEG, GIF, WebP or AVIF)");
  const full = path.resolve(folder, ...relative.split("/"));
  if (!inside(folder, full)) issue("image path escapes ray");
  let target: string;
  try {
    target = real(full);
  } catch {
    throw new DecisionError(404, `image not found: ${relative}`);
  }
  // Compare real to real: Windows temp paths can be 8.3 short names (GALAXY~1) that realpath expands.
  let root: string;
  try {
    root = real(folder);
  } catch {
    throw new DecisionError(404, "ray folder not found");
  }
  if (!inside(root, target)) issue("image junction/symlink escapes ray");
  const st = statSync(target);
  if (!st.isFile()) issue("image is not a file");
  if (st.size > MAX_IMAGE_BYTES)
    throw new DecisionError(413, "image exceeds 8 MiB");
  if (st.size < 12) issue("image is too short");
  const fd = openSync(target, "r");
  const magic = Buffer.alloc(16);
  try {
    readSync(fd, magic, 0, magic.length, 0);
  } finally {
    closeSync(fd);
  }
  if (!imageType(ext, magic))
    issue("image content does not match its file extension");
  return { file: target, mime, size: st.size };
}
function answerFile(dir: string, id: string): string {
  return path.join(dir, `${id}.answer.json`);
}
function parseItem(
  folder: string,
  area: "pending" | "answered",
  id: string,
  raw: unknown,
): Decision {
  const decision = validateDecision(raw, id);
  for (const opt of [
    ...decision.options,
    ...(decision.questions ?? []).flatMap((q) => q.options ?? []),
  ])
    for (const rel of opt.images ?? []) {
      try {
        safeImage(folder, rel);
      } catch (e) {
        issue(
          `option ${opt.key} image ${rel}: ${e instanceof Error ? e.message : String(e)}`,
        );
      }
    }
  return decision;
}

type Cached = {
  mtimeMs: number;
  ctimeMs: number;
  size: number;
  value?: Decision;
  error?: string;
};
const LIST_MS = process.env.NODE_ENV === "test" ? 0 : 2_000;
export class DecisionService {
  private files = new Map<string, Cached>();
  // 6 Dec: the all-projects list is asked for by every page build and poll (about 50 ms of file reads); one result
  // is kept 2 s (off in tests) and dropped when this service records an answer.
  private full?: { at: number; items: InboxItem[] };
  private tokens = new Map<string, number>();
  readonly root: string;
  private readonly clock: () => number;
  constructor(root: string, clock: () => number = Date.now) {
    this.root = root;
    this.clock = clock;
  }
  issueToken(): string {
    const now = this.clock();
    for (const [token, expires] of this.tokens)
      if (expires < now) this.tokens.delete(token);
    while (this.tokens.size >= 512)
      this.tokens.delete(this.tokens.keys().next().value!);
    const token = randomBytes(32).toString("base64url");
    this.tokens.set(token, now + 2 * 3600_000);
    return token;
  }
  hasToken(token: string): boolean {
    return (
      typeof token === "string" && (this.tokens.get(token) ?? 0) >= this.clock()
    );
  }
  private getDecision(
    file: string,
    folder: string,
    area: "pending" | "answered",
    id: string,
  ): Cached {
    const st = statSync(file);
    const cached = this.files.get(file);
    if (
      cached &&
      cached.mtimeMs === st.mtimeMs &&
      cached.ctimeMs === st.ctimeMs &&
      cached.size === st.size
    )
      return cached;
    const entry: Cached = {
      mtimeMs: st.mtimeMs,
      ctimeMs: st.ctimeMs,
      size: st.size,
    };
    try {
      entry.value = parseItem(
        folder,
        area,
        id,
        legacyRecord(file, folder, readJson(file)),
      );
    } catch (e) {
      entry.error = e instanceof Error ? e.message : String(e);
    }
    this.files.set(file, entry);
    return entry;
  }
  list(only?: readonly string[], ids?: readonly string[]): InboxItem[] {
    const all = !only && !ids,
      now = Date.now();
    if (all && LIST_MS > 0 && this.full && now - this.full.at < LIST_MS)
      return [...this.full.items];
    const items: InboxItem[] = [],
      present = new Set<string>();
    // Names from projectNames are listed already: checking each against a fresh listing made this O(n²), 0.5 s.
    for (const ray of only ?? projectNames(this.root)) {
      let folder: string;
      try {
        folder = rayFolder(this.root, ray, true);
      } catch (e) {
        items.push({
          ray,
          id: "folder",
          folder: "pending",
          state: "error",
          error: (e as Error).message,
        });
        continue;
      }
      const cards = new Map<string, NonNullable<InboxItem["card"]>>();
      try {
        const goals = path.join(folder, "GOALS.md");
        regularFile(goals);
        for (const r of parseRpm(readFileSync(goals, "utf8"), ray).results)
          for (const c of r.steps)
            if (c.decision && !cards.has(c.decision))
              cards.set(c.decision, {
                result: r.id,
                index: c.index,
                text: c.text,
              });
      } catch {}
      for (const area of ["pending", "answered", "legacy"] as const) {
        let dir: string;
        try {
          dir =
            area === "legacy"
              ? path.join(folder, "decisions")
              : decisionDir(folder, area);
          if (
            area === "legacy" &&
            (!existsSync(dir) || !samePath(real(dir), dir))
          )
            continue;
        } catch (e) {
          // A missing decisions folder is normal on rays that have not used this feature.
          if (!existsSync(path.join(folder, "decisions", area))) continue;
          items.push({
            ray,
            id: "folder",
            folder: area === "legacy" ? "pending" : area,
            state: "error",
            error: (e as Error).message,
          });
          continue;
        }
        let names: string[];
        try {
          names = readdirSync(dir);
        } catch (e) {
          items.push({
            ray,
            id: "folder",
            folder: area === "legacy" ? "pending" : area,
            state: "error",
            error: `cannot list decisions: ${e instanceof Error ? e.message : String(e)}`,
          });
          continue;
        }
        for (const name of names.filter(
          (n) =>
            n.endsWith(".answer.json") &&
            !names.includes(n.slice(0, -12) + ".json"),
        ))
          items.push({
            ray,
            id: name.slice(0, -12),
            folder: area === "legacy" ? "pending" : area,
            state: "error",
            error: "orphan answer.json (matching decision .json is missing)",
          });
        for (const name of names.filter(
          (n) => n.endsWith(".json") && !n.endsWith(".answer.json"),
        )) {
          const id = name.slice(0, -5),
            file = path.join(dir, name);
          if (ids && !ids.includes(id)) continue;
          present.add(file);
          const item: InboxItem = {
            ray,
            id,
            folder: area === "legacy" ? "pending" : area,
            state: "error",
            ...(cards.has(id) ? { card: cards.get(id) } : {}),
          };
          try {
            if (!ID.test(id)) issue("invalid decision filename");
            const parsed = this.getDecision(
              file,
              folder,
              area === "legacy" ? "pending" : area,
              id,
            );
            if (parsed.error || !parsed.value)
              issue(parsed.error ?? "invalid decision");
            if (archivedChat(folder, parsed.value.chat)) continue;
            item.decision = parsed.value;
            const ans = answerFile(dir, id);
            if (existsSync(ans))
              item.answer = storedAnswer(
                readJson(ans, MAX_ANSWER_FILE),
                parsed.value,
              );
            item.state =
              item.answer || area === "answered" ? "answered" : "pending";
            if (item.answer?.answers && isOnboardingId(id))
              item.applicationPending = !applicationComplete(folder, id);
            if (area === "answered" && !item.answer)
              issue("archived decision is missing its answer.json");
          } catch (e) {
            item.error = e instanceof Error ? e.message : String(e);
          }
          items.push(item);
        }
      }
    }
    // Prune only after a full listing: a one-project list dropped every other
    // project's parsed decisions, so the next full list parsed them all again.
    if (all)
      for (const f of this.files.keys())
        if (!present.has(f)) this.files.delete(f);
    const sorted = items.sort((a, b) => {
      const rank = (x: InboxItem) =>
        x.state === "pending" ? 0 : x.state === "error" ? 1 : 2;
      if (rank(a) !== rank(b)) return rank(a) - rank(b);
      const aTime = Date.parse(a.decision?.createdAt ?? "") || 0;
      const bTime = Date.parse(b.decision?.createdAt ?? "") || 0;
      return a.state === "answered" ? bTime - aTime : aTime - bTime;
    });
    if (all && LIST_MS > 0) this.full = { at: now, items: [...sorted] };
    return sorted;
  }
  summary(list: InboxItem[] = this.list()) {
    const pending = list.filter(
      (x) => x.state === "pending" || x.applicationPending,
    );
    const oldest = pending.length
      ? pending.reduce(
          (earliest, x) =>
            Math.min(earliest, Date.parse(x.decision!.createdAt)),
          Number.POSITIVE_INFINITY,
        )
      : null;
    return {
      pending: pending.length,
      errors: list.filter((x) => x.state === "error").length,
      oldestAgeMs: oldest === null ? null : Math.max(0, this.clock() - oldest),
    };
  }
  answer(
    ray: string,
    id: string,
    key: string | Record<string, QuestionAnswer>,
    note: string,
    change = false,
    allowUnlisted = false,
    from: Answerer = {},
  ): DecisionAnswer {
    return this.record(ray, id, key, note, change, allowUnlisted, from).answer;
  }
  /** Saves an answer. Only change replaces one, and the replaced answer stays in the same file, so both are written at
   * once. saved is false when the same answer was already there. */
  record(
    ray: string,
    id: string,
    key: string | Record<string, QuestionAnswer>,
    note: string,
    change = false,
    allowUnlisted = false,
    from: Answerer = {},
  ): { answer: DecisionAnswer; previous?: DecisionAnswer; saved: boolean } {
    if (!ID.test(id)) issue("invalid decision id");
    this.full = undefined;
    const folder = rayFolder(this.root, ray, allowUnlisted),
      legacy = path.join(folder, "decisions");
    const inArea = (area: string) =>
      existsSync(path.join(legacy, area, `${id}.json`));
    const archived = !inArea("pending") && inArea("answered");
    let dir: string;
    if (inArea("pending")) dir = decisionDir(folder, "pending");
    else if (archived) dir = decisionDir(folder, "answered");
    else if (inArea("") && samePath(real(legacy), legacy)) dir = legacy;
    else throw new DecisionError(404, "pending decision not found");
    const file = path.join(dir, `${id}.json`);
    const decision = parseItem(
      folder,
      "pending",
      id,
      legacyRecord(file, folder, readJson(file)),
    );
    if (archivedChat(folder, decision.chat))
      throw new DecisionError(404, "pending decision not found");
    const answer: DecisionAnswer = {
      ...validateAnswer(
        {
          ...(typeof key === "string" ? { key, note } : { answers: key }),
          at: new Date(this.clock()).toISOString(),
        },
        decision,
      ),
      ...(from.by
        ? { by: from.by, ...(from.author ? { author: from.author } : {}) }
        : from.owner
          ? { owner: true as const }
          : {}),
    };
    const dest = answerFile(dir, id);
    const previous = existsSync(dest)
      ? storedAnswer(readJson(dest, MAX_ANSWER_FILE), decision)
      : undefined;
    if (
      previous &&
      (change || decision.questions) &&
      sameAnswer(previous, answer)
    )
      return { answer: previous, previous, saved: false };
    if (previous && !change)
      throw new DecisionError(
        409,
        decision.questions
          ? "questionnaire already answered"
          : "already answered; click change answer first",
      );
    if (!previous && change)
      throw new DecisionError(409, "no answer to change");
    if (!previous && archived)
      throw new DecisionError(
        409,
        "archived questionnaire cannot receive new answers",
      );
    const next: DecisionAnswer = previous
      ? {
          ...answer,
          earlier: [
            ...(previous.earlier ?? []),
            { ...previous, earlier: undefined },
          ],
        }
      : answer;
    const body = JSON.stringify(next, null, 2) + "\n";
    if (Buffer.byteLength(body) > MAX_ANSWER_FILE)
      issue("This decision has too many long earlier answers to keep another.");
    const tmp = path.join(dir, `.${id}.${randomBytes(12).toString("hex")}.tmp`);
    try {
      writeFileSync(tmp, body, { flag: "wx", encoding: "utf8" });
      if (previous) renameSync(tmp, dest);
      else linkSync(tmp, dest); // exclusive atomic publication, unlike an overwrite-prone rename
    } catch (e) {
      if (object(e) && e.code === "EEXIST")
        throw new DecisionError(
          409,
          "already answered; click change answer first",
        );
      throw e;
    } finally {
      try {
        unlinkSync(tmp);
      } catch {}
    }
    return { answer: next, previous, saved: true };
  }
}
function sameAnswer(a: DecisionAnswer, b: DecisionAnswer) {
  const plain = (x: DecisionAnswer) =>
    JSON.stringify(
      x.answers
        ? Object.entries(x.answers)
            .map(([key, v]) => [key, v.key ?? "", v.note ?? ""])
            .sort((p, q) => p[0]!.localeCompare(q[0]!))
        : [x.key, x.note],
    );
  return plain(a) === plain(b);
}

const json = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { "cache-control": "no-store" } });
const allowedHost = (hostname: string, configuredHost: string): boolean => {
  const host = hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (
    ["localhost", [127, 0, 0, 1].join("."), "::1"].includes(host) ||
    (configuredHost !== [0, 0, 0, 0].join(".") &&
      host === configuredHost.toLowerCase())
  )
    return true;
  if (/^[a-z0-9-]+(?:\.[a-z0-9-]+)*\.ts\.net$/.test(host)) return true;
  const ip = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  return (
    !!ip &&
    Number(ip[1]) === 100 &&
    Number(ip[2]) >= 64 &&
    Number(ip[2]) <= 127 &&
    Number(ip[3]) <= 255 &&
    Number(ip[4]) <= 255
  );
};
/** Fail closed for missing/mismatched Origin, Host, Fetch-Site or page token. */
export function authorizeDecisionPost(
  req: Request,
  url: URL,
  service: DecisionService,
  host: string,
): boolean {
  const origin = req.headers.get("origin"),
    headerHost = req.headers.get("host");
  const site = req.headers.get("sec-fetch-site");
  // Tailscale Serve terminates HTTPS before forwarding to local HTTP. Origin retains HTTPS.
  const forwardedHttps =
    url.protocol === "http:" &&
    url.hostname.toLowerCase().endsWith(".ts.net") &&
    origin === `https://${url.host}`;
  // Some Tailscale Serve proxies rewrite Host to the localhost upstream. In that case
  // cross-check the original Host and scheme provided by the proxy against Origin.
  const forwardedHost = req.headers.get("x-forwarded-host") ?? "";
  const proxyOrigin =
    /^([a-z0-9-]+\.)+ts\.net(?::\d{1,5})?$/i.test(forwardedHost) &&
    req.headers.get("x-forwarded-proto") === "https" &&
    origin === `https://${forwardedHost}`;
  return (
    !!origin &&
    (origin === url.origin || forwardedHttps || proxyOrigin) &&
    !!headerHost &&
    headerHost.toLowerCase() === url.host.toLowerCase() &&
    allowedHost(url.hostname, host) &&
    (!site || site === "same-origin" || site === "none") &&
    service.hasToken(req.headers.get("x-decision-token") ?? "")
  );
}
/** Owner 7 Dec ("when i answered decision it didnt trigger a message"): the answer to a decision asked from a project
 * chat is the owner's next message in that chat, at once or after the running turn. */
export async function wakeAskingChat(
  root: string,
  ray: string,
  id: string,
  answer: DecisionAnswer,
  start?: Parameters<typeof import("./harness/project-chats.ts").sendToChat>[4],
  previous?: DecisionAnswer,
): Promise<"started" | "queued" | null> {
  try {
    const decision = readDecision(rayFolder(root, ray), id);
    if (!decision.chat) return null;
    const [{ answerMessage }, { sendToChat }] = await Promise.all([
      import("./chat-decisions.ts"),
      import("./harness/project-chats.ts"),
    ]);
    return sendToChat(
      root,
      ray,
      decision.chat,
      answerMessage(decision, answer, previous),
      start,
      undefined,
      {},
      { by: answer.by, author: answer.author, byOwner: answer.owner },
    );
  } catch (e) {
    console.error(
      `Decision ${id}: could not tell the chat that asked it:`,
      e instanceof Error ? e.message : e,
    );
    return null;
  }
}
export async function handleDecisionsApi(
  req: Request,
  url: URL,
  service: DecisionService,
  host = [127, 0, 0, 1].join("."),
  remoteAddress?: string,
): Promise<Response | null> {
  if (url.pathname === "/api/decisions" && req.method === "GET") {
    const items = service.list();
    return json({ items, summary: service.summary(items) });
  }
  if (url.pathname === "/api/decisions/image" && req.method === "GET") {
    try {
      const ray = url.searchParams.get("ray") ?? "",
        file = url.searchParams.get("path") ?? "";
      const chat = url.searchParams.get("chat"),
        workspace = rayFolder(service.root, ray);
      if (chat !== null && !ID.test(chat)) issue("invalid chat");
      // An agent saves its screenshots in its chat's own checkout, which neither the repository nor the workspace folder holds.
      const image = safeImage(
        chat === null
          ? workspace
          : (await import("./harness/project-chats.ts")).checkoutPath(
              service.root,
              ray,
              chat,
            ),
        file,
      );
      return new Response(readFileSync(image.file), {
        headers: {
          "content-type": image.mime,
          "content-length": String(image.size),
          "cache-control": "private, max-age=30",
          "x-content-type-options": "nosniff",
          "content-security-policy": "default-src 'none'; sandbox",
        },
      });
    } catch (e) {
      return json(
        { error: e instanceof Error ? e.message : String(e) },
        e instanceof DecisionError ? e.status : 404,
      );
    }
  }
  if (url.pathname === "/api/decisions/answer") {
    if (req.method !== "POST") return json({ error: "POST_required" }, 405);
    if (
      (remoteAddress !== undefined &&
        ![
          [127, 0, 0, 1].join("."),
          "::1",
          "::ffff:" + [127, 0, 0, 1].join("."),
        ].includes(remoteAddress)) ||
      !authorizeDecisionPost(req, url, service, host)
    )
      return json({ error: "invalid_origin_host_or_page_token" }, 403);
    if (!(req.headers.get("content-type") ?? "").startsWith("application/json"))
      return json({ error: "JSON_required" }, 415);
    const bodyText = await req.text();
    if (Buffer.byteLength(bodyText) > MAX_ANSWER_BYTES)
      return json({ error: "request too large" }, 413);
    let body: unknown;
    try {
      body = JSON.parse(bodyText);
    } catch {
      return json({ error: "invalid JSON" }, 400);
    }
    if (
      !object(body) ||
      typeof body.ray !== "string" ||
      typeof body.id !== "string" ||
      (body.answers === undefined
        ? typeof body.key !== "string" || typeof body.note !== "string"
        : !object(body.answers) ||
          body.key !== undefined ||
          body.note !== undefined) ||
      (body.change !== undefined && typeof body.change !== "boolean")
    )
      return json(
        { error: "ray, id, and either key/note or answers required" },
        400,
      );
    try {
      const { answer, previous, saved } = service.record(
        body.ray,
        body.id,
        (body.answers ?? body.key) as string | Record<string, QuestionAnswer>,
        typeof body.note === "string" ? body.note : "",
        body.change === true,
        false,
        memberName(req)
          ? { by: memberName(req), author: memberAuthor(req) }
          : { owner: true },
      );
      // A harness project hears of the answer at once (its own check runs every 10 s), so the chat shows it waiting for the next turn.
      if (
        existsSync(path.join(service.root, body.ray, ".board", "harness.json"))
      )
        void import("./harness/runner.tsx")
          .then((m) => m.collectEvents(service.root, body.ray as string))
          .catch(() => {});
      if (saved)
        await wakeAskingChat(
          service.root,
          body.ray,
          body.id,
          answer,
          undefined,
          previous,
        );
      let next: string | null = null;
      if (!body.change && answer.answers && isOnboardingId(body.id)) {
        try {
          next = (await import("./onboard.ts")).applyQuestionnaire(
            rayFolder(service.root, body.ray),
            body.id,
          );
        } catch (e) {
          return json(
            {
              error: `Answer saved; retry to finish onboarding: ${e instanceof Error ? e.message : String(e)}`,
              saved: true,
            },
            500,
          );
        }
      }
      return json({ answer, next, saved });
    } catch (e) {
      return json(
        { error: e instanceof Error ? e.message : "answer failed" },
        e instanceof DecisionError ? e.status : 500,
      );
    }
  }
  return null;
}

/** API-independent CLI. Ray path must already exist; it creates only decisions/pending and a JSON file. */
export function ask(
  rayDir: string,
  title: string,
  question: string,
  options: DecisionOption[],
  allowNote = true,
  deadline?: string,
  cardPrefix?: string,
  questions?: DecisionQuestion[],
  fixedId?: string,
  project?: string,
  chat?: string,
): Decision {
  const folder = real(rayDir);
  if (!statSync(folder).isDirectory()) issue("rayDir must be a directory");
  const dir = decisionDir(folder, "pending", true);
  // Every decision belongs to a project (owner 6 Dec): one asked for no project goes to the workspace's first project.
  if (project === undefined) {
    try {
      project = boardProjects(path.dirname(folder), path.basename(folder))[0]
        ?.id;
    } catch {}
  }
  const id =
    fixedId ??
    `d-${new Date().toISOString().replace(/[-:]/g, "").replace(/\..*/, "")}-${randomBytes(5).toString("hex")}`;
  const decision = validateDecision({
    id,
    title,
    ...(questions ? { questions } : { question, options, allowNote }),
    createdAt: new Date().toISOString(),
    ...(deadline ? { deadline } : {}),
    project,
    ...(chat ? { chat } : {}),
  });
  for (const opt of [
    ...decision.options,
    ...(decision.questions ?? []).flatMap((q) => q.options ?? []),
  ])
    for (const img of opt.images ?? []) safeImage(folder, img);
  const goals = path.join(folder, "GOALS.md");
  let original: string | undefined, updated: string | undefined;
  if (cardPrefix !== undefined) {
    regularFile(goals);
    original = readFileSync(goals, "utf8");
    updated = linkStepDecision(original, cardPrefix, id);
  }
  if (
    Buffer.byteLength(JSON.stringify(decision, null, 2) + "\n") > MAX_JSON_BYTES
  )
    issue("decision JSON exceeds 128 KiB");
  const dest = path.join(dir, `${id}.json`);
  const temp = path.join(dir, `.${id}.${randomBytes(12).toString("hex")}.tmp`);
  try {
    writeFileSync(temp, JSON.stringify(decision, null, 2) + "\n", {
      flag: "wx",
    });
    linkSync(temp, dest);
  } finally {
    try {
      unlinkSync(temp);
    } catch {}
  }
  if (updated !== undefined) {
    const tmp = path.join(
      folder,
      `.GOALS-${randomBytes(12).toString("hex")}.tmp`,
    );
    try {
      writeFileSync(tmp, updated, { flag: "wx" });
      regularFile(goals);
      if (readFileSync(goals, "utf8") !== original)
        issue("GOALS.md changed; retry ask");
      renameSync(tmp, goals);
    } catch (e) {
      unlinkSync(dest);
      throw e;
    } finally {
      try {
        unlinkSync(tmp);
      } catch {}
    }
  }
  return decision;
}
function locateDecision(rayDir: string, id: string) {
  if (!ID.test(id)) issue("invalid decision id");
  const folder = real(rayDir);
  const area = existsSync(
    path.join(folder, "decisions", "pending", `${id}.json`),
  )
    ? "pending"
    : "answered";
  const dir = decisionDir(folder, area);
  const decision = validateDecision(readJson(path.join(dir, `${id}.json`)), id);
  if (archivedChat(folder, decision.chat))
    throw new DecisionError(404, "decision not found");
  return { dir, decision };
}
export function readDecision(rayDir: string, id: string): Decision {
  return locateDecision(rayDir, id).decision;
}
export function wait(rayDir: string, id: string): DecisionAnswer | null {
  const { dir, decision } = locateDecision(rayDir, id);
  const file = answerFile(dir, id);
  return existsSync(file)
    ? storedAnswer(readJson(file, MAX_ANSWER_FILE), decision)
    : null;
}
export function runDecisionsCli(argv: string[]): number {
  const [action, rayDir, ...args] = argv;
  try {
    if (action === "ask" && rayDir) {
      let title = "",
        question = "",
        allowNote = true,
        deadline: string | undefined,
        card: string | undefined;
      const options: DecisionOption[] = [];
      for (let i = 0; i < args.length; i++) {
        const flag = args[i],
          val = args[i + 1];
        if (!val) issue(`missing value after ${flag}`);
        if (flag === "--title") title = val;
        else if (flag === "--question") question = val;
        else if (flag === "--deadline") deadline = val;
        else if (flag === "--card") card = val;
        else if (flag === "--allow-note") {
          if (!["true", "false"].includes(val))
            issue("--allow-note must be true or false");
          allowNote = val === "true";
        } else if (flag === "--option") {
          const eq = val.indexOf("="),
            colon = val.indexOf(":", eq + 1);
          if (eq <= 0) issue("--option must be key=label[:img1,img2]");
          const key = val.slice(0, eq),
            label = val.slice(eq + 1, colon < 0 ? undefined : colon);
          const images =
            colon < 0 ? undefined : val.slice(colon + 1).split(",");
          options.push({ key, label, ...(images ? { images } : {}) });
        } else issue(`unknown flag: ${flag}`);
        i++;
      }
      const created = ask(
        rayDir,
        title,
        question,
        options,
        allowNote,
        deadline,
        card,
      );
      process.stdout.write(`${created.id}\n`);
      return 0;
    }
    if (action === "wait" && rayDir && args.length === 1) {
      const answer = wait(rayDir, args[0]!);
      if (!answer) {
        process.stderr.write("pending\n");
        return 2;
      }
      process.stdout.write(JSON.stringify(answer) + "\n");
      return 0;
    }
    process.stderr.write(
      'Usage: bun src/decisions.ts ask <rayDir> --title "..." --question "..." --option key=label[:img1,img2] [--option ...] [--allow-note true|false] [--deadline ISO] [--card "card text prefix"]\n       bun src/decisions.ts wait <rayDir> <id>\n',
    );
    return 2;
  } catch (e) {
    process.stderr.write(
      `decisions: ${e instanceof Error ? e.message : String(e)}\n`,
    );
    return 2;
  }
}
if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
)
  process.exitCode = runDecisionsCli(process.argv.slice(2));
