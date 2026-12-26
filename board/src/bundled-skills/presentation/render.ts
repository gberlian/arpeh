/** Renders a deck: a picture of every slide, a PDF of them, and what is wrong with the text on them.
 *  bun render.ts presentation/index.html */
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

const file = path.resolve(process.argv[2] ?? "presentation/index.html");
if (!existsSync(file)) {
  console.error("No deck at " + file);
  process.exit(2);
}
const chrome = [
  process.env.CHROME_PATH,
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/google-chrome",
  "/usr/bin/google-chrome-stable",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
].find((place) => place && existsSync(place));
if (!chrome) {
  console.error("Chrome not found; set CHROME_PATH.");
  process.exit(2);
}

/** Runs in the page, on the slide that is shown. */
function look(n: number) {
  const slide = document.querySelectorAll<HTMLElement>(".slide")[n - 1]!;
  const found: string[] = [];
  const seen: { name: string; block: Element; box: DOMRect }[] = [];
  let words = 0;
  const blockOf = (el: Element) => {
    let block = el;
    while (
      block !== slide &&
      block.parentElement &&
      getComputedStyle(block).display.startsWith("inline")
    )
      block = block.parentElement;
    return block;
  };
  const walk = document.createTreeWalker(slide, NodeFilter.SHOW_TEXT);
  while (walk.nextNode()) {
    const node = walk.currentNode,
      text = (node.textContent ?? "").trim(),
      el = node.parentElement!;
    if (!text || el.closest("script, style")) continue;
    const range = document.createRange();
    range.selectNodeContents(node);
    const box = range.getBoundingClientRect(),
      style = getComputedStyle(el);
    if (!box.width || !box.height || style.visibility === "hidden") continue;
    words += text.split(" ").filter(Boolean).length;
    const name = "“" + text.slice(0, 40) + "”";
    if (
      box.left < -1 ||
      box.top < -1 ||
      box.right > innerWidth + 1 ||
      box.bottom > innerHeight + 1
    )
      found.push(name + " leaves the slide");
    for (
      let up: Element | null = el;
      up && up !== slide;
      up = up.parentElement
    ) {
      if (getComputedStyle(up).overflow === "visible") continue;
      const frame = up.getBoundingClientRect();
      if (box.right > frame.right + 1 || box.bottom > frame.bottom + 1) {
        found.push(name + " is cut off");
        break;
      }
    }
    const scale =
      el instanceof SVGGraphicsElement ? (el.getScreenCTM()?.a ?? 1) : 1;
    const size = Math.round(parseFloat(style.fontSize) * scale);
    if (size < 24) found.push(name + " is " + size + " px, smaller than 24");
    const block = blockOf(el);
    for (const other of seen) {
      if (other.block === block) continue;
      const wide =
        Math.min(box.right, other.box.right) -
        Math.max(box.left, other.box.left);
      const high =
        Math.min(box.bottom, other.box.bottom) -
        Math.max(box.top, other.box.top);
      if (wide > 4 && high > Math.min(box.height, other.box.height) * 0.35)
        found.push(name + " overlaps " + other.name);
    }
    seen.push({ name, block, box });
  }
  for (const image of slide.querySelectorAll("img"))
    if (!image.naturalWidth)
      found.push("The picture " + image.getAttribute("src") + " did not load");
  if (words > 80) found.push(words + " words: too many for one slide");
  const headline = slide.querySelector("h1, h2, h3")?.textContent ?? "";
  return { found, headline: headline.trim() || "(no headline)" };
}

const folder = path.dirname(file),
  pictures = path.join(folder, ".check"),
  pdf = path.join(folder, "deck.pdf"),
  profile = mkdtempSync(path.join(tmpdir(), "deck-"));
rmSync(pictures, { recursive: true, force: true });
mkdirSync(pictures, { recursive: true });
writeFileSync(path.join(pictures, ".gitignore"), "*");
const browser = Bun.spawn(
  [
    chrome,
    "--headless=new",
    "--remote-debugging-port=0",
    "--user-data-dir=" + profile,
    "--no-first-run",
    "--no-default-browser-check",
    "--hide-scrollbars",
    ...(process.getuid?.() === 0 ? ["--no-sandbox"] : []),
    "about:blank",
  ],
  { stdout: "ignore", stderr: "ignore" },
);
let problems = 0;
try {
  const portFile = path.join(profile, "DevToolsActivePort");
  let started = "";
  for (let i = 0; i < 150 && !started.includes("/devtools/"); i++) {
    await Bun.sleep(100);
    if (existsSync(portFile)) started = readFileSync(portFile, "utf8");
  }
  if (!started) throw new Error("Chrome did not start.");
  const [port, socket] = started.trim().split(String.fromCharCode(10));
  const ws = new WebSocket("ws://127.0.0.1:" + port + socket);
  await new Promise<void>((ok, bad) => {
    ws.onopen = () => ok();
    ws.onerror = () => bad(new Error("Chrome did not answer."));
  });
  let last = 0;
  const waiting = new Map<number, (message: any) => void>();
  ws.onmessage = (event) => {
    const message = JSON.parse(String(event.data));
    waiting.get(message.id)?.(message);
    waiting.delete(message.id);
  };
  const send = (method: string, params = {}, sessionId?: string) =>
    new Promise<any>((ok, bad) => {
      const id = ++last;
      const timer = setTimeout(
        () => bad(new Error("Chrome did not answer " + method)),
        60_000,
      );
      waiting.set(id, (message) => {
        clearTimeout(timer);
        if (message.error)
          bad(new Error(method + ": " + message.error.message));
        else ok(message.result);
      });
      ws.send(JSON.stringify({ id, method, params, sessionId }));
    });
  const { targetId } = await send("Target.createTarget", {
    url: "about:blank",
  });
  const { sessionId } = await send("Target.attachToTarget", {
    targetId,
    flatten: true,
  });
  const page = (method: string, params = {}) => send(method, params, sessionId);
  const run = async (expression: string) => {
    const answer = await page("Runtime.evaluate", {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (answer.exceptionDetails)
      throw new Error(
        answer.exceptionDetails.exception?.description ??
          answer.exceptionDetails.text,
      );
    return answer.result.value;
  };
  await page("Page.enable");
  await page("Emulation.setDeviceMetricsOverride", {
    width: 1920,
    height: 1080,
    deviceScaleFactor: 1,
    mobile: false,
  });
  const opened = await page("Page.navigate", { url: pathToFileURL(file).href });
  if (opened.errorText) throw new Error(opened.errorText);
  for (let i = 0; i < 200; i++) {
    const ready = await run(
      "document.readyState === `complete` && location.protocol === `file:`",
    ).catch(() => false);
    if (ready) break;
    await Bun.sleep(100);
  }
  await run("document.fonts.ready.then(() => true)");
  const count: number = await run("document.querySelectorAll(`.slide`).length");
  if (!count) throw new Error("The deck has no <section class=slide>.");
  for (let n = 1; n <= count; n++) {
    await run(
      "(async () => { const wait = (ms) => new Promise((done) => setTimeout(done, ms)); location.hash = `#" +
        n +
        "`; await wait(150); await Promise.race([Promise.allSettled(document.getAnimations().map((a) => a.finished)), wait(2500)]); })()",
    );
    const { found, headline } = await run("(" + look + ")(" + n + ")");
    const shot = await page("Page.captureScreenshot", { format: "png" });
    await Bun.write(
      path.join(pictures, String(n).padStart(2, "0") + ".png"),
      Buffer.from(shot.data, "base64"),
    );
    console.log(n + ". " + headline);
    for (const problem of found) console.log("   ! " + problem);
    problems += found.length;
  }
  const printed = await page("Page.printToPDF", {
    printBackground: true,
    preferCSSPageSize: true,
  });
  const bytes = Buffer.from(printed.data, "base64");
  await Bun.write(pdf, bytes);
  const pages = bytes.toString("latin1").match(/[/]Type ?[/]Page[^s]/g)?.length;
  if (pages !== count) {
    problems++;
    console.log("! The PDF has " + pages + " pages for " + count + " slides");
  }
  console.log("PDF: " + pdf + " (" + Math.round(bytes.length / 1024) + " KB)");
  console.log("Pictures to look at: " + pictures + "/01.png and on");
  await send("Browser.close").catch(() => {});
  await Promise.race([browser.exited, Bun.sleep(3000)]);
} finally {
  browser.kill();
  rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
}
process.exit(problems ? 1 : 0);
