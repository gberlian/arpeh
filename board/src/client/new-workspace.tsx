/** @jsxImportSource tradjs/client */
import { enterAddsLine } from './touch';
import { render } from 'tradjs/client';
import { REPLY_LANGUAGES } from '../harness/reply-language';

/** Owner 23 Dec: New workspace opens over the page the owner is on, and Cancel, Escape and Back return to it untouched.
 * The workspace switcher, the home page and a board without workspaces share this form. */
type Post = (url: string, body: string, signal?: AbortSignal) => Promise<Response>;
type Provider = { provider: string; auth: string; ok: boolean };

const STYLE = `
#new-workspace-dialog, .new-workspace-inline { --board-control-size:max(16px,calc(16px * var(--font-scale,1))); font-size:var(--board-control-size); }
dialog#new-workspace-dialog { box-sizing:border-box; inset:var(--nw-top,0px) 0 var(--nw-bottom,0px); margin:auto; width:min(480px,calc(100vw - 32px)); max-width:none; max-height:calc(var(--nw-height,100dvh) - 32px); padding:0; overflow:hidden; }
dialog#new-workspace-dialog[open] { display:flex; }
.new-workspace-inline { max-width:480px; margin:8vh auto 0; }
.new-workspace { display:flex; flex-direction:column; flex:1; min-width:0; min-height:0; margin:0; }
.new-workspace h2 { flex:none; margin:0; padding:20px 20px 0; }
.nw-fields { display:grid; gap:14px; min-height:0; padding:14px 20px; overflow-y:auto; overscroll-behavior:contain; }
.new-workspace label { display:grid; gap:6px; min-width:0; margin:0; color:var(--mute); font-size:calc(13px * var(--font-scale,1)); }
.new-workspace :is(input,textarea,select) { box-sizing:border-box; width:100%; min-width:0; margin:0; padding:8px; border:1px solid var(--rule); border-radius:6px; background:var(--ink); color:var(--text); font:inherit; font-size:var(--board-control-size); }
.new-workspace textarea { resize:vertical; min-height:90px; line-height:1.45; }
.new-workspace [aria-invalid=true] { border-color:var(--hot); }
.nw-hint { color:var(--hot); }
.nw-more summary { width:max-content; padding:2px 0; color:var(--soft); font-size:calc(14px * var(--font-scale,1)); cursor:pointer; }
.nw-more summary:hover { color:var(--text); }
.nw-more > div { display:grid; gap:14px; padding-top:12px; }
.nw-foot { flex:none; display:grid; gap:10px; padding:6px 20px 20px; }
.nw-error { color:var(--hot); font-size:calc(14px * var(--font-scale,1)); overflow-wrap:anywhere; }
.nw-error:empty { display:none; }
.nw-actions { display:flex; align-items:center; justify-content:flex-end; gap:8px; }
.nw-status { flex:1; min-width:0; color:var(--mute); font-size:calc(13px * var(--font-scale,1)); }
.nw-status a { color:var(--hot); }
.new-workspace button { display:inline-flex; align-items:center; justify-content:center; gap:8px; flex:none; min-height:32px; padding:5px 10px; border:1px solid var(--rule); border-radius:6px; background:transparent; color:var(--text); font:inherit; cursor:pointer; }
.new-workspace button:hover { border-color:var(--mute); }
.new-workspace button[type=submit] { border-color:transparent; background:var(--done); color:var(--ink); font-weight:600; }
.nw-spin { display:none; width:12px; height:12px; border:2px solid currentColor; border-right-color:transparent; border-radius:50%; }
.new-workspace[aria-busy=true] .nw-spin { display:inline-block; animation:nw-spin .8s linear infinite; }
@keyframes nw-spin { to { transform:rotate(360deg); } }
@media (max-width:560px) {
  dialog#new-workspace-dialog { inset:auto 0 var(--nw-bottom,0px); width:100%; margin:0; max-height:var(--nw-height,100dvh); border-width:1px 0 0 !important; border-radius:14px 14px 0 0 !important; }
  .nw-foot { padding-bottom:max(16px,env(safe-area-inset-bottom)); }
  .nw-actions { flex-wrap:wrap; }
  .nw-status { flex-basis:100%; }
  .nw-status[data-empty] { display:none; }
  .new-workspace button { flex:1 1 auto; min-height:44px; white-space:nowrap; }
  .nw-more summary { padding:8px 0; }
}
`;
function addStyle() {
  if (document.getElementById('new-workspace-style')) return;
  document.head.append(Object.assign(document.createElement('style'), { id: 'new-workspace-style', textContent: STYLE }));
}

const STOP = new Set('a an the to for of and or in on at with my our your we i me that this which build make create want app tool'.split(' '));
/** The workspace name comes from the sentence: its first few meaningful words, joined by dashes, with a number when taken. */
export function workspaceName(text: string, taken: Set<string>) {
  const words = text.toLowerCase().replace(/[^a-z0-9-]/g, ' ').split(/ +/).filter(Boolean);
  const keep = words.filter(word => !STOP.has(word));
  const base = (keep.length ? keep : words).slice(0, 3).join('-').replace(/-+/g, '-').slice(0, 40).replace(/^-|-$/g, '');
  let name = base;
  for (let n = 2; base && taken.has(name); n++) name = base + '-' + n;
  return name;
}

/** Draws the form in `host`; without `cancel` it has no Cancel button. */
function mountForm(host: HTMLElement, post: Post, cancel: (() => void) | null) {
  addStyle();
  render(<form class='new-workspace' autocomplete='off'>
    <h2 id='new-workspace-title'>New workspace</h2>
    <div class='nw-fields'>
      <label>What do you want to build?<textarea name='mission' rows={3} maxlength='500' required placeholder='Describe what you want to make'></textarea></label>
      <label>Workspace name<input name='name' required pattern='[a-z0-9](-|[a-z0-9])*' maxlength='64' spellcheck='false' autocapitalize='none' /><small class='nw-hint' hidden>Lowercase letters, digits and dashes (up to 64).</small></label>
      <details class='nw-more'><summary>More options</summary><div>
        <label><span>Purpose <small>Optional</small></span><input name='purpose' maxlength='500' placeholder='Why does it matter?' /></label>
        <label>Reply language<select name='replyLanguage'>{Object.entries(REPLY_LANGUAGES).map(([code, label]) => <option key={code} value={code}>{label}</option>)}</select></label>
      </div></details>
    </div>
    <div class='nw-foot'>
      <output class='nw-error' aria-live='polite'></output>
      <div class='nw-actions'><span class='nw-status' aria-live='polite'><span></span> <a href='/board/connect' target='_blank' rel='noopener' hidden>Connect account</a></span>
        {cancel ? <button type='button' data-cancel=''>Cancel</button> : null}
        <button type='submit' disabled><span class='nw-spin' aria-hidden='true'></span>Create workspace</button></div>
    </div>
  </form>, host);
  const find = <T extends HTMLElement>(selector: string) => host.querySelector(selector) as T;
  const form = find<HTMLFormElement>('form'), mission = find<HTMLTextAreaElement>('[name=mission]'), name = find<HTMLInputElement>('[name=name]');
  const purpose = find<HTMLInputElement>('[name=purpose]'), language = find<HTMLSelectElement>('[name=replyLanguage]');
  const hint = find('.nw-hint'), error = find('.nw-error'), status = find('.nw-status'), connect = find<HTMLAnchorElement>('.nw-status a');
  const create = find<HTMLButtonElement>('[type=submit]'), more = find<HTMLDetailsElement>('details');
  let pick: Provider | null = null, probing = false, creating = false, named = false, taken = new Set<string>();

  function ready() {
    const invalid = !!name.value && !name.checkValidity();
    hint.hidden = !invalid; name.setAttribute('aria-invalid', String(invalid));
    create.disabled = creating || !pick || !mission.value.trim() || !name.value || invalid;
  }
  function fillName() { if (!named) name.value = workspaceName(mission.value, taken); ready(); }
  function busy(on: boolean) {
    creating = on; form.setAttribute('aria-busy', String(on));
    for (const control of form.elements) (control as HTMLInputElement).disabled = on;
    ready();
  }
  async function send(url: string, body: object) {
    const response = await post(url, JSON.stringify(body)), out = await response.json();
    if (!response.ok) throw Error(out.error || 'Request failed');
    return out;
  }
  function showAccount() {
    const text = probing ? 'Checking the AI account…' : pick ? '' : 'No AI account answers on this board.';
    status.firstElementChild!.textContent = text; status.toggleAttribute('data-empty', !text);
    connect.hidden = probing || !!pick;
    ready();
  }
  // Owner 21 Dec: a new workspace uses the board's default connection, changed later in its Settings.
  async function probe() {
    if (probing) return;
    probing = true; pick = null; showAccount();
    try { pick = ((await send('/api/projects/providers', {})).providers as Provider[]).find(item => item.ok) ?? null; }
    catch (failure) { error.textContent = (failure as Error).message; }
    finally { probing = false; showAccount(); }
  }
  async function loadTaken() {
    try {
      const board = await (await fetch('/api/board/projects', { cache: 'no-store' })).json();
      taken = new Set((board.projects as { ray: string }[]).map(item => item.ray)); if (!creating) fillName();
    } catch { /* the board still refuses a taken name */ }
  }
  form.addEventListener('input', event => {
    error.textContent = '';
    if (event.target === name) named = !!name.value;
    if (event.target === mission) fillName(); else ready();
  });
  mission.addEventListener('keydown', event => {
    if (event.key !== 'Enter' || event.shiftKey || event.isComposing || enterAddsLine()) return;
    event.preventDefault(); if (!create.disabled) form.requestSubmit();
  });
  new BroadcastChannel('board-subscriptions').onmessage = () => { if (host.isConnected && !creating) void probe(); };
  host.querySelector('[data-cancel]')?.addEventListener('click', () => cancel?.());
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (creating || create.disabled || !pick) return;
    const line = (text: string) => text.replace(/\s+/g, ' ').trim();
    const body = { name: name.value, mission: line(mission.value), purpose: line(purpose.value), provider: pick.provider, auth: pick.auth, replyLanguage: language.value };
    error.textContent = ''; busy(true);
    try {
      const { href } = await send('/api/projects/create', body);
      // The dialog's own history step becomes the new workspace, so Back returns to the page it was opened on.
      if (history.state?.newWorkspace) location.replace(href); else location.assign(href);
    } catch (failure) { busy(false); error.textContent = (failure as Error).message; }
  });
  return {
    creating: () => creating,
    idle: () => busy(false),
    start() {
      form.reset(); named = false; more.open = false; error.textContent = '';
      const preferred = navigator.language?.split('-')[0] ?? '';
      if (Object.hasOwn(REPLY_LANGUAGES, preferred)) language.value = preferred;
      busy(false); void probe(); void loadTaken();
      mission.focus({ preventScroll: true });
    },
  };
}

/** A board without workspaces shows the form on the page itself. */
export function mountNewWorkspaceInline(host: HTMLElement, post: Post) { mountForm(host, post, null).start(); }

let dialog: HTMLDialogElement | null = null, form: ReturnType<typeof mountForm> | null = null, openedAt = '';
const withoutStep = () => history.replaceState({ ...history.state, newWorkspace: false }, '');
// A reload must not leave a history step for a dialog that is gone.
if (typeof history !== 'undefined' && history.state?.newWorkspace) withoutStep();

/** Keeps the dialog inside the part of the screen the phone keyboard leaves free. */
function fit() {
  const view = window.visualViewport;
  if (!dialog?.open || !view || view.scale > 1.01) return;
  const below = document.documentElement.clientHeight - view.height - view.offsetTop;
  dialog.style.setProperty('--nw-height', Math.floor(view.height) + 'px');
  dialog.style.setProperty('--nw-top', Math.max(0, Math.round(view.offsetTop)) + 'px');
  dialog.style.setProperty('--nw-bottom', Math.max(0, Math.round(below)) + 'px');
}
function leave() {
  if (form?.creating()) return;
  if (history.state?.newWorkspace) history.back(); else dialog?.close();
}
function show() { openedAt = location.href; dialog!.showModal(); fit(); form!.start(); }
function onPop(event: PopStateEvent) {
  if (!dialog) return;
  if (event.state?.newWorkspace) { if (!dialog.open) { event.stopImmediatePropagation(); show(); } return; }
  if (!dialog.open) return;
  // Same address: only the dialog closes, and the page's own Back handlers leave the chat alone.
  if (location.href === openedAt) event.stopImmediatePropagation();
  if (form!.creating()) { history.pushState({ ...history.state, newWorkspace: true }, ''); return; }
  dialog.close();
}

export function openNewWorkspace(post: Post) {
  if (!dialog) {
    dialog = Object.assign(document.createElement('dialog'), { id: 'new-workspace-dialog' });
    dialog.setAttribute('aria-labelledby', 'new-workspace-title');
    document.body.append(dialog);
    form = mountForm(dialog, post, leave);
    dialog.addEventListener('keydown', event => {
      if (event.key !== 'Escape' || event.isComposing) return;
      event.preventDefault(); event.stopPropagation(); leave();
    });
    dialog.addEventListener('cancel', event => { event.preventDefault(); leave(); });
    dialog.addEventListener('close', () => { if (history.state?.newWorkspace) withoutStep(); });
    window.addEventListener('popstate', onPop, true);
    // Back from the new workspace may restore this page from memory: without the dialog.
    window.addEventListener('pagehide', () => { form!.idle(); dialog!.close(); });
    window.visualViewport?.addEventListener('resize', fit);
    window.visualViewport?.addEventListener('scroll', fit);
  }
  if (dialog.open) return;
  history.pushState({ ...history.state, newWorkspace: true }, '');
  show();
}
