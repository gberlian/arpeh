/** Owner 20 Dec: folders that hold installed dependencies or build output, never a project's own work. A merge does not
 * bring them into a project's main branch, and the links under a reply never point into them. */
const DEPENDENCIES = new Set(["node_modules", "bower_components", "jspm_packages", "__pycache__", "venv", ".venv", "Pods", ".gradle", ".dart_tool",
  ".next", ".nuxt", ".svelte-kit", ".turbo", ".parcel-cache", "DerivedData"]);
const BUILD_OUTPUT = new Set(["dist", "build", "out", "target", "coverage"]);

/** The dependency or build folder a file lies in, up to that folder: "node_modules", "android/app/build". */
export function generatedDir(file: string): string | undefined {
  const parts = file.split("/");
  const i = parts.slice(0, -1).findIndex(p => DEPENDENCIES.has(p) || BUILD_OUTPUT.has(p));
  return i < 0 ? undefined : parts.slice(0, i + 1).join("/");
}

/** Build output (dist, build, ...) a project may deliberately keep in git, unlike installed dependencies. */
export const isBuildOutput = (dir: string) => BUILD_OUTPUT.has(dir.split("/").pop() ?? "");

/** Whether a file lies in a hidden folder (.git, .github, ...) or in dependency or build output. */
export function outsideOwnFiles(file: string) {
  return file.split("/").slice(0, -1).some(p => p.startsWith(".")) || !!generatedDir(file);
}
