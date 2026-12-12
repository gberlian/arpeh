/** @jsxImportSource tradjs/client */
import { render } from "tradjs/client";
import { pageData } from "./page-data";

type Data = { staging: boolean; source: boolean; api: string; path: string; project: { id: string; title: string }; name: string; document: string };
type Turn = { id: string; text: string; reply?: string; error?: string; release?: { revision: string } };
type Requirement = { text: string; detail?: string; status: string };
const data = pageData() as Data;
const root = document.getElementById("app")!;
let tab = data.document ? "documents" : "chat", turns: Turn[] = [], requirements: Requirement[] = [], files: string[] = [];
let selected = data.document, text = "", error = "", busy = false, sending = false, draft = "";
let timer: ReturnType<typeof setTimeout> | undefined, generation = 0;
const docUrl = (file: string) => `${data.path}?${new URLSearchParams({ doc: `repo:${data.project.id}/${file}` })}`;

async function get<T>(route: string): Promise<T> {
  const response = await fetch(data.api + route, { cache: "no-store" });
  if (response.status === 403) { location.replace("/sign-in"); throw Error("Sign in again."); }
  if (!response.ok) throw Error(route.startsWith("/document?") ? "Document not found." : "Could not load this project section.");
  return response.json();
}
function draw() {
  render(<>
    <header><div><small>{data.name} · Project access</small><h1>{data.project.title}</h1></div><div><a href="/account/password">Change password</a><form method="post" action="/api/board/logout"><button type="submit">Sign out</button></form></div></header>
    <nav aria-label="Project sections">
      <button type="button" aria-pressed={tab === "chat"} onClick={() => void open("chat")}>Chat</button>
      <button type="button" aria-pressed={tab === "documents"} onClick={() => void open("documents")}>Documents</button>
      <button type="button" aria-pressed={tab === "requirements"} onClick={() => void open("requirements")}>Requirements</button>
    </nav>
    {error ? <p role="alert">{error}</p> : null}
    {tab === "chat" ? <section aria-label="Project chat">
      <small>{data.source ? 'Ask a question, or describe a change to publish on staging. Only a verified release confirms deployment.' : data.staging ? 'Ask for a staging background color, e.g. “make red background”. Only a verified release confirms the change.' : 'The assistant can read project documents and requirements but cannot make changes.'}</small>
      {turns.map(turn => <div key={turn.id}><article><strong>{data.name}</strong>{"\n"}{turn.text}</article>{turn.reply || turn.error ? <article><strong title={turn.release?.revision}>{turn.release ? "Verified staging release" : "Project assistant"}</strong>{"\n"}{turn.reply || turn.error}</article> : null}</div>)}
      {busy ? <p role="status">Waiting for the assistant…</p> : null}
      <form onSubmit={send}><label>Message<textarea name="text" maxLength={16000} value={draft} onInput={(e: Event) => { draft = (e.currentTarget as HTMLTextAreaElement).value; }} required /></label><button type="submit" disabled={busy || sending}>Send</button></form>
    </section> : tab === "documents" ? <section aria-label="Project documents">
      <ul>{files.map(file => <li key={file}><a href={docUrl(file)}>{file}</a></li>)}</ul>
      {selected && text ? <><h2>{selected}</h2><pre>{text}</pre></> : files.length ? null : <p>No project documents.</p>}
    </section> : <section aria-label="Project requirements">
      {requirements.length ? <ul>{requirements.map((item, i) => <li key={i}>{item.text} · {item.status}{item.detail ? <p>{item.detail}</p> : null}</li>)}</ul> : <p>No project requirements.</p>}
    </section>}
  </>, root);
}
async function loadChat(id: number) {
  const latest = await get<{ turns: Turn[]; busy: boolean }>("");
  if (generation !== id) return;
  ({ turns, busy } = latest);
  if (busy) timer = setTimeout(() => void loadChat(id).catch(failed), 700);
  draw();
}
function failed(cause: unknown) { error = cause instanceof Error ? cause.message : "Could not load this project."; draw(); }
async function open(next: string, file = "") {
  const id = ++generation;
  clearTimeout(timer);
  tab = next; selected = file; text = ""; error = "";
  if (!file && location.search) history.replaceState(null, "", data.path);
  draw();
  try {
    if (next === "chat") await loadChat(id);
    else if (next === "documents") {
      const docs = await get<{ files: string[] }>("/documents");
      if (generation !== id) return;
      files = docs.files;
      if (file) {
        const document = await get<{ text: string }>(`/document?${new URLSearchParams({ path: file })}`);
        if (generation !== id) return;
        text = document.text;
      }
    } else {
      const status = await get<{ requirements: Requirement[] }>("/requirements");
      if (generation !== id) return;
      requirements = status.requirements;
    }
    draw();
  } catch (cause) { if (generation === id) failed(cause); }
}
async function send(event: Event) {
  event.preventDefault();
  if (busy || sending || !draft.trim()) return;
  const message = draft; const id = generation;
  sending = true; error = ""; draw();
  try {
    const response = await fetch(data.api, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text: message }) });
    if (response.status === 403) { location.replace("/sign-in"); return; }
    if (!response.ok) throw Error((await response.json()).error ?? "Could not send the message.");
    if (draft === message) draft = "";
    if (id === generation) await loadChat(id);
  } catch (cause) { failed(cause); }
  finally { sending = false; draw(); }
}
void open(tab, selected);
