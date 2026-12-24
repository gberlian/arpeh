import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { DecisionError, MAX_ANSWER_BYTES, rayFolder, safeImage, validateAnswer, type Decision, type DecisionAnswer, type DecisionService } from "./decisions.ts";
import { atomicWrite } from "./harness/tasks.ts";
import { SHARED_DECISION_PAGE } from "./shared-decision-page.ts";

const OWNER_PATH = "/api/decisions/share";
const GUEST_PATH = "/shared/decision";
const PUBLIC_PATH = /^\/decisions\/([A-Za-z0-9_-]{22})(?:\/(item|image))?$/;
const DOMAIN = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/;
const RESPONSE_ID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
type Scope = { ray: string; id: string };
type GuestResponse = { id: string; name: string; answer: DecisionAnswer };
type ShareState = { nonce?: string; publicId?: string; responses: GuestResponse[] };
type ShareGrant = Scope & { field: "nonce" | "publicId"; token: string };
type ShareOptions = { dataDir: string; secret: string; origin?: string; domains?: Record<string, string> };

const unavailable = () => new DecisionError(404, "This decision link is unavailable.");

function errorResponse(error: unknown) {
  if (error instanceof DecisionError) return Response.json({ error: error.message }, { status:error.status });
  console.error("Decision sharing:", error);
  return Response.json({ error:"Could not open decision sharing." }, { status:500 });
}

async function bodyObject(req: Request): Promise<Record<string, unknown>> {
  if (req.headers.get("content-type")?.split(";")[0] !== "application/json")
    throw new DecisionError(415, "Expected a JSON request.");
  const text = await req.text();
  if (Buffer.byteLength(text) > MAX_ANSWER_BYTES) throw new DecisionError(413, "Answer is too large.");
  const value = JSON.parse(text);
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new DecisionError(400, "Invalid request.");
  return value;
}

export class DecisionSharing {
  constructor(private decisions: DecisionService, private options: ShareOptions) {}

  private stateFile({ ray, id }: Scope) {
    const key = createHash("sha256").update(ray + "\0" + id).digest("hex");
    return path.join(this.options.dataDir, "decision-links", key + ".json");
  }
  private read(scope: Scope): ShareState {
    try { return JSON.parse(readFileSync(this.stateFile(scope), "utf8")); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return { responses:[] };
      throw error;
    }
  }
  private save(scope: Scope, state: ShareState) {
    const dest = this.stateFile(scope);
    mkdirSync(path.dirname(dest), { recursive:true, mode:0o700 });
    atomicWrite(dest, JSON.stringify(state));
  }
  private publicHost(ray: string) {
    const host = this.options.domains?.[ray];
    return typeof host === "string" && DOMAIN.test(host) ? host : undefined;
  }
  private aliasFile(token: string) {
    const key = createHash("sha256").update(token).digest("hex");
    return path.join(this.options.dataDir, "decision-links", "aliases", key + ".json");
  }
  private makePublic(scope: Scope, state: ShareState) {
    if (state.publicId) return;
    state.publicId = randomBytes(16).toString("base64url");
    const file = this.aliasFile(state.publicId);
    mkdirSync(path.dirname(file), { recursive:true, mode:0o700 });
    atomicWrite(file, JSON.stringify(scope));
    this.save(scope, state);
  }
  private publicGrant(host: string, token: string): ShareGrant {
    let scope: Scope;
    try { scope = JSON.parse(readFileSync(this.aliasFile(token), "utf8")); }
    catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") throw unavailable(); throw error; }
    if (this.publicHost(scope.ray) !== host || this.read(scope).publicId !== token) throw unavailable();
    return { ...scope, field:"publicId", token };
  }
  private decision(scope: Scope) {
    const folder = rayFolder(this.decisions.root, scope.ray);
    const item = this.decisions.list([scope.ray], [scope.id]).find(item => item.id === scope.id);
    if (!ID.test(scope.id) || !item?.decision) throw new DecisionError(404, "Decision not found.");
    return { item, decision:item.decision, folder };
  }
  private digest(payload: string) {
    return createHmac("sha256", this.options.secret).update("decision-share-v1." + payload).digest();
  }
  private link(scope: Scope, nonce: string) {
    const payload = Buffer.from(JSON.stringify([scope.ray, scope.id, nonce])).toString("base64url");
    return this.options.origin + GUEST_PATH + "#" + payload + "." + this.digest(payload).toString("base64url");
  }
  private guestScope(req: Request): ShareGrant {
    const auth = /^Bearer ([\w-]{1,450})\.([\w-]{43})$/.exec(req.headers.get("authorization") ?? "");
    if (auth) {
      const [_, payload, signature] = auth;
      if (timingSafeEqual(this.digest(payload!), Buffer.from(signature!, "base64url"))) {
        const [ray, id, nonce] = JSON.parse(Buffer.from(payload!, "base64url").toString());
        const scope = { ray, id };
        if (this.read(scope).nonce === nonce) return { ...scope, field:"nonce", token:nonce };
      }
    }
    throw unavailable();
  }

  async owner(req: Request, allowed: boolean): Promise<Response> {
    if (new URL(req.url).pathname !== OWNER_PATH || req.method !== "POST") return new Response(null, { status:405 });
    if (!allowed) return Response.json({ error:"Forbidden" }, { status:403 });
    try {
      const body = await bodyObject(req);
      if (typeof body.ray !== "string" || typeof body.id !== "string") throw new DecisionError(400, "Choose a decision.");
      const scope = { ray:body.ray, id:body.id }, { item } = this.decision(scope), state = this.read(scope);
      const host = this.publicHost(scope.ray);
      if (body.op === "create") {
        if (item.answer) throw new DecisionError(409, "This decision is closed.");
        if (host) this.makePublic(scope, state);
        else if (!this.options.origin) throw new DecisionError(409, "Set up the board’s guest address before sharing a decision.");
        else if (!state.nonce) {
          state.nonce = randomBytes(24).toString("base64url");
          this.save(scope, state);
        }
      } else if (body.op === "revoke") {
        if (state.nonce || state.publicId) {
          delete state.nonce;
          delete state.publicId;
          this.save(scope, state);
        }
      } else if (body.op !== "read") throw new DecisionError(400, "Unknown sharing action.");
      const url = host && state.publicId ? "https://" + host + "/decisions/" + state.publicId
        : state.nonce && this.options.origin ? this.link(scope, state.nonce) : null;
      return Response.json({ enabled:!!(host || this.options.origin), linked:!!(state.publicId || state.nonce), responses:state.responses, url });
    } catch (error) { return error instanceof SyntaxError ? Response.json({ error:"Invalid JSON." }, { status:400 }) : errorResponse(error); }
  }

  async guest(req: Request): Promise<Response | null> {
    const { pathname } = new URL(req.url);
    if (!this.options.origin || ![GUEST_PATH, GUEST_PATH + "/item", GUEST_PATH + "/image"].includes(pathname)) return null;
    if (pathname === GUEST_PATH) return req.method === "GET" ? sharedPage() : new Response(null, { status:405 });
    try {
      return await this.guestData(req, this.guestScope(req), pathname.endsWith("/image") ? "image" : "item");
    } catch (error) { return errorResponse(error); }
  }

  async publicGuest(req: Request): Promise<Response> {
    const url = new URL(req.url);
    const match = PUBLIC_PATH.exec(url.pathname);
    if (!match || req.headers.get("host") !== url.host) return errorResponse(unavailable());
    try {
      const grant = this.publicGrant(url.host, match[1]!);
      const kind = match[2];
      if (!kind) return req.method === "GET" ? sharedPage() : new Response(null, { status:405 });
      if (req.method === "POST" && req.headers.get("origin") !== "https://" + url.host)
        throw new DecisionError(403, "Open the decision link to send an answer.");
      return await this.guestData(req, grant, kind === "image" ? "image" : "item");
    } catch (error) { return errorResponse(error); }
  }

  private async guestData(req: Request, scope: ShareGrant, kind: "item" | "image") {
    try {
      if (kind === "item" && req.method === "POST") {
        const body = await bodyObject(req);
        const state = this.read(scope);
        if (state[scope.field] !== scope.token) throw unavailable();
        const { item, decision } = this.decision(scope);
        if (item.answer) throw new DecisionError(409, "This decision is closed.");
        if (typeof body.responseId !== "string" || !RESPONSE_ID.test(body.responseId) || typeof body.name !== "string" ||
            !body.name.trim() || body.name.length > 120 || body.name.includes("\0"))
          throw new DecisionError(400, "Enter your name.");
        if (state.responses.some(response => response.id === body.responseId)) return Response.json({ saved:true });
        const answer = validateAnswer({ ...body.answer as object, at:new Date().toISOString() }, decision);
        if (answer.key === "dismissed" || answer.answers && !Object.keys(answer.answers).length) throw new DecisionError(400, "Enter an answer.");
        state.responses.push({ id:body.responseId, name:body.name.trim(), answer });
        this.save(scope, state);
        return Response.json({ saved:true }, { status:201 });
      }
      if (req.method !== "GET") return new Response(null, { status:405 });
      const { item, decision, folder } = this.decision(scope);
      if (kind === "image") {
        const file = new URL(req.url).searchParams.get("path") ?? "";
        const options = [...decision.options, ...(decision.questions ?? []).flatMap(question => question.options ?? [])];
        if (!options.some(option => option.images?.includes(file))) throw new DecisionError(404, "Image not found.");
        const image = safeImage(folder, file);
        return new Response(readFileSync(image.file), { headers:{ "Content-Type":image.mime, "Content-Security-Policy":"default-src 'none'; sandbox" } });
      }
      const shared: Pick<Decision, "title" | "question" | "options" | "allowNote" | "questions"> = decision;
      const { title, question, options, allowNote, questions } = shared;
      return Response.json({ title, question, options, allowNote, questions, closed:!!item.answer });
    } catch (error) { return error instanceof SyntaxError ? Response.json({ error:"Invalid JSON." }, { status:400 }) : errorResponse(error); }
  }
}

function sharedPage() {
  return new Response(SHARED_DECISION_PAGE, { headers:{
    "Content-Type":"text/html; charset=utf-8", "Referrer-Policy":"no-referrer",
    "X-Robots-Tag":"noindex, nofollow", "Cache-Control":"no-store",
    "Content-Security-Policy":"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; img-src blob:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
  } });
}
