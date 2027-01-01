import { trackedMove } from "./result-git.ts";
import { linkOldResults } from "./result-links.ts";
/** IDs stay with chats/checks. This small index travels with the project, including
 * old spellings so that a bookmark can never open a different branch on rename. */
import {
  rmdirSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
} from "node:fs";
import path from "node:path";
import { atomicWrite } from "./harness/tasks.ts";
import {
  DELIVERY_ID,
  DeliveryError,
  boardProjects,
  deliveryProjectFolder,
} from "./delivery-projects.ts";

export type Address = { slug: string; aliases?: string[] };
export type ResultNames = Address & { cards: Record<string, Address> };
const indexFile = (root: string, ray: string, id: string) =>
  path.join(deliveryProjectFolder(root, ray, id), "result-paths.json");
const safe = (name: string) =>
  /^[\p{L}\p{N}][\p{L}\p{N}\p{M}-]*$/u.test(name) &&
  Buffer.byteLength(name) < 180;
function baseName(text: string, fallback: string) {
  const slug = Array.from(
    text
      .normalize("NFKC")
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\p{M}]+/gu, "-")
      .replace(/^[^\p{L}\p{N}]+/u, ""),
  )
    .slice(0, 64)
    .join("")
    .replace(/-+$/, "");
  if (!slug) return fallback;
  const short =
    Buffer.byteLength(slug) > 160
      ? Array.from(slug).slice(0, 39).join("").replace(/-+$/, "")
      : slug;
  return /^(con|prn|aux|nul|com\d|lpt\d|all|\d+)$/i.test(short) ||
    DELIVERY_ID.test(short)
    ? fallback + "-" + short
    : short;
}
export function resultNames(
  root: string,
  ray: string,
  id: string,
): ResultNames | undefined {
  if (!DELIVERY_ID.test(id) && !/^\d{1,12}$/.test(id)) return;
  const file = indexFile(root, ray, id);
  const stat = lstatSync(file, { throwIfNoEntry: false });
  if (!stat) return;
  if (stat.isFile()) {
    const names: ResultNames = JSON.parse(readFileSync(file, "utf8"));
    if (
      [names, ...Object.values(names.cards)].every(
        (n) =>
          typeof n.slug === "string" &&
          safe(n.slug) &&
          (!n.aliases || n.aliases.every(safe)),
      ) &&
      Object.keys(names.cards).every((id) => DELIVERY_ID.test(id))
    )
      return names;
  }
  throw new DeliveryError("Invalid Result name index.", 409);
}
export const matchesName = (n: Address, word: string) =>
  n.slug === word || n.aliases?.includes(word);
export function cardId(names: ResultNames, word: string) {
  if (DELIVERY_ID.test(word)) return word;
  return Object.keys(names.cards).find((id) =>
    matchesName(names.cards[id]!, word),
  );
}
export function resolveBoardAddress(
  root: string,
  ray: string,
  project: string,
  card = "",
) {
  for (const { id } of boardProjects(root, ray)) {
    const names = resultNames(root, ray, id);
    if (id !== project && !(names && matchesName(names, project))) continue;
    const key = card && names ? cardId(names, card) : card;
    if (card && !key) return;
    return {
      project: id,
      card: key || "",
      slug: names?.slug || id,
      branch: names?.cards[key || ""]?.slug || key || "",
    };
  }
}
export function resultRelative(
  root: string,
  ray: string,
  id: string,
  file = "",
) {
  const names = resultNames(root, ray, id);
  if (!names) return `.apetown/results/${id}` + (file ? "/" + file : "");
  const relative = file.replace(
    /^branches\/([^/]+)(?=\/|$)/,
    (_, word) =>
      "branches/" + (names.cards[cardId(names, word) ?? ""]?.slug ?? word),
  );
  return "results/" + names.slug + (relative ? "/" + relative : "");
}

function choose(
  dir: string,
  base: string,
  taken: Address[],
  previous?: Address,
): Address {
  if (previous?.slug === base) return previous;
  const used = new Set(taken.flatMap((n) => [n.slug, ...(n.aliases ?? [])]));
  let slug = base;
  for (
    let i = 2;
    used.has(slug) ||
    (slug !== previous?.slug &&
      lstatSync(path.join(dir, slug), { throwIfNoEntry: false }));
    i++
  )
    slug = base + "-" + i;
  if (previous?.slug === slug) return previous;
  return previous
    ? {
        slug,
        aliases: [previous.slug, ...(previous.aliases ?? [])].filter(
          (v) => v !== slug,
        ),
      }
    : { slug };
}
/** Never follow even a parent symlink, never merge two directories. */
export function realFolder(ws: string, relative: string) {
  let dir = ws;
  for (const part of relative.split("/")) {
    dir = path.join(dir, part);
    const st = lstatSync(dir, { throwIfNoEntry: false });
    if (!st) return false;
    if (!st.isDirectory())
      throw new DeliveryError(
        "Result folders must be real directories in this workspace.",
        409,
      );
  }
  return true;
}

type Project = { id: string; title: string };
type Card = { id: string; name?: string; text: string };
/** One synchronous operation with the metadata edit. Roll the moves back in reverse
 * order on failure, including when a branch and its parent both moved. */
export function nameResults(
  root: string,
  ray: string,
  project: Project,
  cards: Card[],
  save = () => {},
  renameProject = false,
) {
  // Agents in different processes can create or rename different branches together.
  const lock = path.join(root, ray, ".board", "result-names.lock");
  mkdirSync(path.dirname(lock), { recursive: true });
  const deadline = Date.now() + 1000;
  for (;;) {
    try {
      mkdirSync(lock);
      break;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      const st = lstatSync(lock, { throwIfNoEntry: false });
      if (st?.isDirectory() && Date.now() - st.mtimeMs > 60_000) {
        rmdirSync(lock);
        continue;
      }
      if (Date.now() >= deadline)
        throw new DeliveryError(
          "Another Result is being named. Try again.",
          409,
        );
      Bun.sleepSync(5);
    }
  }
  try {
    const moves = moveResults(root, ray, project, cards, save, renameProject);
    linkOldResults(
      path.join(root, ray),
      project.id,
      resultNames(root, ray, project.id),
    );
    return moves;
  } finally {
    rmdirSync(lock);
  }
}
function moveResults(
  root: string,
  ray: string,
  project: Project,
  cards: Card[],
  save: () => void,
  renameProject: boolean,
) {
  if (!DELIVERY_ID.test(project.id) && !/^\d{1,12}$/.test(project.id))
    throw new DeliveryError("Invalid project ID.");
  const { id } = project,
    ws = path.join(root, ray),
    file = indexFile(root, ray, id);
  const before = resultNames(root, ray, id);
  mkdirSync(path.dirname(file), { recursive: true });
  const old = before ? "results/" + before.slug : ".apetown/results/" + id;
  const dir = path.join(ws, "results");
  realFolder(ws, "results");
  const address =
    before && !renameProject
      ? before
      : choose(
          dir,
          baseName(project.title, "project"),
          readdirSync(path.dirname(path.dirname(file))).flatMap((other) =>
            other === id ? [] : (resultNames(root, ray, other) ?? []),
          ),
          before,
        );
  const names: ResultNames = { ...address, cards: { ...before?.cards } };
  const next = "results/" + names.slug;
  const moves: [string, string][] = [];
  let commit: ReturnType<typeof trackedMove>;
  const move = (from: string, to: string) => {
    if (from === to || !realFolder(ws, from)) return;
    if (realFolder(ws, to))
      throw new DeliveryError("Result folder already exists: " + to, 409);
    if (!moves.length) commit = trackedMove(ws, from);
    const a = path.join(ws, from),
      b = path.join(ws, to);
    mkdirSync(path.dirname(b), { recursive: true });
    renameSync(a, b);
    moves.push([a, b]);
  };
  let wrote = false;
  try {
    move(old, next);
    const folder = next + "/branches";
    if (cards.length) realFolder(ws, folder);
    for (const card of cards) {
      if (!DELIVERY_ID.test(card.id))
        throw new DeliveryError("Invalid branch ID.");
      const prior = names.cards[card.id];
      const name = choose(
        path.join(ws, folder),
        baseName(card.name || card.text, "branch"),
        Object.values(names.cards).filter((v) => v !== prior),
        prior,
      );
      move(folder + "/" + (prior?.slug || card.id), folder + "/" + name.slug);
      names.cards[card.id] = name;
    }
    if (JSON.stringify(before) !== JSON.stringify(names)) {
      atomicWrite(file, JSON.stringify(names));
      wrote = true;
    }
    save();
  } catch (error) {
    for (const [a, b] of moves.reverse()) renameSync(b, a);
    if (wrote) {
      if (before) atomicWrite(file, JSON.stringify(before));
      else rmSync(file);
    }
    throw error;
  }
  commit?.(moves);
  return moves;
}
