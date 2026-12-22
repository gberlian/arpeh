/** Presentation only. Keep full IDs/efforts for validation, saved choices and old turns. */
type Model = { id:string; name?:string; provider?:string; disabled?:boolean; unlisted?:boolean };
function revision(id:string) {
  const normalized = id.toLowerCase().replace(/[-_](latest|\d{8}|\d{4}-\d\d-\d\d)$/, '');
  // Claude has used both sonnet-5-6 and 3-5-sonnet. GPT puts the tier after the version.
  const parts = /^(claude|gpt)-(?:([a-z][a-z0-9-]*?)-)?(\d+(?:[.-]\d+)*)(.*)$/.exec(normalized);
  if (!parts) return { family:normalized, version:[], canonical:normalized === id.toLowerCase() };
  const [,provider,tier,number,suffix] = parts;
  const family = [provider,tier,suffix.replace(/^-/,'')].filter(Boolean).join('-');
  return { family, version:number.split(/[.-]/).map(Number), canonical:normalized === id.toLowerCase() };
}
function newer(a:ReturnType<typeof revision>, b:ReturnType<typeof revision>) {
  for (let i=0; i<Math.max(a.version.length,b.version.length); i++) {
    const diff=(a.version[i] ?? -1)-(b.version[i] ?? -1);
    if (diff) return diff > 0;
  }
  return a.canonical && !b.canonical;
}
export function currentModels(models:Model[]) {
  const winners = new Map<string, { model:Model; rank:ReturnType<typeof revision> }>();
  for (const model of models) {
    if (model.disabled || model.unlisted || !/^(claude|gpt)-/i.test(model.id)) continue;
    const rank=revision(model.id), old=winners.get(rank.family);
    if (!old || newer(rank,old.rank)) winners.set(rank.family,{model,rank});
  }
  return Array.from(winners.values(), entry => entry.model);
}

export function fillModelMenu(select:HTMLSelectElement, models:Model[], selected:string) {
  const current = currentModels(models);
  // Only the effective selection may be outside the shortlist. Do not advertise it to other chats.
  const retained = selected && !current.some(m => m.id === selected);
  const saved = retained && models.find(m => m.id === selected && !m.disabled);
  const groups = [['claude','Claude'],['codex','GPT']].map(([key,label]) => {
    const group = document.createElement('optgroup');
    group.label=label;
    for (const m of current) {
      if ((m.provider || (/^claude/i.test(m.id) ? 'claude' : 'codex')) === key)
        group.append(new Option(m.name || m.id,m.id));
    }
    return group;
  }).filter(group => group.childElementCount);
  select.replaceChildren(...groups);
  if (retained) {
    const option = new Option(saved ? (saved.name || selected) + ' · saved' : selected + ' · unavailable', selected);
    option.disabled = !saved;
    select.prepend(option);
  }
  select.value = selected;
}
