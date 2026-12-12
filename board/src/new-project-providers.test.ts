import { expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createNewProject, providerStatus, validateProject } from "./new-project.ts";

test("provider status: Claude falls back from the relay to the login; a silent provider times out", async () => {
  const calls: string[] = [];
  const out = await providerStatus(async (cfg) => {
    calls.push(cfg.provider + ":" + cfg.auth);
    if (cfg.provider === "codex") return new Promise(() => {});
    return cfg.auth === "oauth" ? { ok: true, model: "claude-x", detail: "answered" } : { ok: false, model: "claude-x", detail: "relay down" };
  }, 50, () => null);
  expect(calls).toEqual(["claude:relay", "codex:oauth", "claude:oauth"]);
  expect(out).toEqual([
    { provider: "claude", auth: "oauth", ok: true, model: "claude-x", detail: "answered" },
    { provider: "codex", auth: "oauth", ok: false, model: "", detail: "no answer in 0 s" },
  ]);
});

test("a new workspace saves its selected reply language", async () => {
  const root = mkdtempSync(path.join(tmpdir(), "apetown-language-"));
  try {
    const body = { name: "taman", mission: "Garden planner", purpose: "Plan garden beds", provider: "codex", replyLanguage: "id" };
    expect(() => validateProject(root, { ...body, replyLanguage: "invalid" })).toThrow("supported reply language");
    expect(validateProject(root, { ...body, replyLanguage: undefined }).cfg.replyLanguage).toBeUndefined();
    const result = await createNewProject(root, body, {
      testConnection: async () => ({ ok: true, model: "test-model", detail: "" }),
    });
    const config = JSON.parse(readFileSync(path.join(root, result.ray, ".board", "harness.json"), "utf8"));
    expect(config.replyLanguage).toBe("id");
    expect(config.workflow).toBe("delivery");
    expect(existsSync(path.join(root, result.ray, ".board", "harness"))).toBe(false);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('connected ChatGPT account is selected without launching CLIs, checked on create and saved without credentials', async () => {
  const root = mkdtempSync(path.join(tmpdir(), 'new-workspace-'));
  try {
    let probes=0;
    const choices=await providerStatus(async () => { probes++; throw Error('CLI invoked'); },50,()=>({connected:true,email:'not-returned@example.org'}));
    expect(probes).toBe(0);
    const pick=choices[0]!;
    expect(pick).toMatchObject({provider:'codex',auth:'chatgpt-plan',ok:true});
    expect(JSON.stringify(choices)).not.toContain('@');
    const body={name:'garden',mission:'Plan a garden',provider:pick.provider,auth:pick.auth};
    expect(()=>validateProject(root,{...body,provider:'claude'})).toThrow('sign-in');
    await expect(createNewProject(root,body,{testConnection:async()=>({ok:false,model:'',detail:'Expired'})})).rejects.toThrow('Expired');
    expect(existsSync(path.join(root,'garden'))).toBe(false);
    const result=await createNewProject(root,body,{testConnection:async cfg=>{
      expect(cfg).toEqual({provider:'codex',auth:'chatgpt-plan',model:pick.model});
      return {ok:true,model:cfg.model,detail:'answered'};
    }});
    expect(JSON.parse(readFileSync(path.join(root,result.ray,'.board/harness.json'),'utf8'))).toEqual({provider:'codex',auth:'chatgpt-plan',model:pick.model,workflow:'delivery'});
  } finally { rmSync(root,{recursive:true,force:true}); }
});
