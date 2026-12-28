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
  // Reserved networks that are never read from, the addresses that test them, and two MCP library names.
  if (file === "board/src/app-description.ts")
    text = text.replace(
      /"(?:0[.]0[.]0[.]0|10[.]0[.]0[.]0|100[.]64[.]0[.]0|127[.]0[.]0[.]0|169[.]254[.]0[.]0|172[.]16[.]0[.]0|192[.]0[.]0[.]0|192[.]0[.]2[.]0|192[.]168[.]0[.]0|198[.]18[.]0[.]0|198[.]51[.]100[.]0|203[.]0[.]113[.]0|224[.]0[.]0[.]0|240[.]0[.]0[.]0)"(?=, [0-9]+])/g,
      "",
    );
  if (file === "board/src/connected-apps.test.ts")
    text = text.replace(
      /"(?:10[.]1[.]2[.]3|100[.]100[.]1[.]1|169[.]254[.]169[.]254|192[.]168[.]1[.]1|1[.]1[.]1[.]1)"/g,
      "",
    );
  if (
    [
      "board/src/connected-apps.test.ts",
      "board/src/connected-apps.browser.test.ts",
    ].includes(file)
  )
    text = text.replace(
      /(?<![A-Za-z0-9])discover(?:AuthorizationServer|OAuthProtectedResource)Metadata(?![A-Za-z0-9])/g,
      "",
    );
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
