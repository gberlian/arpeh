import { test, expect } from "bun:test";
import { writeFileSync } from "node:fs";
import { $ } from "bun";
import { withTwoBoards } from "./two-boards-fixture.ts";

test("Owner Push pulls exactly one review without touching main, other branches, or uncommitted files", async () => {
  await withTwoBoards(async ({ near, far, site, infra }) => {
    const make = async (host: string, workspace: string, project: string) => {
      const url =
        host + "/api/rays/" + workspace + "/projects/" + project + "/code";
      const read = async () => ((await (await fetch(url)).json()) as any).repo;
      const repo = (await read()).path;
      const git = async (...args: string[]) =>
        (
          await $`git -C ${repo} -c user.name=Test -c user.email=t@test ${args}`
            .quiet()
            .text()
        ).trim();
      return {
        url,
        read,
        git,
        place: {
          workspace,
          project,
          repository: repo,
          title: workspace,
          branch: "main",
        },
      };
    };
    const local = await make(near.owner, "team", site.project),
      server = await make(far.owner, "away", infra.project);
    const retiredTip = await local.git("rev-parse", "HEAD");
    const pair = {
      retiredTip,
      local: local.place,
      server: server.place,
      board: "server",
      origin: server.place.repository,
    };
    const enable = () => {
      for (const [team, side] of [
        [near, "local"],
        [far, "server"],
      ] as const)
        writeFileSync(
          team.dir + "/data/repository-links.json",
          JSON.stringify([{ ...pair, side }]),
        );
    };
    const action = async (push = true) => {
      const r = await near.post(
        "/projects/" + site.project + "/code",
        push ? { push: true } : { pull: true },
      );
      return { ...((await r.json()) as any), status: r.status };
    };
    // Give the two starting tips distinct identities even when created in the same second.
    await server.git("commit", "--allow-empty", "-qm", "Shared base");
    await local.git("remote", "add", "origin", server.place.repository);
    await local.git("fetch", "origin");
    await local.git("switch", "-c", "work", "origin/main");
    local.place.branch = "work";
    await local.git("branch", "topic/a");
    await server.git("branch", "topic/b");
    const base = await server.git("rev-parse", "main");
    enable();
    const edit = async (repo: typeof server, name: string) => {
      writeFileSync(repo.place.repository + "/" + name, name);
      await repo.git("add", name);
      await repo.git("commit", "-qm", name);
      return await repo.git("rev-parse", "HEAD");
    };
    // Finish editing before the turn. Its post-turn checks also refresh the checkout;
    // they must not race a new commit between the Push snapshot and our Git read.
    const commit = await edit(local, "cis");
    await site.say("Check the new checkout");
    await site.received();
    const next = near.board + "/harness/chats/" + site.chat + "/checkout";
    expect((await $`git -C ${next} rev-parse HEAD`.text()).trim()).toBe(commit);
    expect(await local.git("rev-parse", "apetown-chat/" + site.chat)).toBe(
      retiredTip,
    );
    expect((await $`git -C ${next} branch --show-current`.text()).trim()).toBe(
      "apetown-chat/" + site.chat + "-linked",
    );
    const card = crypto.randomUUID();
    const route = "/projects/" + site.project;
    expect(
      (
        await near.post(route + "/tasks", {
          id: card,
          name: "CIS",
          text: "CIS works",
        })
      ).ok,
    ).toBe(true);
    const topic = (await (
      await near.post(route + "/topics", { card })
    ).json()) as any;
    writeFileSync(server.place.repository + "/draft", "keep");
    const review = "mac/" + site.project + "/work";
    expect(await action()).toMatchObject({
      status: 200,
      note: `Server pulled ${commit.slice(0, 10)} for review. Live main unchanged.`,
    });
    expect(await server.git("rev-parse", review)).toBe(commit);
    expect(await server.git("rev-parse", "main")).toBe(base);
    expect(await server.git("status", "--porcelain")).toBe("?? draft");
    expect(await server.git("for-each-ref", "refs/arpeh/inbox")).toBe("");
    for (const repo of [local, server]) {
      const { link } = await repo.read();
      expect(link.status).toBe("Synced for review");
      for (const [side, item] of [
        ["local", local],
        ["server", server],
      ] as const) {
        expect(link[side]).toMatchObject(item.place);
        expect(
          link[side].branches.map((r: any) => r.name + " " + r.hash).join("\n"),
        ).toBe(
          await item.git(
            "for-each-ref",
            "--format=%(refname:lstrip=2) %(objectname)",
            "refs/heads/",
          ),
        );
      }
    }
    for (const [host, ray, id] of [
      [near.owner, "team", site.chat],
      [near.owner, "team", topic.id],
      [far.owner, "away", infra.chat],
    ]) {
      const page = await (await fetch(host + "/board/p/" + ray)).text();
      const token = JSON.parse(
        /id="board-page-data">([^<]+)/.exec(page)![1],
      ).token;
      const context = (await (
        await fetch(host + "/api/rays/" + ray + "/chats/" + id + "/context", {
          method: "POST",
          headers: {
            origin: host,
            "x-decision-token": token,
            "content-type": "application/json",
          },
          body: "{}",
        })
      ).json()) as any;
      for (const label of [
        review,
        commit.slice(0, 10),
        site.project,
        infra.project,
        "Here: " + (ray === "team" ? "local" : "server"),
      ])
        expect(context.facts).toContain(label);
    }
    expect(
      (
        await near.ann.ask("/projects/" + site.project + "/code", {
          push: true,
        })
      ).ok,
    ).toBe(false);
    for (const [team, place] of [
      [near, local.place],
      [far, server.place],
    ] as const) {
      const p = await team.browser.newPage();
      p.setDefaultTimeout(7000);
      await p.setViewport({ width: 1440, height: 900 });
      await p.goto(
        team.owner +
          "/board/p/" +
          place.workspace +
          "?project=" +
          place.project,
      );
      await p.locator(".page-tools:not([open]) > summary").click();
      await p.locator(".page-facts [data-open-list=code]").click();
      await p.waitForSelector("[data-repository-link]", { visible: true });
      for (const side of ["local", "server"])
        await p.click("[data-repo-side=" + side + "] summary");
      const summary = await p.$eval(
        "[data-repository-link]",
        (e) => (e as HTMLElement).innerText,
      );
      for (const label of [
        "Synced for review",
        "topic/a",
        "topic/b",
        review,
        commit.slice(0, 10),
      ])
        expect(summary).toContain(label);
      await p.close();
    }
    expect((await action()).status).toBe(200);
    const moved = await edit(server, "velenie");
    expect((await action()).error).toContain("Pull first");
    expect((await action(false)).error).toContain("Both copies");
    expect(await local.git("rev-parse", "HEAD")).toBe(commit);
    expect(await server.git("rev-parse", "main")).toBe(moved);
    await local.git("switch", "-c", "other", "main");
    expect((await action()).error).toContain("Select work");
    await local.git("switch", "work");
    await local.git("rebase", "origin/main");
    expect((await action()).error).toContain("Server review not updated");
    expect(await server.git("rev-parse", review)).toBe(commit);
    await local.git("branch", "incoming", base);
    await local.git("switch", "incoming");
    local.place.branch = "incoming";
    enable();
    writeFileSync(local.place.repository + "/draft-local", "draft");
    expect((await action(false)).status).toBe(200);
    expect(await local.git("rev-parse", "HEAD")).toBe(moved);
    expect(await local.git("status", "--porcelain")).toBe("?? draft-local");
    expect((await action()).note).toContain("same commit");
    await local.git(
      "remote",
      "set-url",
      "--push",
      "origin",
      near.dir + "/elsewhere",
    );
    expect((await action()).error).toContain("Origin");
  });
}, 60000);
