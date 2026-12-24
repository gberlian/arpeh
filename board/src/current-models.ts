/** Which models are current: the newest revision of each family. The model menu and the quota switch use the same rule. */
export type Model = { id:string; name?:string; provider?:string; disabled?:boolean; unlisted?:boolean };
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
export function currentModels<T extends Model>(models:readonly T[]):T[] {
  const winners = new Map<string, { model:T; rank:ReturnType<typeof revision> }>();
  for (const model of models) {
    if (model.disabled || model.unlisted || !/^(claude|gpt)-/i.test(model.id)) continue;
    const rank=revision(model.id), old=winners.get(rank.family);
    if (!old || newer(rank,old.rank)) winners.set(rank.family,{model,rank});
  }
  return Array.from(winners.values(), entry => entry.model);
}
/** The highest version among models of one size, whatever their family. */
export const newestModel = <T extends Model>(models:readonly T[]):T|undefined =>
  models.reduce<T|undefined>((best,m) => !best || newer(revision(m.id),revision(best.id)) ? m : best, undefined);
