// A test started from an agent's chat inherits the running board's settings, which name the real workspaces folder:
// on 26 Dec that left three test workspaces there. Programs a test starts get the environment without them.
export function cleanEnv() {
  return Object.fromEntries(
    Object.entries(process.env).filter(
      ([name]) =>
        !name.startsWith("APETOWN_") &&
        !["RAYS_ROOT", "RAY_BOARD_PORT"].includes(name),
    ),
  );
}
