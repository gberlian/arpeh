import { fileURLToPath } from "node:url";

const entries = [
  "workspace",
  "navigation",
  "home",
  "document",
  "decision-inbox",
  "connect",
] as const;
export type ClientEntry = (typeof entries)[number];
export const clientPrefix = "/board/client/";

export function clientEntry(entry: ClientEntry, data: object): string {
  const json = JSON.stringify(data).replace(/</g, "\\u003c");
  return `<script type="application/json" id="board-page-data">${json}</script><script type="module" src="${clientPrefix}${entry}.js"></script>`;
}

/** Build once per server start. HTML carries only the data needed by the browser entry. */
export async function buildBoardClients(): Promise<ReadonlyMap<string, Blob>> {
  const result = await Bun.build({
    entrypoints: entries.map((entry) =>
      fileURLToPath(new URL(`./client/${entry}.client.tsx`, import.meta.url)),
    ),
    naming: "[name].js",
    target: "browser",
    format: "esm",
    minify: true,
    tsconfig: fileURLToPath(
      new URL("../tsconfig.client.json", import.meta.url),
    ),
  });
  if (!result.success)
    throw Error(
      "Could not build board browser modules:\n" + result.logs.join("\n"),
    );
  const bundles = new Map(
    result.outputs.map((file) => [
      clientPrefix +
        file.path
          .split(/[\\/]/)
          .pop()!
          .replace(/\.client\.js$/, ".js"),
      file,
    ]),
  );
  for (const entry of entries)
    if (!bundles.has(clientPrefix + entry + ".js"))
      throw Error(`Missing browser bundle: ${entry}`);
  // highlight.js for the file explorer, loaded by the browser only when the explorer shows a file.
  const highlight = await Bun.build({
    entrypoints: [Bun.resolveSync("highlight.js/lib/common", import.meta.dir)],
    target: "browser",
    format: "esm",
    minify: true,
  });
  if (!highlight.success || !highlight.outputs[0])
    throw Error("Could not build highlight.js:\n" + highlight.logs.join("\n"));
  bundles.set("/board/vendor/highlight.js", highlight.outputs[0]);
  return bundles;
}
