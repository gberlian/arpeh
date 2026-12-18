import { h, render } from 'tradjs/client';
import { documentMarkdown, markdownInto } from './document-markdown.js';

// Owner 18 Dec: the page a workspace opens on: its projects with their agent light and check counts, the way into each
// and back, New project, and one chat in the middle whose every message goes to the project it is about.
export function mountWorkspaceHome({ ray, token }) {
  const api = '/api/rays/' + encodeURIComponent(ray);
  const $ = id => document.getElementById(id);
  const listEl = $('ws-projects'), feedEl = $('ws-feed'), form = $('ws-compose'), note = $('ws-note'), briefEl = $('ws-brief'), switcher = $('ws-switch');
  const text = form.elements.text, target = form.elements.target, sendButton = form.querySelector('button[type=submit]');
  let projects = [], turns = [], pending = [], md = null, sending = false, feedKey = '', listKey = '', first = true;
  let lastProject = '';
  try { lastProject = sessionStorage.getItem('ws-last-' + ray) || ''; } catch {}
  const lane = t => t.verdict?.exit === 1 ? 'failing' : t.verdict?.exit === 0 && t.script ? 'passing' : 'inbox';
  const projectHref = id => '/board/p/' + encodeURIComponent(ray) + '?project=' + encodeURIComponent(id);
  const titleOf = id => projects.find(p => p.id === id)?.title || '';
  const time = at => {
    const d = new Date(at);
    return d.toDateString() === new Date().toDateString() ? d.toLocaleTimeString([], { hour:'2-digit', minute:'2-digit' })
      : d.toLocaleString([], { month:'short', day:'numeric', hour:'2-digit', minute:'2-digit' });
  };

  function drawProjects() {
    const key = JSON.stringify(projects);
    if (key === listKey) return;
    listKey = key;
    render(projects.length ? h('div', null, projects.map(p => h('div', { key:p.id, class:'ws-project' },
      h('a', { key:'open', class:'ws-open', href:projectHref(p.id), title:'Open ' + p.title },
        h('span', { key:'dot', class:'dot' + (p.working ? ' running' : ''), title:p.working ? 'Agent working' : 'Agent idle' }), h('b', { key:'t' }, p.title)),
      h('span', { key:'counts', class:'ws-counts' }, p.counts.failing ? h('i', { key:'f', class:'bad' }, p.counts.failing + ' failing') : null,
        h('i', { key:'p' }, p.counts.passing + ' passing'), p.counts.inbox ? h('i', { key:'n' }, p.counts.inbox + ' in inbox') : null),
      p.purpose ? h('p', { key:'purpose', class:'ws-purpose' }, p.purpose) : null,
      h('span', { key:'links', class:'ws-links' }, h('a', { key:'open', href:projectHref(p.id) }, 'Open'),
        p.result ? h('a', { key:'result', href:p.result, target:'_blank', rel:'noopener' }, 'Result ↗') : null,
        h('button', { key:'to', type:'button', class:'quiet', onClick:() => { target.value = p.id; text.focus(); } }, 'Message')))))
      : h('p', { class:'mute' }, 'No projects yet. Create the first one with New project.'), listEl);
    const options = [['', 'The project it is about'], ...projects.map(p => [p.id, p.title])];
    if (target.options.length !== options.length || [...target.options].some((o, i) => o.value !== options[i][0] || o.textContent !== options[i][1])) {
      const chosen = target.value;
      target.replaceChildren(...options.map(([value, label]) => Object.assign(document.createElement('option'), { value, textContent:label })));
      target.value = options.some(o => o[0] === chosen) ? chosen : '';
    }
  }

  const shown = () => [...turns, ...pending.filter(p => !turns.some(t => !p.before.has(t.turn) && t.projectId === p.projectId && String(t.text).trim() === p.text))];
  function drawFeed() {
    const all = shown();
    const key = JSON.stringify([all.map(t => [t.turn, t.busy, t.answer?.length, t.error, t.title]), !!md, projects.length]);
    if (key === feedKey) return;
    feedKey = key;
    const follow = first || feedEl.scrollHeight - feedEl.scrollTop - feedEl.clientHeight < 80;
    render(all.length ? h('div', null, all.map(t => h('article', { key:t.turn, class:'ws-turn' },
      h('div', { key:'ask', class:'ws-ask' },
        h('header', { key:'h' }, h('b', { key:'by' }, t.by || 'You'), ' → ', h('a', { key:'to', href:projectHref(t.projectId) }, t.title || titleOf(t.projectId) || 'project'), h('time', { key:'at' }, time(t.at))),
        h('p', { key:'text' }, t.text)),
      t.busy ? h('div', { key:'busy', class:'ws-answer working' }, t.pending ? 'Sending…' : 'Working… ', t.pending ? null : h('a', { key:'open', href:projectHref(t.projectId) }, 'watch it in the project'))
        : t.error ? h('div', { key:'err', class:'ws-answer bad' }, t.error)
        : t.answer ? h('div', { key:'answer', class:'ws-answer md', 'data-turn':t.turn }) : null)))
      : h('p', { class:'ws-empty' }, 'Write what should be done. Each message goes to the project it is about; pick one under To to choose it yourself.'), feedEl);
    for (const el of feedEl.querySelectorAll('.ws-answer.md')) {
      const t = all.find(x => x.turn === el.dataset.turn);
      if (!t) continue;
      if (md) markdownInto(el, md.render(t.answer)); else el.textContent = t.answer;
    }
    if (follow) feedEl.scrollTop = feedEl.scrollHeight;
    if (turns.length) first = false;
  }

  async function loadProjects() {
    try {
      const r = await fetch(api + '/projects', { cache:'no-store' });
      if (!r.ok) throw Error();
      const d = await r.json();
      projects = (d.projects || []).map(p => {
        const counts = { failing:0, passing:0, inbox:0 };
        for (const t of p.tasks || []) counts[lane(t)]++;
        const page = (p.previews || []).find(x => x.name === '.apetown/index.html');
        return { id:p.id, title:String(p.title), purpose:p.purpose || '', working:!!(p.agentWorking ?? p.agent?.running), counts,
          result:page ? api + '/projects/' + encodeURIComponent(p.id) + '/preview/.apetown/index.html?v=' + encodeURIComponent(page.version) : '' };
      });
      drawProjects(); drawFeed();
    } catch { if (!projects.length) render(h('p', { class:'bad' }, 'Could not load the projects.'), listEl); }
  }
  async function loadFeed() {
    try {
      const r = await fetch(api + '/feed?limit=60', { cache:'no-store' });
      if (!r.ok) return;
      turns = (await r.json()).turns || [];
      drawFeed();
    } catch {}
  }
  async function loadWorkspaces() {
    try {
      const d = await (await fetch('/api/board/projects', { cache:'no-store' })).json();
      const me = (d.projects || []).find(p => p.ray === ray);
      render(h('div', null, h('h1', { key:'n' }, me?.name || ray), me?.vision ? h('p', { key:'v' }, me.vision) : null), briefEl);
      switcher.replaceChildren(...(d.projects || []).map(p => Object.assign(document.createElement('option'), { value:p.ray, textContent:(p.turns ? '● ' : '') + (p.name || p.ray), selected:p.ray === ray })));
    } catch {}
  }
  switcher.onchange = () => { location.href = '/board/w/' + encodeURIComponent(switcher.value); };

  async function send(event) {
    event?.preventDefault();
    const message = text.value.trim();
    if (!message || sending) return;
    sending = true; sendButton.disabled = true; note.classList.remove('bad');
    let item = null;
    try {
      let to = target.value, why = '';
      if (!to) {
        note.textContent = 'Choosing the project…';
        const r = await fetch(api + '/route?' + new URLSearchParams({ text:message, last:lastProject }), { cache:'no-store' });
        const d = await r.json().catch(() => ({}));
        if (!r.ok || !d.project) throw Error(d.error || 'Could not choose a project.');
        to = d.project.id; why = d.reason || '';
      }
      item = { turn:'pending:' + crypto.randomUUID(), projectId:to, text:message, at:new Date().toISOString(), busy:true, pending:true, before:new Set(turns.map(t => t.turn)) };
      pending.push(item); text.value = ''; first = true; drawFeed();
      note.textContent = 'Sending to ' + titleOf(to) + '…';
      const r = await fetch(api + '/projects/' + encodeURIComponent(to) + '/chat', { method:'POST', headers:{ 'content-type':'application/json', 'x-decision-token':token },
        body:JSON.stringify({ id:crypto.randomUUID(), text:message }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw Error(d.error || 'Could not send the message.');
      item.pending = false;
      lastProject = to;
      try { sessionStorage.setItem('ws-last-' + ray, to); } catch {}
      note.textContent = 'Sent to ' + titleOf(to) + (why ? ' · ' + why : '');
      void loadFeed();
    } catch (error) {
      if (item) { pending = pending.filter(p => p !== item); if (!text.value) text.value = message; feedKey = ''; drawFeed(); }
      note.textContent = error.message; note.classList.add('bad');
    } finally { sending = false; sendButton.disabled = false; }
  }
  form.onsubmit = send;
  text.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); void send(); } });

  const visible = () => document.visibilityState === 'visible';
  setInterval(() => { if (visible()) void loadFeed(); }, 3000);
  setInterval(() => { if (visible()) void loadProjects(); }, 10000);
  void loadWorkspaces(); void loadProjects(); void loadFeed();
  documentMarkdown().then(m => { md = m; feedKey = ''; drawFeed(); }).catch(() => {});
  text.focus();
}
