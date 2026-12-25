/** Owner 25 Dec: a requirement's check shows its action and its expected result on the card. A test file, a test runner
 * (even with a name filter) or a script file hides both, so it is refused when a check is saved. Only a requirement that
 * is itself about the tests passing may run the whole suite. */
import { readFileSync, statSync } from "node:fs";
import path from "node:path";

type Command = { words: string[]; stdin?: string };
type Found = { kind: "runner" | "filtered" | "file" | "wrapper"; what: string };

const SHELLS = new Set(["sh", "bash", "zsh", "dash", "ksh"]);
const JS = new Set(["bun", "node", "deno", "tsx", "ts-node"]);
const PACKAGE = new Set(["npm", "pnpm", "yarn"]);
const EXEC = new Set(["npx", "bunx", "pnpx", "uvx"]);
const RUNNERS = new Set([
  "vitest",
  "jest",
  "pytest",
  "py.test",
  "mocha",
  "ava",
  "rspec",
  "phpunit",
  "ctest",
  "nosetests",
]);
/** Tools that run tests only with a test subcommand. */
const WITH_TEST = new Set([
  "cargo",
  "go",
  "dotnet",
  "swift",
  "mix",
  "gradle",
  "gradlew",
  "mvn",
  "make",
  "just",
  "playwright",
  "cypress",
  "xcodebuild",
  "poetry",
  "uv",
]);
/** Programs that start the command named in their arguments. */
const PREFIX = new Set([
  "env",
  "timeout",
  "gtimeout",
  "nice",
  "nohup",
  "time",
  "exec",
  "command",
  "builtin",
  "sudo",
  "doas",
  "xargs",
  "find",
  "docker",
  "podman",
  "parallel",
  "caffeinate",
  "watch",
  "stdbuf",
  "setsid",
]);
const KEYWORDS = new Set([
  "if",
  "then",
  "else",
  "elif",
  "while",
  "until",
  "do",
  "!",
  "{",
  "}",
]);
const FILTER =
  /^(-t|-k|-g|--grep|--filter|--test-name-pattern|--testNamePattern|--test-only|--only)(=|$)/;
const CODE = /\.([cm]?[jt]sx?|py|rb|go|sh|bash|zsh|ps1)$/;
const SHELL_FILE = /\.(sh|bash|zsh|ps1)$/;
const TEST_FILE =
  /(^|\/)([^/]*[._-](test|spec)\.[cm]?[jt]sx?|test_[^/]*\.py|[^/]*_test\.(py|go))$|(^|\/)(tests?|__tests__|specs?|e2e)\/(.*\/)?[^/]+\.([cm]?[jt]sx?|py|rb|go)$/;
const CHECK_FILE =
  /(^|[._-])(checks?|verify|validate|smoke|assert|tests?)([._-]|$)/i;
const CHECK_SCRIPT =
  /(^|[:._-])(checks?|verify|validate|smoke|tests?|e2e)([:._-]|$)/i;
/** Inline code that starts a process, and what in it means a test run. */
const STARTS =
  /child_process|\bBun\.(spawn|\$)|\bspawn(Sync)?\s*\(|\bexec(File)?(Sync)?\s*\(|\$`|\bsubprocess\b|os\.(system|popen)/;
const RUNS_TESTS =
  /\b(bun|npm|pnpm|yarn|deno|cargo|go)\b["'`,\s]+(run["'`,\s]+)?test\b|\b(vitest|jest|pytest|mocha)\b|--test\b|[._-](test|spec)\.[cm]?[jt]sx?\b/;
const IMPORTS_TESTS =
  /(from|import|require)\s*\(?\s*["'`]([^"'`]*[._-](test|spec)(\.[cm]?[jt]sx?)?|bun:test|node:test|vitest)["'`]/;
const FILE_RUNS_TESTS =
  /(spawn(Sync)?|exec(File)?(Sync)?|\$|run|system|popen|call)\s*[(`]\s*\[?\s*["'`]?\s*(bun|npm|pnpm|yarn|deno)\b["'`,\s\[]+(run["'`,\s]+)?test\b/;

/** Splits a bash command into its simple commands, following quotes, substitutions and here-documents. */
export function shellCommands(source: string): Command[] {
  const out: Command[] = [];
  let words: string[] = [],
    word = "",
    open = false;
  const heredocs: { end: string; owner: Command }[] = [];
  let current: Command = { words };
  const endWord = () => {
    if (open) words.push(word);
    word = "";
    open = false;
  };
  const endCommand = () => {
    endWord();
    if (words.length) out.push(current);
    words = [];
    current = { words };
  };
  /** The text up to the bracket that closes one opened just before `from`. */
  const closing = (from: number) => {
    let depth = 1,
      quote = "";
    for (let i = from; i < source.length; i++) {
      const c = source[i]!;
      if (c === "\\" && quote !== "'") {
        i++;
        continue;
      }
      if (quote) {
        if (c === quote) quote = "";
        continue;
      }
      if (c === "'" || c === '"') quote = c;
      else if (c === "(") depth++;
      else if (c === ")" && --depth === 0) return i;
    }
    return source.length;
  };
  /** A substitution at i: its commands are added, and the index of its last character is returned. */
  const substitution = (i: number) => {
    if (source[i] === "`") {
      let end = i + 1;
      while (end < source.length && source[end] !== "`")
        end += source[end] === "\\" ? 2 : 1;
      out.push(...shellCommands(source.slice(i + 1, end)));
      return end;
    }
    const end = closing(i + 2);
    if (source[i + 2] !== "(")
      out.push(...shellCommands(source.slice(i + 2, end)));
    return end;
  };
  for (let i = 0; i < source.length; i++) {
    const c = source[i]!,
      next = source[i + 1];
    if (c === "\\") {
      if (next !== "\n") {
        word += next ?? "";
        open = true;
      }
      i++;
    } else if (c === "'") {
      const end = source.indexOf("'", i + 1),
        stop = end < 0 ? source.length : end;
      word += source.slice(i + 1, stop);
      open = true;
      i = stop;
    } else if (c === '"') {
      open = true;
      for (i++; i < source.length && source[i] !== '"'; i++) {
        if (source[i] === "\\" && /["\\$`\n]/.test(source[i + 1] ?? ""))
          word += source[++i];
        else if (
          source[i] === "`" ||
          (source[i] === "$" && source[i + 1] === "(")
        )
          i = substitution(i);
        else word += source[i];
      }
    } else if (
      c === "`" ||
      ((c === "$" || c === "<" || c === ">") && next === "(")
    ) {
      i = substitution(i);
      open = true;
    } else if (c === "<" && next === "<" && source[i + 2] !== "<") {
      const m = /^<<-?\s*(['"]?)([\w-]+)\1/.exec(source.slice(i));
      endWord();
      if (m) {
        heredocs.push({ end: m[2]!, owner: current });
        i += m[0].length - 1;
      }
    } else if (c === "&" && (source[i - 1] === ">" || next === ">")) {
      word += c;
      open = true;
    } else if (c === "#" && !open) {
      while (i + 1 < source.length && source[i + 1] !== "\n") i++;
    } else if (c === "\n") {
      endCommand();
      for (const doc of heredocs.splice(0)) {
        const lines: string[] = [];
        while (i < source.length) {
          let end = source.indexOf("\n", i + 1);
          if (end < 0) end = source.length;
          const line = source.slice(i + 1, end);
          i = end;
          if (line.trim() === doc.end) break;
          lines.push(line);
        }
        doc.owner.stdin = lines.join("\n");
        if (i < source.length) i--;
        if (source[i + 1] === "\n") i++;
      }
    } else if (/\s/.test(c)) endWord();
    else if (c === ";" || c === "|" || c === "&" || c === "(" || c === ")")
      endCommand();
    else {
      word += c;
      open = true;
    }
  }
  endCommand();
  return out;
}

const base = (word: string) => word.split("/").at(-1)!;
const known = (word: string) => {
  const name = base(word);
  return (
    SHELLS.has(name) ||
    JS.has(name) ||
    PACKAGE.has(name) ||
    EXEC.has(name) ||
    RUNNERS.has(name) ||
    WITH_TEST.has(name) ||
    PREFIX.has(name) ||
    /^python[\d.]*$/.test(name) ||
    SHELL_FILE.test(name)
  );
};

function readSmall(file: string) {
  try {
    return statSync(file).size < 400_000 ? readFileSync(file, "utf8") : "";
  } catch {
    return "";
  }
}

function inCode(code: string): Found | undefined {
  if (IMPORTS_TESTS.test(code))
    return { kind: "file", what: "inline code that loads a test file" };
  if (STARTS.test(code) && RUNS_TESTS.test(code))
    return { kind: "wrapper", what: "inline code that starts a test run" };
}

/** A file given to an interpreter: the project's own command line is fine, a test or a script that does the checking is not. */
function inFile(file: string, cwd: string): Found | undefined {
  if (TEST_FILE.test(file))
    return { kind: "file", what: "the test file " + file };
  if (!CODE.test(file)) return;
  if (SHELL_FILE.test(file) || CHECK_FILE.test(base(file).replace(CODE, "")))
    return { kind: "wrapper", what: "the script file " + file };
  const text = readSmall(path.resolve(cwd, file));
  if (IMPORTS_TESTS.test(text) || FILE_RUNS_TESTS.test(text))
    return { kind: "wrapper", what: file + ", which runs tests" };
}

/** A type-check or a linter shows its result by itself; its package script hides nothing. */
const CHECKERS = new Set([
  "tsc",
  "eslint",
  "biome",
  "oxlint",
  "prettier",
  "ruff",
  "mypy",
  "pyright",
]);
const onlyTypeChecks = (body: string) =>
  shellCommands(body).every(
    ({ words }) =>
      words[0] === "cd" || words.some((word) => CHECKERS.has(base(word))),
  );

function inPackageScript(
  name: string,
  cwd: string,
  depth: number,
): Found | undefined {
  let body: unknown;
  try {
    body = JSON.parse(readSmall(path.join(cwd, "package.json")))?.scripts?.[
      name
    ];
  } catch {}
  if (/^test([:._-]|$)/.test(name))
    return {
      kind: name === "test" ? "runner" : "filtered",
      what: "the package script " + name,
    };
  if (
    CHECK_SCRIPT.test(name) &&
    !(typeof body === "string" && onlyTypeChecks(body))
  )
    return { kind: "wrapper", what: "the package script " + name };
  const found =
    typeof body === "string" ? inShell(body, cwd, depth + 1)[0] : undefined;
  return (
    found && {
      kind: "wrapper",
      what: "the package script " + name + ", which runs " + found.what,
    }
  );
}

function runner(what: string, args: string[]): Found {
  if (args.some((arg) => FILTER.test(arg)))
    return { kind: "filtered", what: what + " with a name filter" };
  const chosen = args.find(
    (arg) =>
      !/^[-\d&<>]/.test(arg) &&
      !/^\d?>/.test(arg) &&
      !/^(\.|\.?\/?tests?\/?|\/dev\/.*)$/.test(arg) &&
      /[./]/.test(arg),
  );
  return chosen
    ? { kind: "file", what: what + " on " + chosen }
    : { kind: "runner", what };
}

function inCommand(
  { words: all, stdin }: Command,
  cwd: string,
  depth: number,
): Found[] {
  if (depth > 6) return [];
  let words = all;
  while (
    words.length &&
    (KEYWORDS.has(words[0]!) || /^\w+\+?=/.test(words[0]!))
  )
    words = words.slice(1);
  if (!words.length) return [];
  const name = base(words[0]!),
    args = words.slice(1);
  const one = (found: Found | undefined) => (found ? [found] : []);
  const shell = (text: string) => inShell(text, cwd, depth + 1);
  if (SHELL_FILE.test(name))
    return [{ kind: "wrapper", what: "the script file " + words[0] }];
  if (name === "eval") return shell(args.join(" "));
  if (name === "source" || name === ".")
    return SHELL_FILE.test(args[0] ?? "") && base(args[0]!) !== "nvm.sh"
      ? [{ kind: "wrapper", what: "the script file " + args[0] }]
      : [];
  if (name === "ssh") {
    let i = 0;
    while (i < args.length && args[i]!.startsWith("-"))
      i += /^-[bcDEeFIiJLlmOopQRSWw]$/.test(args[i]!) ? 2 : 1;
    return [
      ...shell(args.slice(i + 1).join(" ")),
      ...(stdin ? shell(stdin) : []),
    ];
  }
  if (PREFIX.has(name)) {
    const at = args.findIndex(known);
    return at < 0
      ? []
      : inCommand({ words: args.slice(at), stdin }, cwd, depth + 1);
  }
  if (SHELLS.has(name)) {
    const flag = args.findIndex((arg) => /^-[a-z]*c$/.test(arg));
    if (flag >= 0) return shell(args[flag + 1] ?? "");
    if (stdin != null) return shell(stdin);
    const file = args.find((arg) => !/^[-<>&\d]/.test(arg));
    return args.includes("--version")
      ? []
      : [
          {
            kind: "wrapper",
            what: file
              ? "the script file " + file
              : "commands piped into " + name,
          },
        ];
  }
  if (RUNNERS.has(name)) return [runner(name, args)];
  if (WITH_TEST.has(name)) {
    if (name === "uv" || name === "poetry")
      return args[0] === "run"
        ? inCommand({ words: args.slice(1), stdin }, cwd, depth + 1)
        : [];
    const at = args.findIndex((arg) => /^(test|tests|nextest)$/.test(arg));
    if (at >= 0) return [runner(name + " " + args[at], args.slice(at + 1))];
    const target =
      name === "make" || name === "just"
        ? args.find((arg) => CHECK_SCRIPT.test(arg))
        : undefined;
    return target ? [{ kind: "wrapper", what: name + " " + target }] : [];
  }
  if (EXEC.has(name)) {
    const at = args.findIndex((arg) => !arg.startsWith("-"));
    return at < 0
      ? []
      : inCommand({ words: args.slice(at), stdin }, cwd, depth + 1);
  }
  if (PACKAGE.has(name)) {
    const plain = args.filter((arg) => !arg.startsWith("-")),
      sub = plain[0];
    if (sub === "test" || sub === "t" || sub === "tst")
      return [runner(name + " test", args.slice(args.indexOf(sub) + 1))];
    if (sub === "run" || sub === "run-script")
      return one(inPackageScript(plain[1] ?? "", cwd, depth));
    if (sub === "exec" || sub === "dlx" || sub === "x")
      return inCommand({ words: plain.slice(1), stdin }, cwd, depth + 1);
    return name === "yarn" && sub ? one(inPackageScript(sub, cwd, depth)) : [];
  }
  const python = /^python[\d.]*$/.test(name);
  if (!JS.has(name) && !python) return [];
  const code = args.findIndex((arg) =>
    python ? arg === "-c" : /^(-e|-p|-pe|--eval|--print)$/.test(arg),
  );
  if (code >= 0) return one(inCode(args[code + 1] ?? ""));
  if (python && args.includes("-m")) {
    const at = args.indexOf("-m") + 1;
    return /^(pytest|unittest|nose2?)$/.test(args[at] ?? "")
      ? [runner(args[at]!, args.slice(at + 1))]
      : [];
  }
  if (args.includes("--test"))
    return [
      runner(
        name + " --test",
        args.filter((arg) => arg !== "--test"),
      ),
    ];
  let i = 0;
  while (i < args.length && args[i]!.startsWith("-") && args[i] !== "-")
    i += /^(--cwd|--env-file|-r|--require|--import|--loader|-W|-X)$/.test(
      args[i]!,
    )
      ? 2
      : 1;
  const first = args[i];
  if (first === "test" && (name === "bun" || name === "deno"))
    return [runner(name + " test", args.slice(i + 1))];
  if (first === "x" && name === "bun")
    return inCommand({ words: args.slice(i + 1), stdin }, cwd, depth + 1);
  if (first === "run" && name !== "node") {
    const target = args.slice(i + 1).find((arg) => !arg.startsWith("-")) ?? "";
    return one(
      CODE.test(target)
        ? inFile(target, cwd)
        : inPackageScript(target, cwd, depth),
    );
  }
  if ((!first || first === "-" || first.startsWith("<")) && stdin)
    return one(inCode(stdin));
  return first ? one(inFile(first, cwd)) : [];
}

function inShell(source: string, cwd: string, depth = 0): Found[] {
  const found: Found[] = [];
  let here = cwd;
  for (const command of shellCommands(source)) {
    // A check often starts with cd: later files and package scripts are looked up from there.
    if (command.words[0] === "cd" && command.words[1])
      here = path.resolve(here, command.words[1]);
    found.push(...inCommand(command, here, depth));
  }
  return found;
}

/** Whether the requirement itself says that the tests pass, not a feature that happens to mention tests. */
export function isAboutTestsPassing(requirement: string) {
  const text = requirement.trim().replace(/\s+/g, " ");
  const english =
    /^\*?\s*([^.,;:]{0,90}?)\btests?( suites?)?\b([^.,;:]{0,40}?)\b(pass|passes|passing|green|succeeds?)\b/i.exec(
      text,
    );
  if (english)
    return !/\b(after|when|whenever|once|until|before|if|unless|that|which|while|only|without|whose|so|and|or|can|lets?|shows?|sees?|says?)\b/i.test(
      english[1]! + " " + english[3]!,
    );
  return /^(все|весь набор)\s[^.,;:]{0,60}тест[^.,;:]{0,40}(проход|зел[её]н|успешн)/i.test(
    text,
  );
}

export const CHECK_RULE =
  "Write the action and the expected result in the command itself and print what was found: a call of the project's command line, a curl, or a short bun -e that calls the project's code.";

/** Why this check may not be saved for this requirement, or undefined when it may. */
export function checkRefusal(
  script: string,
  requirement: string,
  cwd = process.cwd(),
): string | undefined {
  const found = inShell(script, cwd);
  if (!found.length) return;
  const suite = isAboutTestsPassing(requirement);
  const bad = suite ? found.find((item) => item.kind !== "runner") : found[0];
  if (!bad) return;
  return (
    "Refused: this check runs " +
    bad.what +
    ". " +
    (suite
      ? "A requirement that the tests pass runs the whole suite, with no file or name filter."
      : CHECK_RULE)
  );
}

// apetown check validate '<command>' [--requirement '<text>']: the same answer the board gives when a check is saved.
if (import.meta.main) {
  const args = process.argv.slice(2),
    at = args.indexOf("--requirement");
  const requirement = at < 0 ? "" : (args.splice(at, 2)[1] ?? "");
  if (args.length !== 1 || !args[0]!.trim()) {
    console.error(
      "Usage: apetown check validate '<command>' [--requirement '<text>']",
    );
    process.exit(2);
  }
  const refused = checkRefusal(args[0]!, requirement);
  console.log(
    refused ?? "Allowed: the check shows its action and expected result.",
  );
  process.exit(refused ? 1 : 0);
}
