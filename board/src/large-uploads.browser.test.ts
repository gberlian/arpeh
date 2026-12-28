/** Large files in a chat, on a real board in a real browser. Only the AI is a stand-in: it opens the files it was given. */
import { expect, test } from "bun:test";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import {
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  truncateSync,
  writeFileSync,
  writeSync,
} from "node:fs";
import path from "node:path";
import { crc32, deflateSync } from "node:zlib";
import type { Page } from "puppeteer-core";
import { sendToWorkspace } from "./harness/workspace-messages.ts";
import { withTeam } from "./shared-chat-fixture.ts";

const MB = 1024 * 1024;
const short = (hash: string) => hash.slice(0, 12);
const FAKE = String.raw`import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
const real = globalThis.fetch, end = String.fromCharCode(10);
if (String(process.argv[1]).endsWith('server.ts')) {
  let most = 0;
  setInterval(() => {
    const now = process.memoryUsage().rss;
    most = Math.max(most, now);
    writeFileSync(process.env.MEMORY_FILE, now + ' ' + most);
  }, 100).unref();
}
globalThis.fetch = Object.assign(async (input, init) => {
  const url = String(input?.url ?? input);
  if (!url.startsWith('https://')) return real(input, init);
  if (!url.endsWith('/responses')) return new Response('{}', { status: 404 });
  const parts = JSON.parse(init.body).input.flatMap((x) => typeof x.content === 'string' ? [{ text: x.content }] : (x.content ?? []));
  const said = parts.map((p) => p.text ?? '').join(end);
  const files = new Map([...said.matchAll(/^- (.+): ([/].+chat-images.+)$/gm)].map((m) => [m[2], m[1]]));
  const opened = [...files].map(([file, name]) => {
    const bytes = readFileSync(file);
    return name + ' ' + bytes.length + ' ' + createHash('sha256').update(bytes).digest('hex').slice(0, 12);
  });
  const seen = parts.filter((p) => p.type === 'input_image').map((p) => {
    const [type, data] = p.image_url.split(';base64,');
    return 'picture ' + type.slice(5) + (Buffer.from(data, 'base64').length < 7 * 1024 * 1024 ? ' small enough' : ' TOO LARGE');
  });
  const text = 'Opened: ' + ([...opened, ...seen].join('; ') || 'nothing') + '.';
  const output = [{ type: 'message', role: 'assistant', content: [{ type: 'output_text', text }] }];
  const events = [{ type: 'response.output_text.delta', delta: text }, { type: 'response.completed', response: { status: 'completed', output, usage: { input_tokens: 1, output_tokens: 1 } } }];
  return new Response(events.map((e) => 'data: ' + JSON.stringify(e) + end + end).join(''), { headers: { 'content-type': 'text/event-stream' } });
}, { preconnect() {} });`;

/** A picture of noise, which cannot be packed smaller. */
function noise(width: number, height: number) {
  const rows = Buffer.alloc((width * 3 + 1) * height);
  randomBytes(rows.length).copy(rows);
  for (let y = 0; y < height; y++) rows[y * (width * 3 + 1)] = 0;
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type), data]),
      size = Buffer.alloc(4),
      sum = Buffer.alloc(4);
    size.writeUInt32BE(data.length);
    sum.writeUInt32BE(crc32(body));
    return Buffer.concat([size, body, sum]);
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(width, 0);
  head.writeUInt32BE(height, 4);
  head.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", head),
    chunk("IDAT", deflateSync(rows, { level: 1 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

test("a file of 200 MB goes into a chat in parts and survives a lost connection and a restarted board", async () => {
  await withTeam(
    async ({
      owner,
      origin,
      project,
      browser,
      ann,
      bob,
      loginAs,
      dir,
      restart,
    }) => {
      const errors: string[] = [],
        /** Every megabyte differs, so a lost, repeated or swapped part changes the hash. */
        file = (name: string, size: number) => {
          const target = path.join(dir, name),
            out = openSync(target, "w"),
            hash = createHash("sha256"),
            block = randomBytes(MB);
          for (let i = 0; i < size; i++) {
            block.writeUInt32LE(i, 0);
            hash.update(block);
            writeSync(out, block);
          }
          closeSync(out);
          return {
            name,
            target,
            opened:
              name + " " + size * MB + " " + short(hash.copy().digest("hex")),
            hash: hash.digest("hex"),
          };
        };
      const uploads = path.join(dir, "data", "uploads"),
        onBoard = () =>
          existsSync(uploads)
            ? readdirSync(uploads).map(
                (id) =>
                  JSON.parse(
                    readFileSync(path.join(uploads, id, "upload.json"), "utf8"),
                  ).name,
              )
            : [],
        memory = () =>
          readFileSync(path.join(dir, "memory"), "utf8")
            .split(" ")
            .map((n) => Number(n) / MB);
      const shot = async (page: Page, name: string) => {
        const to = process.env.UPLOAD_SHOTS;
        if (!to) return;
        mkdirSync(to, { recursive: true });
        await page.screenshot({
          path: path.join(to, name + ".png") as `${string}.png`,
        });
      };
      const announced: string[] = [];
      const open = async (base: string, width: number, height: number) => {
        const page = await browser.newPage();
        page.setDefaultTimeout(40_000);
        page.on("pageerror", (e) => errors.push(String(e)));
        page.on("request", (r) => {
          if (r.url().endsWith("/api/board/uploads"))
            announced.push(r.postData() ?? "");
        });
        await page.setViewport({ width, height });
        await page.goto(base + "/board/p/team?project=" + project);
        await page.waitForSelector("#parallel-model[data-chat]:not(:disabled)");
        return page;
      };
      const attach = async (page: Page, target: string) =>
        ((await page.$("#chat-image-file")) as any).uploadFile(target);
      const share = (page: Page, percent: number) =>
        page.waitForFunction(
          (p) => {
            const bar = document.querySelector<HTMLProgressElement>(
              ".chat-image-draft progress",
            );
            return !!bar && (bar.hidden || bar.value * 100 >= p);
          },
          {},
          percent,
        );
      const says = async (page: Page, text: string) => {
        try {
          await page.waitForFunction(
            (t) =>
              document.querySelector("#parallel-log")!.textContent!.includes(t),
            {},
            text,
          );
        } catch {
          await shot(page, "stuck");
          throw Error(
            "Never said: " +
              text +
              ". Status: " +
              (await page.$eval("#chat-status", (e) => e.textContent)) +
              ". The chat: " +
              (await page.$eval("#parallel-log", (e) =>
                e.textContent!.slice(-900),
              )),
          );
        }
      };
      const send = async (page: Page, text: string) => {
        await page.type("#chat-text", text);
        await page.click("#chat-send");
      };
      const link = (page: Page, name: string) =>
        page.$$eval(
          "#parallel-log a.chat-file",
          (all, n) =>
            all.findLast((a) => a.textContent === n)?.getAttribute("href") ??
            "",
          name,
        );
      const hashAt = async (address: string) => {
        const hash = createHash("sha256");
        for await (const piece of (await fetch(address)).body as any)
          hash.update(piece);
        return hash.digest("hex");
      };

      const page = await open(owner, 1440, 900);
      const small = file("notes.md", 1);
      await attach(page, small.target);
      await page.evaluate(() => {
        const data = new DataTransfer();
        data.items.add(
          new File(["dropped words"], "dropped.md", { type: "text/markdown" }),
        );
        document.querySelector("#chat-compose")!.dispatchEvent(
          new DragEvent("drop", {
            bubbles: true,
            cancelable: true,
            dataTransfer: data,
          }),
        );
      });
      await page.waitForFunction(
        () => document.querySelectorAll(".chat-image-draft.file").length === 2,
      );
      await send(page, "Two notes.");
      await says(page, small.opened);
      await says(
        page,
        "dropped.md 13 " +
          short(createHash("sha256").update("dropped words").digest("hex")),
      );
      console.log("chosen and dropped files reach the agent: ok");

      const speed = (upload: number) =>
        page.emulateNetworkConditions({
          upload: upload * MB,
          download: 100 * MB,
          latency: 2,
        });
      await speed(15);
      const restarted = file("restarted.bin", 60);
      await attach(page, restarted.target);
      await share(page, 25);
      await restart(1500);
      await share(page, 60);
      await send(page, "The board restarted.");
      await says(page, restarted.opened);
      console.log("a board restart in the middle: ok");

      const gone = file("gone.bin", 60);
      await attach(page, gone.target);
      await share(page, 15);
      expect(onBoard()).toContain("gone.bin");
      await page.click(".chat-image-draft button");
      await page.waitForFunction(
        () => !document.querySelector(".chat-image-draft"),
      );
      for (let i = 0; i < 50 && onBoard().includes("gone.bin"); i++)
        await Bun.sleep(100);
      expect(onBoard()).not.toContain("gone.bin");
      console.log("cancelled and removed from the board: ok");

      const huge = path.join(dir, "huge.bin");
      writeFileSync(huge, "");
      truncateSync(huge, 201 * MB);
      await attach(page, huge);
      await page.waitForFunction(
        () =>
          document.querySelector("#chat-status")!.textContent ===
          "huge.bin is too large. A file can be up to 200 MB.",
      );
      expect(announced.join(" ")).not.toContain("huge.bin");
      await shot(page, "too-large-1440");
      console.log("201 MB refused before anything is sent: ok");

      await speed(40);
      const big = file("big.bin", 200);
      await Bun.sleep(1000);
      const [calm] = memory();
      await attach(page, big.target);
      await share(page, 20);
      await page.setOfflineMode(true);
      await page.waitForFunction(() =>
        document
          .querySelector(".chat-image-draft small")!
          .textContent!.startsWith("Reconnecting"),
      );
      await page.type("#chat-text", "Open the ");
      await shot(page, "reconnecting-1440");
      await page.setOfflineMode(false);
      await share(page, 45);
      await shot(page, "uploading-1440");
      await send(page, "large file.");
      await says(page, big.opened);
      await says(page, "Open the large file.");
      const address = owner + (await link(page, "big.bin"));
      expect(await hashAt(address)).toBe(big.hash);
      const part = await fetch(address, { headers: { range: "bytes=5-9" } });
      expect([
        part.status,
        part.headers.get("content-range"),
        (await part.arrayBuffer()).byteLength,
      ]).toEqual([206, "bytes 5-9/" + 200 * MB, 5]);
      const most = memory()[1]!;
      console.log(
        "200 MB through a lost connection and back as a download: ok; board memory " +
          Math.round(calm!) +
          " MB before, " +
          Math.round(most) +
          " MB at most",
      );
      expect(most - calm!).toBeLessThan(150);
      await shot(page, "sent-1440");

      const photo = noise(2400, 1600);
      expect(photo.length).toBeGreaterThan(8 * MB);
      writeFileSync(path.join(dir, "photo.png"), photo);
      await attach(page, path.join(dir, "photo.png"));
      await send(page, "A large picture.");
      await says(page, "picture image/webp small enough");
      const original = await page.$$eval(
        "#parallel-log .chat-image-message a, #parallel-log .chat-image-message img",
        (all) =>
          all
            .map((e) => e.getAttribute("href") || e.getAttribute("src") || "")
            .findLast((a) => a.endsWith(".png")),
      );
      expect(await hashAt(owner + original)).toBe(
        createHash("sha256").update(photo).digest("hex"),
      );
      console.log(
        "a large picture: a smaller copy for the model, the original for download: ok",
      );

      // An agent on another board passes a file on that is too large for one message.
      const passed = file("passed.bin", 40),
        elsewhere = path.join(dir, "elsewhere");
      mkdirSync(elsewhere);
      const told = await sendToWorkspace(
        elsewhere,
        "sender",
        { workspace: "team", project: "Demo", text: "From the other board." },
        "workspace agent",
        {
          remotes: [{ name: "test", url: owner }],
          files: [
            {
              name: passed.name,
              hash: passed.hash,
              ext: "bin",
              from: { file: passed.target },
            },
          ],
        },
      );
      expect(told).toContain("Sent to");
      await says(page, passed.opened);
      console.log("40 MB passed from one board to another: ok");

      loginAs(ann);
      const phone = await open(origin, 390, 844);
      const hers = await phone.evaluate(async () => {
        const post = (route: string, body: string) =>
          fetch("/api/board/uploads" + route, { method: "POST", body }).then(
            (r) => r.json(),
          );
        const { id } = await post(
          "",
          JSON.stringify({ name: "hers.txt", size: 6, mimeType: "text/plain" }),
        );
        await post("/" + id + "/0", "secret");
        return id as string;
      });
      const read = () =>
        phone.evaluate(
          async (id) => (await fetch("/api/board/uploads/" + id)).status,
          hers,
        );
      expect(await read()).toBe(200);
      loginAs(bob);
      expect(await read()).toBe(404);
      // Sent as a page sends it: the restarted board gives out new page tokens.
      const stolen = await phone.evaluate(
        async (project, id, upload) => {
          const { token } = await (
            await fetch("/api/board/page-token", { method: "POST" })
          ).json();
          const r = await fetch(
            "/api/rays/team/projects/" + project + "/chat",
            {
              method: "POST",
              headers: {
                "content-type": "application/json",
                "x-decision-token": token,
              },
              body: JSON.stringify({
                id,
                text: "mine now",
                images: [{ name: "hers.txt", upload }],
              }),
            },
          );
          return [r.status, (await r.json()).error];
        },
        project,
        randomUUID(),
        hers,
      );
      expect(stolen).toEqual([
        400,
        "hers.txt did not arrive completely. Attach it again.",
      ]);
      loginAs(ann);
      console.log("nobody else uses an upload: ok");

      await phone.click("#pick-btn");
      await phone.waitForSelector("[data-tree-personal]", { visible: true });
      await phone.locator("[data-tree-personal]").click();
      await phone.waitForSelector("[data-personal-view=text]", {
        visible: true,
      });
      await phone.click("[data-personal-view=text]");
      await phone.waitForSelector("#parallel-model:not(:disabled)");
      await phone.waitForSelector("#chat-attach-image", { visible: true });
      await phone.emulateNetworkConditions({
        upload: 15 * MB,
        download: 100 * MB,
        latency: 2,
      });
      const film = file("film.mp4", 60);
      await attach(phone, film.target);
      await share(phone, 30);
      await shot(phone, "uploading-390");
      expect(
        await phone.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      await send(phone, "My film.");
      await phone.waitForFunction(() =>
        [...document.querySelectorAll("#parallel-log a.chat-file")].some(
          (a) => a.textContent === "film.mp4",
        ),
      );
      const kept = await phone.evaluate(
        async (a) => {
          const bytes = await (await fetch(a)).arrayBuffer();
          return [
            ...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)),
          ]
            .map((b) => b.toString(16).padStart(2, "0"))
            .join("");
        },
        await link(phone, "film.mp4"),
      );
      expect(kept).toBe(film.hash);
      console.log("a teammate on a phone, with the personal agent: ok");
      expect(errors).toEqual([]);
    },
    {
      prepare: (dir) => {
        const fake = path.join(dir, "fake-gpt.ts");
        writeFileSync(fake, FAKE);
        return {
          BUN_OPTIONS: "--preload=" + fake,
          MEMORY_FILE: path.join(dir, "memory"),
          APETOWN_QUOTA_FILE: path.join(dir, "usage.json"),
        };
      },
    },
  );
}, 300_000);
