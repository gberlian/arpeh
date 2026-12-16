import { expect, test } from "bun:test";
import { createHash, generateKeyPairSync, sign } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { handleChatGPTPlan, chatGPTPlanCallback } from "../chatgpt-plan-routes.ts";
import { readConfig } from "./provider.ts";
import { chatGPTAccessToken, chatGPTPlanModels, chatGPTPlanProfile, finishChatGPTSignIn, startChatGPTSignIn } from "./chatgpt-plan.ts";

test("Apetown signs in independently, verifies identity, and serializes token rotation", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "apetown-plan-"));
  const before = process.env.APETOWN_HOME;
  process.env.APETOWN_HOME = dir;
  try {
    const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength:2048 });
    const encode = (value:unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
    const url = new URL(startChatGPTSignIn("demo", 5197));
    expect(url.origin).toBe("https://auth.openai.com");
    expect(url.searchParams.get("client_id")).toBe("dynamic_agent_client");
    expect(url.searchParams.get("redirect_uri")).toBe("http://127.0.0.1:5197/auth/chatgpt/callback");
    const scope = url.searchParams.get("scope")!;
    expect(scope.split(" ")).toContain("chatgpt.tokens.use.direct");
    const verified = encode({ alg:"RS256", kid:"test" }) + "." + encode({
      iss:url.origin, aud:"demo-client", sub:"user-123", email:"demo@example.com", exp:Date.now() / 1000 + 300,
      nonce:url.searchParams.get("nonce"),
    });
    const jwt = verified + "." + sign("sha256", Buffer.from(verified), privateKey).toString("base64url");
    let refreshed = 0;
    const fetcher = (async (endpoint:string, init:RequestInit) => {
      if (endpoint.endsWith("/jwks.json")) return Response.json({ keys:[{ kid:"test", ...publicKey.export({format:"jwk"}) }] });
      if (endpoint.endsWith("/v1/models")) {
        expect(new Headers(init.headers).get("Authorization")).toBe("Bearer next-access");
        return Response.json({ models:[
          { slug:"gpt-plan", display_name:"GPT Plan", visibility:"list" },
          { slug:"hidden", visibility:"hidden" },
        ] });
      }
      expect(endpoint).toBe("https://auth.openai.com/api/accounts/oauth/token");
      const form = new URLSearchParams(String(init.body));
      expect(form.get("client_id")).toBe("demo-client");
      expect(form.get("resource")).toBe("https://api.openai.com/v1");
      if (form.get("grant_type") === "refresh_token") {
        expect(form.get("refresh_token")).toBe("fixture-refresh");
        refreshed++;
        return Response.json({ access_token:"next-access", refresh_token:"next-refresh", expires_in:3600 });
      }
      expect(form.get("redirect_uri")).toBe(url.searchParams.get("redirect_uri"));
      expect(createHash("sha256").update(form.get("code_verifier")!).digest("base64url")).toBe(url.searchParams.get("code_challenge")!);
      return Response.json({ access_token:"fixture-access", refresh_token:"fixture-refresh", expires_in:1, scope, id_token:jwt });
    }) as typeof fetch;
    const callback = new URLSearchParams({ state:url.searchParams.get("state")!, client_id:"demo-client", code:"fixture-code" });
    await expect(finishChatGPTSignIn(new URLSearchParams({ state:"wrong" }),fetcher)).rejects.toThrow("expired");
    expect(await finishChatGPTSignIn(callback,fetcher)).toBe("demo");
    await expect(finishChatGPTSignIn(callback,fetcher)).rejects.toThrow("expired");
    expect(chatGPTPlanProfile()).toEqual({ connected:true, email:"demo@example.com" });
    if (process.platform !== "win32") expect(statSync(path.join(dir,"chatgpt-plan","profile.json")).mode & 0o777).toBe(0o600);
    expect(await Promise.all([chatGPTAccessToken(fetcher),chatGPTAccessToken(fetcher)])).toEqual(["next-access","next-access"]);
    expect(refreshed).toBe(1);
    expect(await chatGPTPlanModels(fetcher)).toEqual([{ id:"gpt-plan", name:"GPT Plan" }]);
    const reconnect = new URL(startChatGPTSignIn("demo",5197));
    expect(reconnect.searchParams.get("client_id")).toBe("demo-client");
    expect(reconnect.searchParams.get("ext_agent_host_id")).toBe(url.searchParams.get("ext_agent_host_id"));
    expect(reconnect.searchParams.get("state")).not.toBe(url.searchParams.get("state"));
  } finally {
    if (before === undefined) delete process.env.APETOWN_HOME;
    else process.env.APETOWN_HOME = before;
    rmSync(dir,{ recursive:true, force:true });
  }
});

test("Connect AI activates ChatGPT on a fresh workspace and can reuse the account after sign-in", async () => {
  const root = mkdtempSync(path.join(tmpdir(), "arpeh-first-"));
  const before = process.env.APETOWN_HOME, realFetch = globalThis.fetch;
  process.env.APETOWN_HOME = root;
  try {
    const names = ["fresh", "second"];
    for (const name of names) mkdirSync(path.join(root, name));
    const request = (name: string, action?: string, trusted = true) => handleChatGPTPlan(new Request(`http://127.0.0.1:5195/api/rays/${name}/chatgpt-plan`,
      action ? {method:"POST", body:JSON.stringify({action})} : undefined), root, names, 5195, trusted);
    expect((await request("fresh", "connect", false)).status).toBe(403);
    expect((await request("missing", "direct")).status).toBe(404);
    expect((await request("fresh", "direct")).status).toBe(409);
    expect(readConfig(root, "fresh")).toBeNull();
    const url = new URL((await (await request("fresh", "connect")).json()).url);
    expect(url.searchParams.get("redirect_uri")).toBe("http://127.0.0.1:5195/auth/chatgpt/callback");
    const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength:2048 });
    const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
    const claims = encode({ alg:"RS256", kid:"fixture" }) + "." + encode({ iss:url.origin, aud:"owner", sub:"abc", exp:Date.now()/1000+300, nonce:url.searchParams.get("nonce") });
    const jwt = claims + "." + sign("sha256", Buffer.from(claims), privateKey).toString("base64url");
    let models = ["gpt-5.6-old", "gpt-other", "gpt-6.2-sol"];
    globalThis.fetch = (async (endpoint: string) => {
      if (endpoint.endsWith("/oauth/token")) return Response.json({ access_token:"fixture", refresh_token:"refresh", expires_in:3600, scope:url.searchParams.get("scope"), id_token:jwt });
      if (endpoint.endsWith("/jwks.json")) return Response.json({ keys:[{ kid:"fixture", ...publicKey.export({format:"jwk"}) }] });
      if (endpoint.endsWith("/v1/models")) return Response.json({ models:models.map(slug => ({slug, visibility:"list"})) });
      throw Error("Unexpected provider request");
    }) as typeof fetch;
    const query = new URLSearchParams({state:url.searchParams.get("state")!, client_id:"owner", code:"code"});
    const response = await chatGPTPlanCallback(query, root, names);
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe("/board/p/fresh?workspaceSettings=1&gpt=direct");
    expect(readConfig(root, "fresh")).toMatchObject({ provider:"codex", auth:"chatgpt-plan", model:"gpt-6.2-sol", workflow:"delivery" });
    expect(await (await request("fresh")).json()).toMatchObject({available:true, active:true, connected:true});
    expect(readConfig(root, "second")).toBeNull();
    models = ["gpt-5.6-old"];
    expect((await request("second", "direct")).status).toBe(409);
    expect(readConfig(root, "second")).toBeNull();
    models.push("gpt-other");
    expect(await (await request("second", "direct")).json()).toMatchObject({available:true, active:true, connected:true});
    expect(readConfig(root, "second")?.model).toBe("gpt-other");
    const file = path.join(root, "second", ".board", "harness.json");
    writeFileSync(file, "bad json");
    expect((await request("second", "direct")).status).toBe(409);
    expect(readFileSync(file,"utf8")).toBe("bad json");
  } finally {
    globalThis.fetch = realFetch;
    if (before === undefined) delete process.env.APETOWN_HOME;
    else process.env.APETOWN_HOME = before;
    rmSync(root,{recursive:true,force:true});
  }
});
