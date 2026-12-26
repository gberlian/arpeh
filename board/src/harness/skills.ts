/** Skills the harness agent may open (owner, 2 Dec). Which are on comes from the Skills tab (project-skills.ts: the
 * project's .board/skills.json over the defaults for new projects); the context lists the enabled ones with their
 * descriptions, and skill_read returns one SKILL.md and the names of its other files. */
import { fileURLToPath } from "node:url";
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import {
  clearSkillCache,
  enabledSkills as enabledNamesFor,
  skillsDir,
} from "../project-skills.ts";
import path from "node:path";
import { DeliveryError, deliveryProjectFolder } from "../delivery-projects.ts";

export type Skill = { name: string; description: string; dir: string };
export const skillsRoot = () => skillsDir();

function frontmatter(text: string): Record<string, string> {
  const m = text.match(/^﻿?---\r?\n([\s\S]*?)\r?\n---/);
  if (!m) return {};
  const out: Record<string, string> = {};
  let key = "";
  for (const line of m[1]!.split(/\r?\n/)) {
    const kv = line.match(/^([\w-]+):\s*(.*)$/);
    if (kv) {
      key = kv[1]!;
      out[key] = kv[2]!.replace(/^["']|["']$/g, "").replace(/^[>|]-?$/, "");
    } else if (key && /^\s+\S/.test(line))
      out[key] = (out[key] ? out[key] + " " : "") + line.trim();
  }
  return out;
}

export function allSkills(root = skillsRoot()): Skill[] {
  let names: string[] = [];
  try {
    names = readdirSync(root);
  } catch {
    return [];
  }
  return names.sort().flatMap((name) => {
    const dir = path.join(root, name),
      f = path.join(dir, "SKILL.md");
    try {
      if (!statSync(dir).isDirectory() || !existsSync(f)) return [];
    } catch {
      return [];
    }
    const fm = frontmatter(readFileSync(f, "utf8"));
    return [
      {
        name:
          fm.name && /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(fm.name)
            ? fm.name
            : name,
        description: (fm.description ?? "").replace(/\s+/g, " ").trim(),
        dir,
      },
    ];
  });
}

export function enabledSkills(
  projectDir: string,
  root = skillsRoot(),
): Skill[] {
  const on = new Set(enabledNamesFor(projectDir));
  return allSkills(root).filter((s) => on.has(s.name));
}

export function skillsContext(projectDir: string, root = skillsRoot()): string {
  const list = enabledSkills(projectDir, root);
  if (!list.length) return "none enabled";
  return list
    .map(
      (s) =>
        `- ${s.name}: ${s.description.length > 300 ? s.description.slice(0, 300) + "…" : s.description || "(no description)"}`,
    )
    .join("\n");
}

function files(dir: string, base = dir, out: string[] = []): string[] {
  for (const n of readdirSync(dir).sort()) {
    if (n === "node_modules" || n.startsWith(".git")) continue;
    const f = path.join(dir, n);
    if (statSync(f).isDirectory()) files(f, base, out);
    else out.push(path.relative(base, f).split(path.sep).join("/"));
    if (out.length > 200) break;
  }
  return out;
}

/** SKILL.md of one enabled skill, and its other files (absolute folder given, so read_file can open them). */
export function skillRead(
  projectDir: string,
  name: string,
  root = skillsRoot(),
  file?: string,
): string {
  const n = String(name ?? "").trim();
  if (!/^[\w.:-]+$/.test(n))
    throw new Error("give a skill name from the Skills list");
  const s = allSkills(root).find((x) => x.name === n);
  if (!s)
    throw new Error(
      `no skill ${n}; the enabled skills are: ${
        enabledSkills(projectDir, root)
          .map((x) => x.name)
          .join(", ") || "none"
      }`,
    );
  if (!enabledSkills(projectDir, root).some((x) => x.name === n))
    throw new Error(`skill ${n} is switched off for this project (Skills tab)`);
  const others = files(s.dir).filter((f) => f !== "SKILL.md");
  if (file && file !== "SKILL.md") {
    const rel = String(file).split("\\").join("/");
    if (!others.includes(rel))
      throw new Error(
        `skill ${n} has no file ${file}; its files: ${others.join(", ") || "none"}`,
      );
    const t = readFileSync(path.join(s.dir, rel), "utf8");
    return t.length > 60_000 ? t.slice(0, 60_000) + "\n…(cut)" : t;
  }
  const text = readFileSync(path.join(s.dir, "SKILL.md"), "utf8");
  return `${text.length > 60_000 ? text.slice(0, 60_000) + "\n…(cut)" : text}\n\n---\nSkill folder: ${s.dir.split(path.sep).join("/")}\nOther files (open one with skill_read and file): ${others.length ? others.join(", ") : "none"}`;
}

const projectSkillsFolder = (root: string, ray: string, project: string) =>
  path.join(deliveryProjectFolder(root, ray, project), "skills");

export function deliverySkills(root: string, ray: string, project: string) {
  return allSkills(projectSkillsFolder(root, ray, project));
}

export function addDeliverySkill(
  root: string,
  ray: string,
  project: string,
  input: Record<string, unknown>,
) {
  const name = typeof input.name === "string" ? input.name.trim() : "";
  const description =
    typeof input.description === "string" ? input.description.trim() : "";
  const text = typeof input.text === "string" ? input.text.trim() : "";
  if (!/^[a-z0-9][a-z0-9-]{0,63}$/.test(name))
    throw new DeliveryError(
      "Use a lowercase skill name with letters, digits, and hyphens.",
    );
  if (
    !description ||
    description.length > 240 ||
    /[\r\n\0]/.test(description) ||
    !text ||
    text.length > 16000 ||
    text.includes("\0")
  ) {
    throw new DeliveryError(
      "Enter a short description and your skill instructions.",
    );
  }
  const dir = path.join(projectSkillsFolder(root, ray, project), name);
  mkdirSync(dir, { recursive: true });
  try {
    writeFileSync(
      path.join(dir, "SKILL.md"),
      "---\nname: " +
        name +
        "\ndescription: " +
        description +
        "\n---\n\n" +
        text +
        "\n",
      { flag: "wx" },
    );
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    throw new DeliveryError(
      "This project already has a skill with that name.",
      409,
    );
  }
  return { name, description };
}

export function readDeliverySkill(
  root: string,
  ray: string,
  project: string,
  name: string,
) {
  const skill = deliverySkills(root, ray, project).find(
    (item) => item.name === name,
  );
  if (!skill) throw new DeliveryError("Skill not found in this project.", 404);
  return readFileSync(path.join(skill.dir, "SKILL.md"), "utf8").slice(
    0,
    60_000,
  );
}

/* Project skills (owner 6 Dec): a project's Skills tab lists every skill installed on this machine, switched off unless
 * switched on for that project. Adding a skill installs it in the machine's skills folder and switches it on only for
 * the project it was added in. Archive moves a skill's folder into `_archive` beside it (hidden everywhere, files kept);
 * Delete removes the folder. The switches live in `<workspace>/.board/project-skills.json` as {project: {name: on}}. */
/** Owner 10 Dec: these skills are on for every project in every workspace unless a project switched one off, and they
 * ship with the board (bundled-skills/), so a new user has them too: at start the board copies each one that is not yet
 * in the machine's skills folder. */
/** Owner 11 Dec: bgrun still ships but is off by default (the board manages services with its own tools);
 * measure-fn and sqlite-zod-orm ship and are on by default.
 * Owner 26 Dec: so do research and presentation, because agents answered both with a thin first draft. */
export const DEFAULT_ON_SKILLS: readonly string[] = [
  "tradjs",
  "jsx-ai",
  "measure-fn",
  "sqlite-zod-orm",
  "research",
  "presentation",
];
const bundledSkillsDir = () =>
  fileURLToPath(new URL("../bundled-skills/", import.meta.url));
export function seedBundledSkills(dir = skillsRoot()): string[] {
  const added: string[] = [];
  let names: string[] = [];
  try {
    names = readdirSync(bundledSkillsDir());
  } catch {
    return added;
  }
  for (const name of names) {
    const from = path.join(bundledSkillsDir(), name);
    if (
      !existsSync(path.join(from, "SKILL.md")) ||
      existsSync(path.join(dir, name))
    )
      continue;
    try {
      mkdirSync(dir, { recursive: true });
      cpSync(from, path.join(dir, name), { recursive: true });
      added.push(name);
    } catch {}
  }
  if (added.length) clearSkillCache();
  return added;
}
const switchesFile = (root: string, ray: string) =>
  path.join(root, ray, ".board", "project-skills.json");
const SKILL_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
function readSwitches(
  root: string,
  ray: string,
): Record<string, Record<string, boolean>> {
  try {
    const v = JSON.parse(readFileSync(switchesFile(root, ray), "utf8"));
    return v && typeof v === "object" && !Array.isArray(v) ? v : {};
  } catch {
    return {};
  }
}
export function projectSkillSwitches(
  root: string,
  ray: string,
  project: string,
): Record<string, boolean> {
  const own = readSwitches(root, ray)[project];
  return {
    ...Object.fromEntries(DEFAULT_ON_SKILLS.map((name) => [name, true])),
    ...(own && typeof own === "object" ? own : {}),
  };
}
/** Installed skills switched on for one project (local project skills are always on). */
export function projectSkillsOn(
  root: string,
  ray: string,
  project: string,
  dir = skillsRoot(),
): string[] {
  const on = projectSkillSwitches(root, ray, project);
  return allSkills(dir)
    .filter((skill) => on[skill.name])
    .map((skill) => skill.name);
}
export function setProjectSkill(
  root: string,
  ray: string,
  project: string,
  name: string,
  on: boolean,
) {
  if (!SKILL_NAME.test(name))
    throw new DeliveryError("Choose a skill from the list.");
  const all = readSwitches(root, ray);
  all[project] = { ...projectSkillSwitches(root, ray, project), [name]: on };
  mkdirSync(path.dirname(switchesFile(root, ray)), { recursive: true });
  const temp = switchesFile(root, ray) + "." + process.pid + ".tmp";
  writeFileSync(temp, JSON.stringify(all, null, 2) + "\n");
  renameSync(temp, switchesFile(root, ray));
}
export type ProjectSkillRow = {
  name: string;
  description: string;
  on: boolean;
  local?: boolean;
};
/** Every installed skill, alphabetical, with this project's switch; then the project's own local skills (always on). */
export function projectSkillRows(
  root: string,
  ray: string,
  project: string,
  dir = skillsRoot(),
): ProjectSkillRow[] {
  const on = projectSkillSwitches(root, ray, project);
  const local = deliverySkills(root, ray, project);
  const installed = allSkills(dir).filter(
    (skill) => !local.some((item) => item.name === skill.name),
  );
  return [
    ...installed.map((skill) => ({
      name: skill.name,
      description: skill.description,
      on: !!on[skill.name],
    })),
    ...local.map((skill) => ({
      name: skill.name,
      description: skill.description,
      on: true,
      local: true,
    })),
  ].sort((a, b) => a.name.localeCompare(b.name));
}
/** SKILL.md (or one of its files) of an installed skill, without the workspace switch check: the caller decides. */
export function readInstalledSkill(
  name: string,
  file?: string,
  dir = skillsRoot(),
): string {
  const skill = allSkills(dir).find((item) => item.name === name);
  if (!skill) throw new DeliveryError("Skill not found.", 404);
  const others = files(skill.dir).filter((f) => f !== "SKILL.md");
  if (file && file !== "SKILL.md") {
    const rel = String(file).split("\\").join("/");
    if (!others.includes(rel))
      throw new DeliveryError(
        `Skill ${name} has no file ${file}; its files: ${others.join(", ") || "none"}`,
        404,
      );
    const t = readFileSync(path.join(skill.dir, rel), "utf8");
    return t.length > 60_000 ? t.slice(0, 60_000) + "\n…(cut)" : t;
  }
  const text = readFileSync(path.join(skill.dir, "SKILL.md"), "utf8");
  return `${text.length > 60_000 ? text.slice(0, 60_000) + "\n…(cut)" : text}\n\n---\nSkill folder: ${skill.dir.split(path.sep).join("/")}\nOther files (open one with skill_read and file): ${others.length ? others.join(", ") : "none"}`;
}
/** Add skill: installed for the whole machine, switched on only for this project. */
export function installProjectSkill(
  root: string,
  ray: string,
  project: string,
  input: Record<string, unknown>,
  dir = skillsRoot(),
) {
  const name = typeof input.name === "string" ? input.name.trim() : "";
  const description =
    typeof input.description === "string" ? input.description.trim() : "";
  const text = typeof input.text === "string" ? input.text.trim() : "";
  if (!/^[a-z0-9][a-z0-9-]{0,63}$/.test(name))
    throw new DeliveryError(
      "Use a lowercase skill name with letters, digits, and hyphens.",
    );
  if (
    !description ||
    description.length > 240 ||
    /[\r\n\0]/.test(description) ||
    !text ||
    text.length > 16000 ||
    text.includes("\0")
  ) {
    throw new DeliveryError(
      "Enter a short description and your skill instructions.",
    );
  }
  if (
    allSkills(dir).some((skill) => skill.name === name) ||
    existsSync(path.join(dir, name))
  ) {
    throw new DeliveryError(
      "A skill with that name is already installed: switch it on instead.",
      409,
    );
  }
  mkdirSync(path.join(dir, name), { recursive: true });
  writeFileSync(
    path.join(dir, name, "SKILL.md"),
    "---\nname: " +
      name +
      "\ndescription: " +
      description +
      "\n---\n\n" +
      text +
      "\n",
    { flag: "wx" },
  );
  clearSkillCache();
  setProjectSkill(root, ray, project, name, true);
  return { name, description, on: true };
}
function skillFolder(
  root: string,
  ray: string,
  project: string,
  name: string,
  dir: string,
) {
  const skill =
    deliverySkills(root, ray, project).find((item) => item.name === name) ??
    allSkills(dir).find((item) => item.name === name);
  if (!skill) throw new DeliveryError("Skill not found.", 404);
  return skill.dir;
}
/** Archive: the skill's folder moves into `_archive` beside it, so no project or list sees it; its files are kept. */
export function archiveSkill(
  root: string,
  ray: string,
  project: string,
  name: string,
  dir = skillsRoot(),
) {
  const from = skillFolder(root, ray, project, name, dir),
    archive = path.join(path.dirname(from), "_archive");
  mkdirSync(archive, { recursive: true });
  let to = path.join(archive, path.basename(from));
  if (existsSync(to))
    to += "-" + new Date().toISOString().replace(/[:.]/g, "-");
  renameSync(from, to);
  clearSkillCache();
  return { name, archived: to.split(path.sep).join("/") };
}
export function deleteSkill(
  root: string,
  ray: string,
  project: string,
  name: string,
  dir = skillsRoot(),
) {
  rmSync(skillFolder(root, ray, project, name, dir), {
    recursive: true,
    force: true,
  });
  clearSkillCache();
  return { name, deleted: true };
}
