(function () {
  const boot = window.__boardTheme;
  const key = 'ray-board-theme-v1';
  let state = boot.state, editing = false, queue = Promise.resolve(), revision = 0;
  const all = () => [...boot.builtins, ...state.themes];
  const active = () => all().find(t => t.name === state.active) || boot.builtins[0];
  function apply() {
    for (const [k,v] of Object.entries(active().tokens)) document.documentElement.style.setProperty('--'+k,v);
    document.documentElement.dataset.boardTheme = active().name;
    const layout = document.getElementById('apetown-theme'); if (layout) layout.media = active().name === 'Apetown' ? 'all' : 'not all';
  }
  apply();
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', apply);
  // Owner 21 Dec: a theme change someone else makes in this workspace reaches every open page of it without a reload.
  if (boot.ray && !boot.embedded) {
    const follow = () => {
      if (document.hidden || editing) return;
      fetch('/api/rays/' + encodeURIComponent(boot.ray) + '/theme', { cache:'no-store' }).then(r => r.ok ? r.json() : null).then(next => {
        if (!next || typeof next.active !== 'string' || next.active === state.active || editing) return;
        state = next; apply(); if (panel) render();
      }).catch(() => {});
    };
    setInterval(follow, 4000);
    addEventListener('focus', follow);
    document.addEventListener('visibilitychange', follow);
  }
  window.addEventListener('storage', e => {
    if (e.key !== key || !e.newValue) return;
    try { state = JSON.parse(e.newValue); apply(); if (panel) render(); } catch (_) {}
  });
  let panel, status;
  function persist(method='PUT', body=state) {
    apply();
    const current = ++revision, snapshot = JSON.stringify(body);
    status.textContent = 'Saving…';
    queue = queue.catch(()=>{}).then(async () => {
      const res = await fetch('/api/board/themes', {method, headers:{'content-type':'application/json'}, body:snapshot});
      if (!res.ok) throw Error((await res.json()).error || res.status);
      const saved = await res.json();
      if (current === revision) { state=saved; apply(); status.textContent='✓ Saved'; try { localStorage.setItem(key,JSON.stringify(state)); } catch (_) {} }
    }).catch(e => { if(current===revision) status.textContent='Save failed: '+e.message; });
  }
  function element(tag, text, parent) {
    const e=document.createElement(tag); if(text) e.textContent=text; parent.append(e); return e;
  }
  function render() {
    panel.replaceChildren();
    element('h3','Themes',panel);
    const row=(title,tag)=> { const l=element('label',title,panel); return element(tag,'',l); };
    const picker=row('Theme','select');
    for(const t of all()) { const o=element('option',t.name,picker); o.value=t.name; }
    picker.value=state.active; picker.disabled=!boot.writable;
    picker.onchange=()=>{state.active=picker.value; editing=false; persist(); render();};
    const custom=()=>state.themes.find(t=>t.name===state.active);
    const button=(title,fn)=>{const b=element('button',title,panel); b.type='button'; b.className='quiet'; b.disabled=!boot.writable; b.onclick=fn; return b;};
    function nameField(title,initial,fn) {
      panel.querySelector('[data-theme-name]')?.remove(); const n=row(title,'input'); n.parentElement.dataset.themeName=''; n.type='text'; n.value=initial; n.maxLength=60; n.placeholder='Theme name';
      n.onchange=()=>{const v=n.value.trim(); if(v===state.active) return; if(!v || all().some(t=>t.name===v)) {status.textContent='Name unavailable'; return;} fn(v);}; n.focus();
    }
    button('Duplicate',()=>{
      const source=active(); let name=source.name.slice(0,50)+' copy', suffix=2;
      while(all().some(t=>t.name===name)) name=source.name.slice(0,45)+' copy '+suffix++;
      state.themes.push({name,tokens:{...source.tokens}});state.active=name;editing=true;persist();render();
      nameField('Name',name,v=>{custom().name=v;state.active=v;persist();render();});
    });
    if(custom()) {
      button(editing?'Done editing':'Edit theme',()=>{editing=!editing;render();});
      button('Rename',()=>nameField('Name',state.active,v=>{custom().name=v;state.active=v;persist();render();}));
      button('Delete',()=>{const name=state.active;state.themes=state.themes.filter(t=>t.name!==name);state.active=boot.builtins[0].name;editing=false;persist('DELETE',{name});render();});
    }
    if(editing && custom()) for(const [k,v] of Object.entries(custom().tokens)) {
      if(k==='font'||k==='document-font') {
        const c=row(k,'select'); for(const font of boot.fonts) {const o=element('option',font,c);o.value=font;} c.value=v;
        c.onchange=()=>{custom().tokens[k]=c.value;persist();};
      } else if(k==='font-scale') {
        const c=row('Font scale','input');c.type='number';c.min='.75';c.max='1.5';c.step='.05';c.value=v;
        c.oninput=()=>{if(c.checkValidity()&&c.value){custom().tokens[k]=c.value;apply();}};c.onchange=()=>{if(c.checkValidity()&&c.value)persist();};
      } else {
        const c=row(k,'input');c.type='color';const hex=v.slice(1);const expanded=hex.length<=4?[...hex].map(x=>x+x).join(''):hex;c.value='#'+expanded.slice(0,6);
        const alpha=expanded.slice(6);c.oninput=()=>{custom().tokens[k]=c.value+alpha;apply();};c.onchange=()=>persist();
      }
    }
    for(const control of panel.querySelectorAll('input,select')) control.disabled=!boot.writable;
  }
  function mount() {
    if (boot.embedded) return;
    let dialog=document.getElementById('settings');
    if(!dialog) {
      dialog=element('dialog','',document.body);dialog.id='theme-settings';
      const nav=document.querySelector('nav.top, nav, header')||document.body;
      const gear=document.createElement('button');gear.type='button';gear.className='gear';gear.textContent='⚙';gear.setAttribute('aria-label','Settings');nav.prepend(gear);gear.onclick=()=>dialog.showModal();
    }
    const host=dialog.querySelector('form')||dialog;
    panel=document.createElement('section');panel.className='theme-controls'; const closeRow=host.querySelector('#settings-close')?.parentElement; if(closeRow) host.insertBefore(panel,closeRow); else host.append(panel);
    status=element('output','',host); status.className='theme-status';status.setAttribute('aria-live','polite');
    if(dialog.id==='theme-settings') {const close=element('button','Close',dialog);close.type='button';close.onclick=()=>dialog.close();}
    render();
  }
  if(document.readyState==='loading') document.addEventListener('DOMContentLoaded',mount); else mount();
})();
