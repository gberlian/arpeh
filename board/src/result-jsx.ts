import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

export const OUTCOME_MODULE = ".apetown/index.tsx";
export const STARTER_RESULT_JSX = readFileSync(new URL("./templates/result.tsx", import.meta.url), "utf8");
const require = createRequire(import.meta.url);

export function compileResultModule(text: string) {
  // The installer loads the board's project helpers before it installs board dependencies.
  const { transform }: typeof import("sucrase") = require("sucrase");
  return transform(text, {
    transforms:["typescript", "jsx"],
    jsxRuntime:"classic",
    jsxPragma:"h",
    jsxFragmentPragma:"Fragment",
    production:true,
    keepUnusedImports:true,
  }).code;
}
