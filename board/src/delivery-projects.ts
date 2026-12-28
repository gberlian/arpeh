import { randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { safeUnder } from "./docs-page.ts";
import { gitQueued } from "./git-queue.ts";
import { atomicWrite } from "./harness/tasks.ts";
import { parseRpm } from "./rpm.ts";
import type { ServiceSpec } from "./services.ts";
import { compileResultModule } from "./result-jsx.ts";

export const DELIVERY_ID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
export const deliveryStore = (workspace: string) =>
  path.join(workspace, ".board", "projects");
export const deliveryProjectFolder = (root: string, ray: string, id: string) =>
  path.join(deliveryStore(path.join(root, ray)), id);

export function projectRepository(root: string, ray: string, id: string) {
  if (!DELIVERY_ID.test(id)) return;
  // A project chose its repository when it was made (project-repository.ts): a new one, a folder, or a GitHub clone.
  const chosen = read<{ repository?: string }>(
    path.join(deliveryProjectFolder(root, ray, id), "project.json"),
  )?.repository;
  if (chosen && existsSync(path.join(chosen, ".git"))) return chosen;
  const repo = path.join(deliveryProjectFolder(root, ray, id), "repo");
  if (existsSync(path.join(repo, ".git"))) return repo;
}

/** Existing projects created before repositories were provisioned kept their work on the attached chat branch. */
export function projectCodeRepository(root: string, ray: string, id: string) {
  const repo = projectRepository(root, ray, id);
  if (repo) return repo;
  const workspace = path.join(root, ray);
  if (DELIVERY_ID.test(id)) {
    const chat = path.join(workspace, ".board", "harness", "chats", id);
    const checkout = path.join(chat, "checkout");
    if (
      read<{ projectId?: string }>(path.join(chat, "chat.json"))?.projectId ===
        id &&
      existsSync(path.join(checkout, ".git"))
    )
      return checkout;
  } else if (/^\d{1,12}$/.test(id)) {
    // A workspace whose numbered projects live in different repositories names them in .board/project-repos.json
    // ({"1": "C:/Code/app"}); without it every numbered project shares the workspace repository and its files.
    const mapped = read<Record<string, string>>(
      path.join(workspace, ".board", "project-repos.json"),
    )?.[id];
    if (mapped && existsSync(path.join(mapped, ".git"))) return mapped;
    if (existsSync(path.join(workspace, ".git"))) return workspace;
  }
}

const mainBranchesFile = (root: string, ray: string) =>
  path.join(root, ray, ".board", "project-main-branches.json");
export function projectMainBranch(root: string, ray: string, id: string) {
  return read<Record<string, string>>(mainBranchesFile(root, ray))?.[id];
}
export function projectMainRef(root: string, ray: string, id: string) {
  const branch = projectMainBranch(root, ray, id);
  return branch ? "refs/heads/" + branch : "HEAD";
}
export async function projectRepoBranches(repo: string) {
  const result = await gitQueued(repo, [
    "for-each-ref",
    "--format=%(refname:lstrip=2)",
    "refs/heads/",
  ]);
  return result.stdout
    .trim()
    .split(/\r?\n/)
    .filter((name) => name && !name.startsWith("apetown-chat/"));
}
/** Branches that exist only on the remote; choosing one creates the local branch that follows it. */
export async function projectRemoteBranches(repo: string) {
  const local = new Set(await projectRepoBranches(repo));
  const result = await gitQueued(repo, [
    "for-each-ref",
    "--format=%(refname:lstrip=3)",
    "refs/remotes/origin/",
  ]);
  return result.stdout
    .trim()
    .split(/\r?\n/)
    .filter(
      (name) =>
        name &&
        name !== "HEAD" &&
        !name.startsWith("apetown-chat/") &&
        !local.has(name),
    );
}
export async function setProjectMainBranch(
  root: string,
  ray: string,
  id: string,
  branch: unknown,
) {
  getBoardProject(root, ray, id);
  const repo = projectCodeRepository(root, ray, id);
  if (!repo) throw new DeliveryError("This project has no repository.", 404);
  if (
    typeof branch === "string" &&
    branch &&
    !(await projectRepoBranches(repo)).includes(branch) &&
    (await projectRemoteBranches(repo)).includes(branch)
  ) {
    try {
      await gitQueued(repo, ["branch", "--track", branch, "origin/" + branch]);
    } catch {}
  }
  if (
    typeof branch !== "string" ||
    (branch && !(await projectRepoBranches(repo)).includes(branch))
  )
    throw new DeliveryError("Choose an existing local branch.");
  const file = mainBranchesFile(root, ray),
    branches = read<Record<string, string>>(file) ?? {};
  if (branch) branches[id] = branch;
  else delete branches[id];
  atomicWrite(file, JSON.stringify(branches, null, 2) + "\n");
  return { mainBranch: branch || null };
}

/** The live thing a project makes, shown as its outcome: .board/project-previews.json ({"5": "https://apetown.space"}),
 * a sibling of project-repos.json. Only http(s) addresses count. */
export function projectPreviewUrl(
  root: string,
  ray: string,
  id: string,
): string | undefined {
  const value = read<Record<string, unknown>>(
    path.join(root, ray, ".board", "project-previews.json"),
  )?.[id];
  if (typeof value !== "string") return;
  try {
    const url = new URL(value);
    return /^https?:$/.test(url.protocol) ? url.href : undefined;
  } catch {
    return;
  }
}

function initializeProjectRepository(dir: string) {
  const repo = path.join(dir, "repo");
  mkdirSync(repo, { recursive: true });
  const commands = [
    ["init", "--quiet", "--initial-branch=main"],
    // A machine-wide core.autocrlf=true (the Git for Windows default) turned delivered LF files into CRLF on checkout:
    // the project repository keeps files byte for byte as the agent wrote them.
    ["config", "core.autocrlf", "false"],
    [
      "-c",
      "user.name=Apetown",
      "-c",
      "user.email=apetown@localhost",
      "commit",
      "--quiet",
      "--allow-empty",
      "-m",
      "Initialize project",
    ],
  ];
  for (const args of commands) {
    const result = spawnSync("git", args, {
      cwd: repo,
      encoding: "utf8",
      timeout: 5000,
    });
    if (result.status !== 0)
      throw new DeliveryError(
        result.stderr?.trim() || "Could not initialize project repository.",
        409,
      );
  }
}

export class DeliveryError extends Error {
  readonly status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

export type DeliveryProject = {
  id: string;
  /** The project's own repository folder when it is not the default <project>/repo. */
  repository?: string;
  title: string;
  expectations: string[];
  purpose?: string;
  previewSource?: string;
  createdAt: string;
};
export type Artifact = {
  id: string;
  expectation: number;
  title: string;
  createdAt: string;
} & (
  | { kind: "file"; filename: string; source: string }
  | { kind: "link"; url: string }
  | { kind: "note"; text: string }
);

function read<T>(file: string): T | undefined {
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
}
function entries(dir: string) {
  try {
    return readdirSync(dir);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }
}

export function getDeliveryProject(root: string, ray: string, id: string) {
  const project =
    DELIVERY_ID.test(id) &&
    read<DeliveryProject>(
      path.join(deliveryProjectFolder(root, ray, id), "project.json"),
    );
  if (!project) throw new DeliveryError("Project not found.", 404);
  return project;
}

export function listDeliveryProjects(root: string, ray: string) {
  return entries(deliveryStore(path.join(root, ray)))
    .filter((id) => DELIVERY_ID.test(id))
    .flatMap(
      (id) =>
        read<DeliveryProject>(
          path.join(deliveryProjectFolder(root, ray, id), "project.json"),
        ) ?? [],
    )
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}
export function boardProjects(root: string, ray: string): DeliveryProject[] {
  const rpm = parseRpm(
    readFileSync(path.join(root, ray, "GOALS.md"), "utf8"),
    ray,
  );
  return [
    ...listDeliveryProjects(root, ray),
    ...rpm.results.map((result) => ({
      id: result.id,
      title: result.title,
      expectations: [result.result].filter(Boolean),
      purpose: result.purpose,
      createdAt: "",
    })),
  ];
}
export function getBoardProject(root: string, ray: string, id: string) {
  if (DELIVERY_ID.test(id)) return getDeliveryProject(root, ray, id);
  const project =
    /^\d{1,12}$/.test(id) &&
    boardProjects(root, ray).find((result) => result.id === id);
  if (!project) throw new DeliveryError("Project not found.", 404);
  return project;
}
export function hasDeliveryProjects(root: string, ray: string) {
  const dir = deliveryStore(path.join(root, ray));
  return entries(dir).some(
    (id) =>
      (DELIVERY_ID.test(id) &&
        existsSync(path.join(dir, id, "project.json"))) ||
      (/^\d{1,12}$/.test(id) && existsSync(path.join(dir, id, "tasks"))),
  );
}

export function projectBrief(input: Record<string, unknown>) {
  const title = typeof input.title === "string" ? input.title.trim() : "";
  const expectations =
    typeof input.expectations === "string"
      ? input.expectations
          .split(/\r?\n/)
          .map((line) => line.trim())
          .filter(Boolean)
      : [];
  const purpose = typeof input.purpose === "string" ? input.purpose.trim() : "";
  if (!title || title.length > 160 || /[\r\n\0]/.test(title))
    throw new DeliveryError("Enter a project name of up to 160 characters.");
  if (
    expectations.length > 24 ||
    expectations.join("\n").length > 8000 ||
    expectations.some((line) => line.includes("\0"))
  ) {
    throw new DeliveryError(
      "Enter up to 24 expectations, one per line, using at most 8,000 characters.",
    );
  }
  if (purpose.length > 4000 || purpose.includes("\0"))
    throw new DeliveryError("Enter a purpose of up to 4,000 characters.");
  return { title, expectations, purpose };
}

export function createDeliveryProject(
  root: string,
  ray: string,
  input: Record<string, unknown>,
  repository?: string,
) {
  const { id } = input;
  if (typeof id !== "string" || !DELIVERY_ID.test(id))
    throw new DeliveryError("Invalid project ID.");
  const { title, expectations, purpose } = projectBrief(input);
  const dir = deliveryProjectFolder(root, ray, id),
    file = path.join(dir, "project.json");
  const existing = read<DeliveryProject>(file);
  if (existing) {
    if (
      existing.title === title &&
      (existing.purpose || "") === purpose &&
      JSON.stringify(existing.expectations) === JSON.stringify(expectations)
    )
      return existing;
    throw new DeliveryError("This project ID already exists.", 409);
  }
  const project: DeliveryProject = {
    id,
    title,
    expectations,
    ...(purpose ? { purpose } : {}),
    ...(repository ? { repository } : {}),
    createdAt: new Date().toISOString(),
  };
  mkdirSync(dir, { recursive: true });
  try {
    writeFileSync(
      path.join(deliveryStore(path.join(root, ray)), ".gitignore"),
      "*\n",
      { flag: "wx" },
    );
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
  }
  if (!repository && !existsSync(path.join(dir, "repo", ".git")))
    initializeProjectRepository(dir);
  atomicWrite(file, JSON.stringify(project, null, 2) + "\n");
  return project;
}

export function updateDeliveryProject(
  root: string,
  ray: string,
  id: string,
  input: Record<string, unknown>,
) {
  const existing = getDeliveryProject(root, ray, id);
  const brief = projectBrief({
    ...existing,
    expectations: existing.expectations.join("\n"),
    ...input,
  });
  const source = input.previewSource ?? existing.previewSource ?? "";
  if (typeof source !== "string")
    throw new DeliveryError("Choose an available preview.");
  const repo = projectRepository(root, ray, id);
  const available =
    source === "" ||
    source === existing.previewSource ||
    (source === "live" && !!projectPreviewSettings(root, ray, id).port) ||
    (!!repo &&
      repositoryPreviews(repo).some(
        (file) => "repo:" + file.name === source,
      )) ||
    listArtifacts(root, ray, id).some(
      (artifact) =>
        artifact.kind === "file" &&
        /\.(html|md|txt|png|jpe?g|gif|webp)$/i.test(artifact.filename) &&
        "file:" + artifact.id === source,
    );
  if (!available) throw new DeliveryError("Choose an available preview.");
  const project: DeliveryProject = {
    ...existing,
    ...brief,
    previewSource: source || undefined,
  };
  atomicWrite(
    path.join(deliveryProjectFolder(root, ray, id), "project.json"),
    JSON.stringify(project, null, 2) + "\n",
  );
  return project;
}

function artifactFolder(root: string, ray: string, id: string) {
  return path.join(deliveryProjectFolder(root, ray, id), "artifacts");
}
type PreviewSpec = ServiceSpec & { port?: number; microphone?: boolean };
export const PREVIEW_NAME = /^[a-z0-9][a-z0-9-]{0,31}$/;
export function projectPreviewFile(dir: string, name?: string) {
  if (!name) return path.join(dir, "preview.json");
  if (!PREVIEW_NAME.test(name))
    throw new DeliveryError(
      "Use 1–32 lowercase letters, digits or hyphens for a service name.",
    );
  return path.join(dir, "previews", name, "preview.json");
}
function previewSpecs(dir: string) {
  const names = entries(path.join(dir, "previews")).filter((name) =>
    PREVIEW_NAME.test(name),
  );
  return [
    projectPreviewFile(dir),
    ...names.sort().map((name) => projectPreviewFile(dir, name)),
  ].flatMap((file) => read<Partial<PreviewSpec>>(file) ?? []);
}
/** The services one project declared with serve_preview. */
export function projectPreviewSpecs(root: string, ray: string, id: string) {
  return previewSpecs(deliveryProjectFolder(root, ray, id)).filter(
    (spec) => typeof spec.name === "string" && typeof spec.command === "string",
  );
}
export function readDeliveryPreviews(workspace: string): ServiceSpec[] {
  const dir = deliveryStore(workspace);
  return entries(dir)
    .filter((id) => DELIVERY_ID.test(id) || /^\d{1,12}$/.test(id))
    .flatMap((id) => {
      return previewSpecs(path.join(dir, id)).filter(
        (spec): spec is PreviewSpec =>
          typeof spec.name === "string" && typeof spec.command === "string",
      );
    });
}
export function projectPreviewSettings(root: string, ray: string, id: string) {
  const spec = read<
    Partial<ServiceSpec> & { port?: number; microphone?: boolean }
  >(path.join(deliveryProjectFolder(root, ray, id), "preview.json"));
  const port = Number(spec?.port ?? spec?.env?.PORT);
  if (!Number.isInteger(port) || port < 1024 || port > 65535) return {};
  return { port, microphone: spec?.microphone === true };
}
export function projectPreviewAddresses(
  root: string,
  ray: string,
  id: string,
  host = "127.0.0.1",
) {
  const addresses = new Map<string, string>();
  const published = projectPreviewUrl(root, ray, id);
  if (published) {
    const url = new URL(published);
    if (["127.0.0.1", "localhost"].includes(url.hostname)) url.hostname = host;
    addresses.set(url.href, url.host);
  }
  for (const spec of previewSpecs(deliveryProjectFolder(root, ray, id))) {
    const port = Number(spec.port ?? spec.env?.PORT);
    if (!Number.isInteger(port) || port < 1024 || port > 65535) continue;
    const url = new URL("http://" + host + ":" + port + "/");
    addresses.set(url.href, spec.label || addresses.get(url.href) || url.host);
  }
  return Array.from(addresses, ([url, label]) => ({ url, label }));
}
export function listArtifacts(root: string, ray: string, id: string) {
  const dir = artifactFolder(root, ray, id);
  return entries(dir)
    .filter((name) => DELIVERY_ID.test(name))
    .flatMap(
      (name) => read<Artifact>(path.join(dir, name, "artifact.json")) ?? [],
    )
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

function artifactValue(input: unknown, max: number) {
  return typeof input === "string" &&
    input.length <= max &&
    !input.includes("\0")
    ? input.trim()
    : "";
}
function artifactLink(value: string) {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new DeliveryError("Use a complete HTTP or HTTPS link.");
  }
  if (
    !["http:", "https:"].includes(url.protocol) ||
    url.username ||
    url.password
  ) {
    throw new DeliveryError(
      "Use an HTTP or HTTPS link without embedded credentials.",
    );
  }
  return url.href;
}

export function publishArtifact(
  root: string,
  ray: string,
  projectId: string,
  checkout: string,
  input: Record<string, unknown>,
) {
  const project = getBoardProject(root, ray, projectId);
  const { kind, expectation: slot } = input;
  const expectation =
    typeof slot === "number" || (typeof slot === "string" && /^\d+$/.test(slot))
      ? Number(slot)
      : NaN;
  const title = artifactValue(input.title, 160),
    value = artifactValue(input.value, input.kind === "note" ? 200_000 : 16000);
  if (
    !Number.isInteger(expectation) ||
    expectation < 1 ||
    expectation > Math.max(1, project.expectations.length)
  ) {
    throw new DeliveryError(
      "Choose an expectation by its number in this project.",
    );
  }
  if (!title || !value)
    throw new DeliveryError("Provide a title and artifact value.");
  const existing = listArtifacts(root, ray, projectId);
  if (existing.length >= 120)
    throw new DeliveryError("This project already has 120 artifacts.");
  const id = randomUUID(),
    base = { id, expectation, title, createdAt: new Date().toISOString() };
  let artifact: Artifact;
  let source: string | undefined;
  if (kind === "link") artifact = { ...base, kind, url: artifactLink(value) };
  else if (kind === "note") artifact = { ...base, kind, text: value };
  else if (kind === "file") {
    const rel = value.replace(/\\/g, "/");
    source = safeUnder(checkout, rel) ?? undefined;
    const privatePath = rel
      .split("/")
      .some((part) => part.startsWith(".env") || part === ".board");
    const screenshot = /^\.board\/scratch\/shots\/[\w.-]+\.png$/.test(rel);
    if ((privatePath && !screenshot) || !source || !statSync(source).isFile()) {
      throw new DeliveryError("Use a file inside this project's checkout.");
    }
    if (statSync(source).size > 25 * 1024 * 1024)
      throw new DeliveryError("File artifacts are limited to 25 MB.");
    artifact = { ...base, kind, source: rel, filename: path.basename(source) };
  } else throw new DeliveryError("Choose a file, link, or note.");
  const dir = path.join(artifactFolder(root, ray, projectId), id);
  mkdirSync(dir, { recursive: true });
  try {
    if (source) copyFileSync(source, path.join(dir, "content"));
    atomicWrite(
      path.join(dir, "artifact.json"),
      JSON.stringify(artifact, null, 2) + "\n",
    );
  } catch (error) {
    rmSync(dir, { recursive: true, force: true });
    throw error;
  }
  return artifact;
}

const previewTypes: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".txt": "text/plain; charset=utf-8",
  ".md": "text/plain; charset=utf-8",
  ".markdown": "text/plain; charset=utf-8",
  ".csv": "text/plain; charset=utf-8",
};
const webTypes: Record<string, string> = {
  ...previewTypes,
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".svg": "image/svg+xml",
  ".json": "application/json",
  ".woff2": "font/woff2",
  ".mp3": "audio/mpeg",
};
/** Owner 22 Dec: seeds' LaunchSeeds.pptx answered 404 through the preview, so its agent started a service only to offer
 * the download. Committed files of these types download from the preview address; dot folders stay closed. */
const downloadTypes: Record<string, string> = {
  ".pptx":
    "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  ".docx":
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ".odp": "application/vnd.oasis.opendocument.presentation",
  ".odt": "application/vnd.oasis.opendocument.text",
  ".ods": "application/vnd.oasis.opendocument.spreadsheet",
  ".zip": "application/zip",
  ".pdf": "application/pdf",
  ".epub": "application/epub+zip",
};
const committed = (file: string) =>
  spawnSync("git", ["ls-files", "--error-unmatch", "--", path.basename(file)], {
    cwd: path.dirname(file),
    timeout: 5000,
  }).status === 0;
const previewPolicy =
  "sandbox allow-scripts; default-src 'none'; script-src 'unsafe-inline' 'self'; style-src 'unsafe-inline' 'self'; img-src 'self' data:; font-src 'self'; media-src 'self'; base-uri 'none'; form-action 'none'";
/** The project's outcome page (owner 6 Dec): .apetown/index.html in its repository, kept up to date by its agent; until
 * it exists the board serves a starter in its place (outcome-starter.ts). It may embed the live site and screenshots,
 * so it may frame and show web addresses. The board frames it as its own origin, so a site that allows only the board
 * as its parent still loads inside it. Its own inline scripts run (owner 7 Dec, later: it shows the project's live
 * status, read on load from the board's status endpoint, project-status.ts); scripts from elsewhere never load, and it
 * may connect only to the board, the npm registry and the GitHub API (live facts on load, owner 8 Dec). */
export const OUTCOME_PAGE = ".apetown/index.html";
export const OUTCOME_POLICY =
  "default-src 'none'; script-src 'unsafe-inline' 'self'; connect-src 'self' https://registry.npmjs.org https://api.github.com; style-src 'unsafe-inline' 'self'; img-src 'self' data: http: https:; " +
  "frame-src http: https:; font-src 'self'; media-src 'self' http: https:; base-uri 'none'; form-action 'none'";

export function repositoryPreviews(repo: string, published: string[] = []) {
  const documents = (dir: string, recursive: boolean): string[] => {
    let children;
    try {
      children = readdirSync(path.join(repo, dir), { withFileTypes: true });
    } catch {
      return [];
    }
    return children
      .sort((a, b) => a.name.localeCompare(b.name))
      .flatMap((entry) => {
        if (entry.name.startsWith(".") || entry.name === "node_modules")
          return [];
        const relative = dir ? dir + "/" + entry.name : entry.name;
        if (recursive && entry.isDirectory()) return documents(relative, true);
        return entry.isFile() && /\.(md|markdown|txt|csv)$/i.test(entry.name)
          ? [relative]
          : [];
      });
  };
  // 6 Dec: the project list is polled every 2 s and the JS realpath walk (an lstat per path part, twice per name)
  // was half its time: the native realpath, the repository resolved once. Windows paths compare without case, as the
  // JS walk kept the asked-for spelling.
  let realRepo: string;
  try {
    realRepo = realpathSync.native(repo);
  } catch {
    return [];
  }
  const same = (a: string, b: string) =>
    process.platform === "win32"
      ? a.toLowerCase() === b.toLowerCase()
      : a === b;
  const nested = ["docs", "chapters"].flatMap((dir) => {
    const folder = safeUnder(repo, dir);
    return folder && same(realpathSync.native(folder), path.join(realRepo, dir))
      ? documents(dir, true)
      : [];
  });
  return [
    ...new Set([
      OUTCOME_PAGE,
      "index.html",
      "public/index.html",
      "README.md",
      "README.txt",
      ...published,
      ...documents("", false),
      ...nested,
    ]),
  ].flatMap((name) => {
    if (
      !isPreviewPath(name) ||
      (!Object.hasOwn(previewTypes, path.extname(name).toLowerCase()) &&
        !/\.html$/i.test(name))
    )
      return [];
    const file = safeUnder(repo, name);
    return file &&
      same(realpathSync.native(file), path.join(realRepo, name)) &&
      statSync(file).isFile()
      ? [
          {
            name,
            version: String(statSync(file).mtimeMs),
            mtime: Math.round(statSync(file).mtimeMs),
            size: statSync(file).size,
          },
        ]
      : [];
  });
}

export function selectProjectPreview(
  project: DeliveryProject,
  artifacts: Artifact[],
  files: { name: string }[],
  port?: number,
  url?: string,
) {
  const published = [...artifacts]
    .reverse()
    .flatMap((item) =>
      item.kind === "file" &&
      /\.(html|md|txt|png|jpe?g|gif|webp)$/i.test(item.filename)
        ? [item]
        : [],
    );
  // The outcome is the project's own summary page first, then its live site, then its files (README last resort).
  const outcome = files.some((file) => file.name === OUTCOME_PAGE)
    ? [{ key: "repo:" + OUTCOME_PAGE, description: "Outcome page" }]
    : [];
  const options = [
    ...outcome,
    ...(url
      ? [{ key: "live", description: "Live site " + url }]
      : port
        ? [{ key: "live", description: "Live service on port " + port }]
        : []),
    ...published.map((item) => ({
      key: "file:" + item.id,
      description:
        (files.some((file) => file.name === item.source)
          ? "Repository file "
          : "Published file ") + item.source,
    })),
    ...files
      .filter(
        (file) =>
          file.name !== OUTCOME_PAGE &&
          !published.some((item) => item.source === file.name),
      )
      .map((file) => ({
        key: "repo:" + file.name,
        description: "Repository file " + file.name,
      })),
  ];
  return (
    options.find((option) => option.key === project.previewSource) ?? options[0]
  );
}

function isPreviewPath(relativePath: string) {
  // Dot folders stay closed except .apetown, where the outcome page and its images live.
  const parts = relativePath.split("/"),
    rest = parts[0] === ".apetown" && parts.length > 1 ? parts.slice(1) : parts;
  return (
    rest.every(
      (part) => part && !part.startsWith(".") && part !== "node_modules",
    ) && !relativePath.includes("\\")
  );
}

/** Resolve a Result path without following symlinks. Existing project files remain a read-only fallback. */
export function privateResultPath(
  root: string,
  ray: string,
  id: string,
  relativePath: string,
  create = false,
) {
  getBoardProject(root, ray, id);
  if (!relativePath.startsWith(".apetown/") || !isPreviewPath(relativePath))
    return;
  let current = realpathSync(path.join(root, ray));
  const parts = [
    ".apetown",
    "results",
    id,
    ...relativePath.split("/").slice(1),
  ];
  for (const [i, part] of parts.entries()) {
    current = path.join(current, part);
    const last = i === parts.length - 1;
    const st = lstatSync(current, { throwIfNoEntry: false });
    if (st && (last ? !st.isFile() : !st.isDirectory())) {
      if (create)
        throw new DeliveryError(
          "Result files must be real files within the workspace repository.",
        );
      return;
    }
    if (!st) {
      if (!create) return;
      if (!last) mkdirSync(current);
    }
  }
  return current;
}

export function repositoryPreviewFile(
  root: string,
  ray: string,
  id: string,
  relativePath: string,
) {
  if (!isPreviewPath(relativePath)) return;
  const own = privateResultPath(root, ray, id, relativePath);
  if (own) return own;
  const repo = projectCodeRepository(root, ray, id);
  const candidate = repo && safeUnder(repo, relativePath);
  if (
    candidate &&
    realpathSync(candidate) === path.join(realpathSync(repo!), relativePath) &&
    statSync(candidate).isFile()
  )
    return candidate;
}

export function openRepositoryPreview(
  root: string,
  ray: string,
  id: string,
  relativePath: string,
  range?: string | null,
) {
  getBoardProject(root, ray, id);
  const tsx =
    relativePath.startsWith(".apetown/") && /\.tsx$/i.test(relativePath);
  const ext = path.extname(relativePath).toLowerCase(),
    download = !tsx && !webTypes[ext] ? downloadTypes[ext] : undefined;
  const type = tsx
    ? "text/javascript; charset=utf-8"
    : (webTypes[ext] ?? download);
  const file = type && repositoryPreviewFile(root, ray, id, relativePath);
  if (
    !file ||
    !statSync(file).isFile() ||
    statSync(file).size > 25 * 1024 * 1024 ||
    (download && !committed(file))
  )
    throw new DeliveryError("Preview file not found.", 404);
  if (download)
    return new Response(readFileSync(file) as Buffer<ArrayBuffer>, {
      headers: {
        "Content-Type": download,
        "Content-Disposition":
          "attachment; filename*=UTF-8''" +
          encodeURIComponent(path.basename(file)),
        "Content-Security-Policy": "default-src 'none'; sandbox",
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, no-store",
      },
    });
  // Safari plays a sound only from a server that answers with the part it asked for.
  const asked = ext === ".mp3" && /^bytes=([0-9]+)-([0-9]*)$/.exec(range ?? "");
  if (asked) {
    const all = readFileSync(file),
      from = Number(asked[1]),
      to = Math.min(all.length - 1, asked[2] ? Number(asked[2]) : Infinity);
    const headers = {
      "Content-Type": type!,
      "Accept-Ranges": "bytes",
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, no-store",
    };
    if (from > to)
      return new Response(null, {
        status: 416,
        headers: { ...headers, "Content-Range": "bytes */" + all.length },
      });
    return new Response(all.subarray(from, to + 1) as Buffer<ArrayBuffer>, {
      status: 206,
      headers: {
        ...headers,
        "Content-Range": "bytes " + from + "-" + to + "/" + all.length,
      },
    });
  }
  let body: string | Buffer;
  if (tsx) {
    try {
      body = compileResultModule(readFileSync(file, "utf8"));
    } catch (error) {
      throw new DeliveryError(
        "Could not compile the Result JSX: " + (error as Error).message,
        422,
      );
    }
  } else body = readFileSync(file);
  return new Response(body as string | Buffer<ArrayBuffer>, {
    headers: {
      "Content-Type": type!,
      "Content-Security-Policy": relativePath.startsWith(".apetown/")
        ? OUTCOME_POLICY
        : previewPolicy,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, no-store",
    },
  });
}

export function storedArtifact(
  root: string,
  ray: string,
  projectId: string,
  id: string,
) {
  getBoardProject(root, ray, projectId);
  if (!DELIVERY_ID.test(id))
    throw new DeliveryError("Artifact not found.", 404);
  const dir = path.join(artifactFolder(root, ray, projectId), id);
  const metadata = path.join(dir, "artifact.json");
  const artifact = read<Artifact>(metadata);
  if (!artifact) throw new DeliveryError("Artifact not found.", 404);
  return { artifact, metadata, file: path.join(dir, "content") };
}

export function openArtifact(
  root: string,
  ray: string,
  projectId: string,
  id: string,
) {
  const { artifact, file } = storedArtifact(root, ray, projectId, id);
  if (artifact?.kind !== "file")
    throw new DeliveryError("File artifact not found.", 404);
  const content = readFileSync(file);
  const ext = path.extname(artifact.filename).toLowerCase();
  const type = ext === ".html" ? webTypes[ext] : previewTypes[ext];
  const filename = encodeURIComponent(artifact.filename).replace(
    /['()]/g,
    (char) => "%" + char.charCodeAt(0).toString(16),
  );
  return new Response(content, {
    headers: {
      "Content-Type": type ?? "application/octet-stream",
      "Content-Disposition":
        (type ? "inline" : "attachment") + "; filename*=UTF-8''" + filename,
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy":
        ext === ".html" ? previewPolicy : "default-src 'none'; sandbox",
      "Cache-Control": "private, no-store",
    },
  });
}

export function deliveryContext(root: string, ray: string, id: string) {
  const project = getBoardProject(root, ray, id);
  const { vision, purpose } = parseRpm(
    readFileSync(path.join(root, ray, "GOALS.md"), "utf8"),
    ray,
  );
  const board = boardProjects(root, ray).map(
    (p) => "- " + p.title + " (" + p.id + ")",
  );
  const artifacts = listArtifacts(root, ray, id);
  const deliveries = [
    "Status page: workspace repository .apetown/results/" +
      id +
      "/index.tsx (the project repository Result is a legacy fallback)",
    ...projectPreviewAddresses(root, ray, id).map(
      (service) => "App service " + service.label + ": " + service.url,
    ),
    ...artifacts.map(
      (a) =>
        `Published for expectation ${a.expectation}: ${a.title} (${a.kind === "file" ? a.source : a.kind === "link" ? a.url : "note"})`,
    ),
  ];
  return [
    `## Workspace board\nWorkspace: ${ray}\nVision: ${vision}\nPurpose: ${purpose}\nProjects:\n${board.join("\n")}`,
    `## Your project\n${project.title}${project.purpose ? "\n\nPurpose, in the owner's words: " + project.purpose : ""}\n\nExpectations:\n${project.expectations.map((text, i) => `${i + 1}. ${text}`).join("\n")}`,
    "## Project status and artifacts\n" + deliveries.join("\n"),
  ].join("\n\n");
}
