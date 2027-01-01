/** Owner 23 Dec: a teammate with Full access runs their own workspace, and nothing beyond it. Real sign-in sessions, server and Chrome; only the AI programs are stand-ins. */
import { expect, test } from "bun:test";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { Page } from "puppeteer-core";
import { withTeam } from "./shared-chat-fixture.ts";

const shots = process.env.FULL_ACCESS_SHOTS;
const CLAUDE = `#!/bin/sh
D="$CLAUDE_CONFIG_DIR"
if [ "$1 $2" = "auth login" ]; then
  echo "Open https://claude.example.test/sign-in?state=one"
  read code
  [ "$code" = good-code ] || { echo "Invalid code"; exit 1; }
  echo '{"claudeAiOauth":{"refreshToken":"ann-claude-secret"}}' > "$D/.credentials.json"
  echo '{"oauthAccount":{"emailAddress":"ann@example.test"}}' > "$D/.claude.json"
  exit 0
fi
if [ "$1" = auth ]; then
  case "$D" in
    ""|*claude-backup) echo '{"loggedIn":true,"email":"owner@example.test"}';;
    *) if [ -f "$D/.credentials.json" ]; then echo '{"loggedIn":true,"email":"ann@example.test"}'; else echo '{"loggedIn":false}'; fi;;
  esac
  exit 0
fi
cat > /dev/null
N=$(basename "$D")
echo '{"type":"result","is_error":false,"result":"ok","structured_output":{"text":"answered by '$N'","calls":[]}}'
`;
const idToken =
  "x." +
  Buffer.from(JSON.stringify({ email: "ann-gpt@example.test" })).toString(
    "base64url",
  ) +
  ".x";
const CODEX = `#!/bin/sh
[ "$1" = login ] || exit 1
echo "   https://auth.example.test/codex/device"
echo "   ABCD-12345"
n=0
while [ ! -f "$HOME/approve-codex" ] && [ $n -lt 300 ]; do sleep 0.1; n=$((n+1)); done
echo '{"tokens":{"refresh_token":"ann-gpt-secret","access_token":"a","id_token":"${idToken}"}}' > "$CODEX_HOME/auth.json"
`;

test(
  "Full access subscriptions stay in their workspace",
  async () =>
    withTeam(
      async ({
        ann,
        bob,
        browser,
        origin,
        owner,
        dir,
        project,
        post,
        loginAs,
      }) => {
        for (const [name, text] of [
          ["claude", CLAUDE],
          ["codex", CODEX],
        ] as const)
          writeFileSync(path.join(dir, "bin", name), text, { mode: 0o755 });
        mkdirSync(path.join(dir, "workspaces", "other", ".board"), {
          recursive: true,
        });
        writeFileSync(
          path.join(dir, "workspaces", "other", "GOALS.md"),
          "# Other",
        );
        const planFile = path.join(dir, "data", "chatgpt-plan", "profile.json"),
          plan = readFileSync(planFile, "utf8");
        const state = () =>
          JSON.parse(
            readFileSync(
              path.join(dir, "data", "subscriptions", "state.json"),
              "utf8",
            ),
          );
        const people = async () =>
          ((await (await fetch(owner + "/api/rays/team/people")).json()) as any)
            .people as { id: string; name: string; fullAccess?: boolean }[];
        const annId = (await people()).find((p) => p.name === "Ann")!.id,
          bobId = (await people()).find((p) => p.name === "Bob")!.id;
        loginAs(ann);
        const tab = await browser.newPage(),
          errors: string[] = [];
        tab.setDefaultTimeout(8000);
        tab.on("pageerror", (e) => errors.push(String(e)));
        tab.on("dialog", (d) => void d.accept());
        // The sign-in opens the provider's page in a new tab; a real one would put this tab in the background.
        await tab.evaluateOnNewDocument(() => {
          (window as any).opened = [];
          window.open = ((url: string) => {
            (window as any).opened.push(String(url));
            return null;
          }) as typeof window.open;
        });
        await tab.setViewport({ width: 1280, height: 800 });
        const shot = async (name: string) => {
          if (shots) {
            mkdirSync(shots, { recursive: true });
            await tab.screenshot({
              path: path.join(shots, name + ".png") as `${string}.png`,
            });
          }
        };
        const call = (
          url: string,
          body?: object,
          method = body ? "POST" : "GET",
        ) =>
          tab.evaluate(
            async (url, body, method) => {
              const { token } = await (
                await fetch("/api/board/page-token", { method: "POST" })
              ).json();
              const r = await fetch(url, {
                method,
                headers: {
                  "content-type": "application/json",
                  "x-decision-token": token,
                },
                ...(body ? { body: JSON.stringify(body) } : {}),
              });
              return { status: r.status, text: await r.text() };
            },
            url,
            body ?? null,
            method,
          );
        const says = (text: string) =>
          tab.waitForFunction(
            (t) =>
              document
                .querySelector("#subscription-window")!
                .textContent!.includes(t),
            {},
            text,
          );
        const open = async (page: Page) => {
          await page.goto(origin + "/board/p/team", {
            waitUntil: "domcontentloaded",
          });
          await page.waitForSelector("#parallel-model:not(:disabled)");
        };
        const settingsShown = () =>
          tab.$eval(
            "#open-workspace-settings",
            (el) => el.getClientRects().length > 0,
          );
        const mine = "/api/board/subscriptions?workspace=team";

        // Without Full access nothing changes: no button, and the server refuses.
        await open(tab);
        expect(await settingsShown()).toBe(false);
        for (const [url, body] of [
          [mine],
          [mine, { action: "signin", provider: "claude", workspace: "team" }],
          ["/api/rays/team/settings", { displayName: "Mine" }],
          ["/api/rays/team/people"],
          [
            "/api/rays/team/people",
            { action: "access", id: annId, fullAccess: true },
          ],
        ] as [string, object?][])
          expect([url, (await call(url, body)).status]).toEqual([url, 403]);

        // The owner switches it on in Settings, People.
        const boss = await browser.newPage();
        boss.setDefaultTimeout(8000);
        await boss.setViewport({ width: 1280, height: 800 });
        await boss.goto(owner + "/board/p/team", {
          waitUntil: "domcontentloaded",
        });
        await boss.waitForSelector("#parallel-model:not(:disabled)");
        await boss.click("#open-workspace-settings");
        await boss.click("#settings-people-tab");
        await boss.waitForSelector('summary[aria-label="Actions for Ann"]', {
          visible: true,
        });
        await boss.click('summary[aria-label="Actions for Ann"]');
        await boss.evaluate(() => {
          const row = document
            .querySelector('summary[aria-label="Actions for Ann"]')!
            .closest(".people-row")!;
          (
            [...row.querySelectorAll("button")].find(
              (b) => b.textContent === "Change access",
            ) as HTMLButtonElement
          ).click();
        });
        await boss.waitForSelector("dialog[open] select[name=projectId]", {
          visible: true,
        });
        await boss.select("dialog[open] select[name=projectId]", "full");
        if (shots) {
          mkdirSync(shots, { recursive: true });
          await boss.screenshot({
            path: path.join(
              shots,
              "owner-change-access.png",
            ) as `${string}.png`,
          });
        }
        await boss.click(
          "dialog[aria-labelledby=team-account-heading] button[type=submit]",
        );
        await boss.waitForFunction(() =>
          document.body.textContent!.includes("Access changed."),
        );
        await boss.close();
        await tab.bringToFront();
        expect(
          (await people()).filter((p) => p.fullAccess).map((p) => p.name),
        ).toEqual(["Ann"]);
        await open(tab);
        expect(await settingsShown()).toBe(true);
        await shot("desktop-board");
        await tab.waitForSelector("#subscription-quota", { visible: true });
        await tab.click("#subscription-quota");
        await tab.waitForSelector(
          "#workspace-add-subscription:not(:disabled)",
          { visible: true },
        );
        expect(
          await tab.$eval("#workspace-subscriptions", (el) => el.textContent),
        ).not.toMatch(/owner@example[.]test|backup|computer/);

        // Claude: the teammate opens the address and pastes the code. The record belongs to the workspace from its first save.
        const add = async (provider: string) => {
          await tab.waitForSelector(
            "#workspace-add-subscription:not(:disabled)",
            { visible: true },
          );
          await tab.click("#workspace-add-subscription");
          await tab.waitForSelector("[data-add-provider=" + provider + "]", {
            visible: true,
          });
          await shot("desktop-choices");
          await tab.click("[data-add-provider=" + provider + "]");
        };
        await add("claude");
        await tab.waitForSelector("#subscription-window input[name=code]", {
          visible: true,
        });
        expect(
          await tab.$eval(
            "#subscription-window .subscription-signin a",
            (el) => (el as HTMLAnchorElement).href,
          ),
        ).toContain("https://claude.example.test/sign-in");
        expect(await tab.evaluate(() => (window as any).opened)).toEqual([
          "https://claude.example.test/sign-in?state=one",
        ]);
        expect(state().accounts.at(-1)).toMatchObject({
          provider: "claude",
          workspace: "team",
        });
        await shot("desktop-claude-code");
        await tab.type("#subscription-window input[name=code]", "good-code");
        await tab.keyboard.press("Enter");
        await says("ann@example.test");
        const claudeId = state().accounts.at(-1).id as string;
        expect(state().workspaces?.team).toBeUndefined();
        const savedModel = () => {
          const { provider, model } = JSON.parse(
            readFileSync(
              path.join(dir, "workspaces", "team", ".board", "harness.json"),
              "utf8",
            ),
          );
          return { provider, model };
        };
        const modelBefore = savedModel();
        // Owner 1 Jan: the model decides between Claude and GPT; a subscription only has its place in the order.
        await tab.waitForSelector(
          '#subscription-model:not([disabled]) optgroup[label="Claude"] option',
        );
        await tab.$eval("#subscription-model", (menu) => {
          const select = menu as HTMLSelectElement;
          select.value = select.querySelector<HTMLOptionElement>(
            'optgroup[label="Claude"] option',
          )!.value;
          select.dispatchEvent(new Event("change", { bubbles: true }));
        });
        const askFirst =
          '[data-ask-first="claude:' + claudeId + '"]:not([disabled])';
        await tab.waitForSelector(askFirst);
        await tab.$eval(askFirst, (e) => (e as HTMLElement).click());
        await says("is asked first in this workspace");
        expect(state().workspaces.team.claude).toBe(claudeId);
        expect(savedModel()).toEqual(modelBefore);
        await shot("desktop-in-use");

        // ChatGPT: a code typed on ChatGPT's own page; the board's own ChatGPT connection stays as it was.
        await add("chatgpt");
        await says("ABCD-12345");
        await shot("desktop-chatgpt-code");
        expect(state().accounts.at(-1)).toMatchObject({
          provider: "codex",
          workspace: "team",
        });
        writeFileSync(path.join(dir, "home", "approve-codex"), "");
        await says("ann-gpt@example.test");
        const gptId = state().accounts.at(-1).id as string;

        // A custom URL may not point at a service on the board's own machine.
        await add("custom");
        await tab.type(".custom-url-form input[name=url]", owner);
        await tab.type(".custom-url-form input[name=key]", "some-key");
        await tab.click(".custom-url-form button[type=submit]");
        await says("Enter a public https address");
        await tab.click(".custom-url-form button[type=button]");
        await tab.setViewport({ width: 390, height: 844 });
        await shot("phone-subscriptions");
        expect(
          await tab.$eval(
            "#subscription-window",
            (el) => el.scrollWidth <= el.clientWidth + 1,
          ),
        ).toBe(true);
        await tab.setViewport({ width: 1280, height: 800 });

        // Only this workspace sees and uses them; the owner's default and connections are untouched.
        expect(state().active).toEqual({});
        expect(readFileSync(planFile, "utf8")).toBe(plan);
        for (const query of ["", "?workspace=other"])
          expect(
            await (
              await fetch(owner + "/api/board/subscriptions" + query)
            ).text(),
          ).not.toContain("ann@example.test");
        const listed = await call(mine);
        expect(listed.status).toBe(200);
        expect(listed.text).not.toMatch(
          /ann-claude-secret|ann-gpt-secret|backup|owner@example/,
        );
        const chat = (await ann
          .ask("/projects/" + project + "/chat", {
            id: crypto.randomUUID(),
            text: "Which subscription answers?",
            once: true,
            model: "claude-opus-5-6",
            effort: "high",
          })
          .then((r) => r.json())) as { id: string };
        let turn: any;
        for (let i = 0; i < 160; i++) {
          const d = (await ann
            .ask("/chats/" + chat.id)
            .then((r) => r.json())) as any;
          turn = d.turns.at(-1);
          if (!d.busy && turn?.answer) break;
          await Bun.sleep(75);
        }
        expect(turn?.answer ?? turn?.error).toBe(
          "answered by claude-" + claudeId,
        );

        // What Full access may do in its own workspace.
        expect(
          (await call("/api/rays/team/settings", { maxSteps: 77 })).status,
        ).toBe(200);
        expect(
          (
            await call("/api/rays/team/people", {
              action: "add",
              name: "Cem",
              username: "cem-team",
              password: "temporary-two",
            })
          ).status,
        ).toBe(200);
        expect(
          (
            await call("/api/rays/team/projects/" + project + "/edit", {
              title: "Renamed by Ann",
            })
          ).status,
        ).toBe(200);
        expect(
          (
            await call("/api/board/project/team/edit", {
              op: "workspace-brief",
              vision: "Vision by Ann",
            })
          ).status,
        ).toBe(200);
        expect(
          readFileSync(
            path.join(dir, "workspaces", "team", "GOALS.md"),
            "utf8",
          ),
        ).toContain("Vision by Ann");
        const card = await call(
          "/api/rays/team/projects/" + project + "/tasks",
          { id: crypto.randomUUID(), text: "A card Ann added" },
        );
        expect([card.status < 300, card.text]).toEqual([true, card.text]);
        // The board writes a new card's check first; deleting waits for that.
        let gone = await call(
          "/api/rays/team/projects/" +
            project +
            "/tasks/" +
            JSON.parse(card.text).id,
          { delete: true },
        );
        for (let i = 0; i < 60 && gone.status === 409; i++) {
          await Bun.sleep(150);
          gone = await call(
            "/api/rays/team/projects/" +
              project +
              "/tasks/" +
              JSON.parse(card.text).id,
            { delete: true },
          );
        }
        expect([gone.status, gone.text]).toEqual([200, gone.text]);
        expect(
          (
            await call(
              "/api/rays/team/chats/" + chat.id + "/turns/" + turn.id,
              { delete: true },
            )
          ).status,
        ).toBe(200);

        // No answer names a folder of the host.
        for (const url of [
          "/api/rays/team/settings",
          "/api/rays/team/people",
          "/api/rays/team/projects",
          "/api/board/project/team",
          "/api/board/projects",
          "/api/board/shared/services?project=team",
          "/api/rays/team/feed",
          "/api/rays/team/chats",
          "/api/rays/team/chats/" + chat.id,
          "/api/rays/team/projects/" + project + "/code",
          "/api/rays/team/projects/" + project + "/status",
          "/api/rays/team/projects/" + project + "/skills",
          "/api/rays/team/docs",
          mine,
          "/board/p/team",
        ]) {
          const r = await call(url);
          expect([url, r.status, r.text.includes(path.basename(dir))]).toEqual([
            url,
            200,
            false,
          ]);
        }

        // What stays closed: other workspaces, board-wide settings, host folders, the owner's subscriptions, raising access.
        const refused: [string, object?, string?][] = [
          ["/api/board/subscriptions"],
          ["/api/board/subscriptions?workspace=other"],
          [
            "/api/board/subscriptions?workspace=other",
            { action: "signin", provider: "claude", workspace: "other" },
          ],
          [
            mine,
            {
              action: "use",
              provider: "claude",
              account: "backup",
              workspace: "team",
            },
          ],
          [
            mine,
            {
              action: "use",
              provider: "claude",
              account: "own",
              workspace: "team",
            },
          ],
          [
            mine,
            {
              action: "remove",
              provider: "claude",
              account: "backup",
              workspace: "team",
            },
          ],
          [
            mine,
            {
              action: "signin",
              provider: "claude",
              account: "backup",
              workspace: "team",
            },
          ],
          [
            mine,
            {
              action: "use",
              provider: "claude",
              account: claudeId,
              workspace: "other",
            },
          ],
          [mine, { action: "use", provider: "claude", account: claudeId }],
          [
            "/api/board/subscription-usage?workspace=team&provider=claude&account=backup",
          ],
          [
            "/api/board/subscription-usage?workspace=other&provider=claude&account=" +
              claudeId,
          ],
          [
            "/api/board/project/team/edit",
            { op: "header", key: "roles", text: "x" },
          ],
          [
            "/api/board/project/other/edit",
            { op: "workspace-brief", vision: "x" },
          ],
          ["/api/rays/other/settings", { maxSteps: 5 }],
          ["/api/rays/other/people"],
          ["/api/rays/other/projects"],
          ["/api/board/folders"],
          ["/api/board/repository-folders", {}],
          ["/api/board/team-address"],
          ["/api/board/model-defaults", { claude: {} }],
          ["/api/projects/create", { name: "mine" }],
          ["/api/rays/team/chatgpt-plan", { action: "connect" }],
          ["/api/rays/team/remote-services"],
          ["/api/rays/team/settings", { confirm: "team" }, "DELETE"],
          [
            "/api/rays/team/people",
            { action: "access", id: bobId, fullAccess: true },
          ],
          [
            "/api/rays/team/people",
            { action: "access", id: annId, fullAccess: true },
          ],
          [
            "/api/rays/team/people",
            {
              action: "add",
              name: "Dan",
              username: "dan-team",
              password: "temporary-two",
              fullAccess: true,
            },
          ],
          [
            "/api/rays/team/projects/" + project + "/tasks",
            {
              id: crypto.randomUUID(),
              text: "A card with a command",
              script: "id",
            },
          ],
        ];
        for (const [url, body, method] of refused)
          expect([url, body, (await call(url, body, method)).status]).toEqual([
            url,
            body,
            403,
          ]);
        expect(
          (await people()).filter((p) => p.fullAccess).map((p) => p.name),
        ).toEqual(["Ann"]);
        expect((await bob.ask("/settings")).status).toBe(403);
        expect((await bob.ask("/people")).status).toBe(403);

        // Remove with a click; the workspace goes back to what the owner gave it.
        await tab.evaluate(
          (id) =>
            [
              ...document.querySelectorAll<HTMLButtonElement>(
                '[data-subscription="codex:' + id + '"] button',
              ),
            ]
              .find((b) => b.textContent === "Remove")!
              .click(),
          gptId,
        );
        await says("Removed ann-gpt@example.test");
        expect(state().accounts.some((a: any) => a.id === gptId)).toBe(false);

        // The login goes, the subscription stays the workspace's and never becomes the owner's.
        expect(
          (await post("/people", { action: "revoke", id: annId })).status,
        ).toBe(200);
        const after: [string, number, string][] = [];
        for (const url of [
          "/settings",
          "/people",
          "/projects",
          "/chats/" + chat.id,
        ]) {
          const r = await ann.ask(url);
          after.push([url, r.status, (await r.text()).slice(0, 160)]);
        }
        for (const [url, status] of after)
          expect([url, status === 401 || status === 403]).toEqual([url, true]);
        expect(
          state().accounts.find((a: any) => a.id === claudeId).workspace,
        ).toBe("team");
        expect(state().active).toEqual({});
        expect(errors).toEqual([]);
      },
    ),
  60_000,
);
