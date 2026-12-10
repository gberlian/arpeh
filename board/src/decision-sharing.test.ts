import { expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { ask, DecisionService } from "./decisions.ts";
import { DecisionSharing } from "./decision-sharing.ts";

test("a link shares one decision and collects independent responses until it closes or is revoked", async () => {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), "decision-link-")));
  try {
    const workspace = path.join(root, "demo"), origin = "https://guest.example.test";
    mkdirSync(workspace);
    writeFileSync(path.join(workspace, "GOALS.md"), "# Demo\n");
    const d = ask(workspace, "Launch theme", "What should we use?", [{ key:"blue", label:"Blue" }], false);
    const privateDecision = ask(workspace, "Private question", "Who is invited?", [{ key:"team", label:"Team" }]);
    const decisions = new DecisionService(root);
    const config = { dataDir:root, origin, secret:randomUUID() };
    const shares = new DecisionSharing(decisions, config);
    const owner = (op: string, allowed = true) => shares.owner(new Request("http://localhost/api/decisions/share", {
      method:"POST", headers:{ "content-type":"application/json" }, body:JSON.stringify({ op, ray:"demo", id:d.id }),
    }), allowed);
    expect((await owner("create", false)).status).toBe(403);
    const { url } = await (await owner("create")).json();
    expect((await (await owner("create")).json()).url).toBe(url);
    const link = new URL(url);
    expect(link.origin).toBe(origin);
    expect(link.pathname).toBe("/shared/decision");
    const token = link.hash.slice(1);
    const restored = new DecisionSharing(decisions, config);
    const guest = (suffix: string, answer?: object, secret = token) => restored.guest(new Request(origin + "/shared/decision" + suffix, {
      method:answer ? "POST" : "GET",
      headers:{ authorization:"Bearer " + secret, "content-type":"application/json" },
      body:answer ? JSON.stringify(answer) : undefined,
    }));
    expect((await guest("/item", undefined, ""))?.status).toBe(404);
    expect(await (await guest("/item?decision=" + privateDecision.id))?.json()).toMatchObject({ title:d.title, closed:false });
    expect((await guest("/image?path=GOALS.md"))?.status).toBe(404);
    const first = { responseId:randomUUID(), name:"Ada", answer:{ key:"", note:"Lavender" } };
    expect((await guest("/item", first))?.status).toBe(201);
    expect((await guest("/item", first))?.status).toBe(200);
    expect((await guest("/item", { responseId:randomUUID(), name:"Lin", answer:{ key:"blue", note:"" } }))?.status).toBe(201);
    expect(decisions.list(["demo"], [d.id])[0]?.answer).toBeUndefined();
    const { responses } = await (await owner("read")).json();
    expect(responses.map((row: {name: string}) => row.name)).toEqual(["Ada", "Lin"]);
    expect(decisions.answer("demo", d.id, "", "Turquoise")).toMatchObject({ key:"", note:"Turquoise" });
    expect(await (await guest("/item"))?.json()).toMatchObject({ closed:true });
    expect((await guest("/item", first))?.status).toBe(409);
    expect((await owner("revoke")).status).toBe(200);
    expect((await guest("/item"))?.status).toBe(404);
    expect((await (await owner("read")).json()).responses).toHaveLength(2);
  } finally { rmSync(root, { recursive:true, force:true }); }
});

test("a public decision link has an opaque path and only works on its workspace hostname", async () => {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), "decision-alias-")));
  try {
    const workspace = path.join(root, "velenia"), host = "velenia.arpeh.xyz", otherHost = "other.arpeh.xyz";
    mkdirSync(workspace);
    writeFileSync(path.join(workspace, "GOALS.md"), "# Velenia\n");
    const d = ask(workspace, "Launch theme", "What should we use?", [{ key:"blue", label:"Blue" }]);
    const decisions = new DecisionService(root);
    const privateOrigin = "https://legacy.example.test";
    const base = { dataDir:root, origin:privateOrigin, secret:randomUUID() };
    const privateShares = new DecisionSharing(decisions, base);
    const config = { ...base, domains:{ velenia:host, other:otherHost } };
    const shares = new DecisionSharing(decisions, config);
    const owner = (op: string, service = shares) => service.owner(new Request("http://localhost/api/decisions/share", {
      method:"POST", headers:{ "content-type":"application/json" }, body:JSON.stringify({ op, ray:"velenia", id:d.id }),
    }), true);
    const privateLink = new URL((await (await owner("create", privateShares)).json()).url);
    const publicLink = new URL((await (await owner("create")).json()).url);
    expect(publicLink.origin).toBe("https://" + host);
    expect(publicLink.pathname).toMatch(/^\/decisions\/[\w-]{22}$/);
    expect(publicLink.hash).toBe("");
    expect((await (await owner("create")).json()).url).toBe(publicLink.href);
    const restored = new DecisionSharing(decisions, config);
    const publicReq = (hostname: string, pathname: string, answer?: object, origin = publicLink.origin) =>
      restored.publicGuest(new Request("http://" + hostname + pathname, {
        method:answer ? "POST" : "GET",
        headers:{ host:hostname, origin, "content-type":"application/json" },
        body:answer ? JSON.stringify(answer) : undefined,
      }));
    const page = await publicReq(host, publicLink.pathname);
    expect(page.status).toBe(200);
    expect(page.headers.get("referrer-policy")).toBe("no-referrer");
    expect((await publicReq(host, "/decisions/" + d.id)).status).toBe(404);
    expect((await publicReq(otherHost, publicLink.pathname + "/item")).status).toBe(404);
    expect((await publicReq(host, "/api/decisions")).status).toBe(404);
    expect((await publicReq(host, "/shared/decision")).status).toBe(404);
    expect(await (await publicReq(host, publicLink.pathname + "/item")).json()).toMatchObject({ title:d.title, closed:false });
    const answer = { responseId:randomUUID(), name:"Ada", answer:{ key:"blue", note:"" } };
    expect((await publicReq(host, publicLink.pathname + "/item", answer, "https://" + otherHost)).status).toBe(403);
    expect((await publicReq(host, publicLink.pathname + "/item", answer)).status).toBe(201);
    const oldItem = () => restored.guest(new Request(privateOrigin + "/shared/decision/item", {
      headers:{ authorization:"Bearer " + privateLink.hash.slice(1) },
    }));
    expect((await oldItem())?.status).toBe(200);
    expect((await owner("revoke")).status).toBe(200);
    expect((await oldItem())?.status).toBe(404);
    expect((await publicReq(host, publicLink.pathname)).status).toBe(404);
    const next = await (await owner("create")).json();
    expect(next.url).not.toBe(publicLink.href);
    expect(next.responses).toHaveLength(1);
  } finally { rmSync(root, { recursive:true, force:true }); }
});
