import { existsSync } from "node:fs";
import { join } from "node:path";
import { DELIVERY_ID, projectCodeRepository } from "./delivery-projects";
import { gitQueued } from "./git-queue";
import { parseUnifiedDiff, renderDiffHtml } from "./diff-view";

/** The file under a history entry, never a working copy path or a Git pattern. */
export async function historyDiff(
  url: URL,
  root: string,
  memberWorkspace?: string,
) {
  const q = url.searchParams,
    ray = q.get("ray") || "",
    project = q.get("project"),
    hash = q.get("hash") || "",
    file = q.get("file") || "";
  if (
    !/^[a-z0-9][a-z0-9-]{0,63}$/.test(ray) ||
    !/^[a-f0-9]{6,40}$/.test(hash) ||
    !file ||
    file.includes("\0") ||
    file.split("/").some((s) => !s || s === "." || s === "..")
  )
    return new Response("Invalid file or commit.", { status: 400 });
  if (memberWorkspace !== undefined && (!project || ray !== memberWorkspace))
    return new Response("Not found.", { status: 404 });
  const dir =
    project && DELIVERY_ID.test(project)
      ? projectCodeRepository(root, ray, project)
      : !project && q.get("repo") === ray
        ? join(root, ray)
        : undefined;
  if (!dir || !existsSync(join(dir, ".git")))
    return new Response("Repository not found.", { status: 404 });
  const preview = q.get("preview") === "1";
  const result = await gitQueued(
    dir,
    [
      "show",
      "--no-ext-diff",
      "--no-textconv",
      "--diff-merges=first-parent",
      "--no-renames",
      "--format=",
      "--patch",
      "--no-color",
      "-U3",
      hash + "^{commit}",
      "--",
      ":(top,literal)" + file,
    ],
    { maxBuffer: 8_000_000 },
  );
  if (result.status || !result.stdout)
    return new Response("File diff unavailable. Open the commit for details.", {
      status: 404,
    });
  const headers = { "cache-control": "no-store" };
  if (preview) {
    const lines = result.stdout.split("\n", 202);
    // The filename is already in the preview header. Retain binary and mode changes.
    const start = lines.findIndex((l) => l.startsWith("@@"));
    const patch = lines
      .slice(start < 0 ? 1 : start, 201)
      .join("\n")
      .trimEnd();
    return Response.json(
      {
        patch: patch.slice(0, 24000),
        more: lines.length > 201 || patch.length > 24000,
      },
      { headers },
    );
  }
  const html = renderDiffHtml({
    title: file,
    meta: [hash.slice(0, 9)],
    files: parseUnifiedDiff(result.stdout),
    raw: result.stdout,
    embedded: q.get("embed") === "1",
  });
  return new Response(html, {
    headers: { ...headers, "content-type": "text/html; charset=utf-8" },
  });
}
