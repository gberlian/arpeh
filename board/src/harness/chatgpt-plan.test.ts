import { expect, test } from "bun:test";
import { createHash, generateKeyPairSync, sign } from "node:crypto";
import { mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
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
      expect(createHash("sha256").update(form.get("code_verifier")!).digest("base64url")).toBe(url.searchParams.get("code_challenge"));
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
