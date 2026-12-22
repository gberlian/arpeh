/** Every app published with the publish command, as a live row in Services. The publishing record names the project and
 * version; the address itself says whether it answers. No saved link is needed. */
import { existsSync } from 'node:fs';
import path from 'node:path';
import { boardProjects, projectCodeRepository, projectMainRef } from './delivery-projects.ts';
import { projectPublished, publishRecords } from './published-apps.ts';

export type Answer = { status: 'running' | 'unavailable'; http: number | null; issue: string | null };
export async function publicAnswer(url: string): Promise<Answer> {
  try {
    if (new URL(url).protocol !== 'https:') throw Error('Not a public address.');
    const res = await fetch(url, { redirect:'manual', cache:'no-store', credentials:'omit', signal:AbortSignal.timeout(4000) });
    await res.body?.cancel();
    // A sign-in page answers too.
    const up = res.status < 400 || res.status === 401 || res.status === 403;
    return { status:up ? 'running' : 'unavailable', http:res.status, issue:up ? null : 'The address answers with HTTP ' + res.status + '.' };
  } catch { return { status:'unavailable', http:null, issue:'The address did not answer.' }; }
}

export async function publishedServices(root: string, ray: string, answer = publicAnswer) {
  const records = publishRecords();
  if (!records.length || !existsSync(path.join(root, ray, 'GOALS.md'))) return [];
  const sites = boardProjects(root, ray).flatMap(project =>
    projectPublished(ray, project.id, projectCodeRepository(root, ray, project.id), projectMainRef(root, ray, project.id), records)
      .map(site => ({ project:project.id, site })));
  return Promise.all(sites.map(async ({ project, site }) => ({
    project, site:site.host, url:site.url, commit:site.commit ?? null, publishedAt:site.publishedAt ?? null,
    version:site.state, behindBy:site.behindBy ?? null, ...await answer(site.url), checkedAt:new Date().toISOString(),
  })));
}

export async function publishedStatusText(root: string, ray: string, project?: string) {
  try {
    return (await publishedServices(root, ray)).filter(s => !project || s.project === project).map(s =>
      `Public · live · ${s.url} (${s.project}): ${s.status === 'running' ? 'answers' : 'not answering'}${s.http ? ', HTTP ' + s.http : ''}, version ${s.commit?.slice(0, 7) ?? 'not recorded'}, checked ${s.checkedAt}. Local previews are for development.\n`).join('');
  } catch { return 'Published apps could not be read.\n'; }
}
