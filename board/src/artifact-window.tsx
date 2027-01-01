/** @jsxImportSource tradjs/client */
import { renderToString } from "tradjs/server";
import { boardTask } from "./board-tasks.ts";
import { branchPage } from "./project-items.ts";
import { privateResultPath } from "./delivery-projects.ts";

/** Keep the execution URL stable: installed pages read their IDs from location
 * and fetch relative to it. Only the surrounding, shareable URL follows renames. */
export function artifactWindow(
  root: string,
  ray: string,
  project: string,
  card: string,
) {
  try {
    const task = boardTask(root, ray, project, card);
    if (!task.target || task.target === "artifact") {
      const kind = privateResultPath(root, ray, project, branchPage(card))
        ? "branches"
        : "branch-history";
      const title = task.name || task.text;
      const src = `/api/rays/${ray}/projects/${project}/preview/.apetown/${kind}/${card}/index.html`;
      return new Response(
        "<!doctype html>" +
          renderToString(
            <html>
              <head>
                <meta
                  name="viewport"
                  content="width=device-width,initial-scale=1"
                />
                <title>{title}</title>
                <link rel="icon" href="data:," />
                <style>
                  {
                    "body{margin:0}iframe{display:block;border:0;width:100%;height:100dvh}"
                  }
                </style>
              </head>
              <body>
                <iframe title={title} src={src} />
              </body>
            </html>,
          ),
        {
          headers: {
            "content-type": "text/html; charset=utf-8",
            "cache-control": "private, no-store",
            "x-board-standalone": "artifact",
            "content-security-policy":
              "default-src 'none'; frame-src 'self'; img-src data:; style-src 'unsafe-inline'",
          },
        },
      );
    }
  } catch {
    /* Missing, deleted or archived branch. */
  }
  return new Response("Artifact not found.", { status: 404 });
}
