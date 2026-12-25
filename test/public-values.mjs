// Remove only recognized public literals from the shape checks, never from the deny list.
import { readFileSync } from "node:fs";
const input = readFileSync(0, "utf8");
function publicValues(file, text) {
  const fixture = /\.test\.ts$/.test(file);
  if (file === "board/bun.lock")
    text = text.replace(/"sha512-[\w+/]{86}=="/g, "");
  if (["board/bun.lock", "board/package.json"].includes(file))
    text = text.replace(/github:gberlian\/bgrun#[a-f0-9]{40}(?=")/g, "");
  if (file === "board/src/client/workspace-legacy.tsx")
    text = text.replace(/\brefreshWorkspace(?:ConnectionControls)\b/g, "");
  if (fixture)
    text = text.replace(/\bM9QDwADhgGAWjR9aw(?:AAAABJRU5ErkJggg)==/g, "");
  if (fixture || file.endsWith("/SKILL.md"))
    text = text.replace(
      /[\w.+-]+@(?:relay\.)?example\.(?:org|com|test)(?![\w.-])/g,
      "",
    );
  if (fixture)
    text = text.replace(/\b(?:192\.0\.2\.1|192\.168\.1\.2|10\.0\.0\.1)\b/g, "");
  return text
    .replace(/\bgit@(?:github|gitlab)\.com(?=[:/])/g, "")
    .replace(/(?<![\d.])127\.0\.0\.1(?!\d)/g, "");
}
if (process.argv[2] === "files") {
  const files = JSON.parse(input);
  process.stdout.write(
    JSON.stringify(
      files.map((name) =>
        publicValues(name.replaceAll("\\", "/"), readFileSync(name, "utf8")),
      ),
    ),
  );
} else
  for (const row of input.split("\n")) {
    const m = /^\.\/(.+?):(\d+):(.*)$/.exec(row);
    console.log(m ? `./${m[1]}:${m[2]}:${publicValues(m[1], m[3])}` : row);
  }
