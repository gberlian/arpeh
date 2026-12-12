// @jsxImportSource jsx-ai
import { randomUUID } from 'node:crypto';
import type { CanonicalToolCall } from 'jsx-ai';
import { exchange, type Release } from './staging-deploy.ts';

const patch = { type: 'object', additionalProperties: false, required: ['path','before','after'], properties: {
  path: {type:'string', description:'Listed staging path'},
  before: {type:'string', description:'Exact unique existing text, including whitespace'},
  after: {type:'string', description:'Replacement text (empty to remove the match)'},
}} as const;
export const sourceTools = <>
  <tool name="inspect_staging" description="List editable staging files and start an edit session. Call first for staging work." />
  <tool name="read_staging" description="Read staging source. Use an empty search to start at the beginning; otherwise start just before a literal match.">
    <param name="path" type="string" required>Listed path</param>
    <param name="search" type="string" required>Exact text or empty string</param>
  </tool>
  <tool name="publish_staging" description="Atomically apply exact replacements in order and deploy staging once. Only on explicit change requests. Read the affected files first."
    schema={{ type:'object', additionalProperties:false, required:['edits'], properties:{edits:{type:'array',items:patch}} }} />
</>;

// The model never supplies a deployment target, revision, account or command.
export class SourceSession {
  private revision = '';
  private files = new Set<string>();
  private read = new Set<string>();
  private inspecting = false;
  finished = false;
  release?: Release;
  constructor(private socket: string, private id: string, private active: () => boolean) {}

  async run(call: CanonicalToolCall) {
    const denied = { content: 'Unavailable. Inspect staging first, then read only listed files.', isError: true };
    const {name, args} = call;
    if (this.finished || !this.active()) return denied;
    try {
      if (name === 'inspect_staging' && !Object.keys(args).length && !this.inspecting) {
        this.inspecting = true;
        const r = await exchange(this.socket, {v:2, id:randomUUID(), action:'list'}, this.active);
        if (typeof r.revision !== 'string' || !/^[0-9a-f]{64}$/.test(r.revision) || !Array.isArray(r.files) || !r.files.every(f=>typeof f === 'string')) throw Error();
        this.revision = r.revision;
        this.files = new Set(r.files);
        return { content: JSON.stringify(r.files) };
      }
      if (!this.revision) return denied;
      const {path, search, edits} = args;
      if (name === 'read_staging' && Object.keys(args).length === 2 && typeof path === 'string' && this.files.has(path) && typeof search === 'string' && search.length <= 256) {
        const job = {v:2, id:randomUUID(), action:'read', base:this.revision, path, search};
        const r = await exchange(this.socket, job, this.active);
        if (r.revision !== this.revision || r.path !== path || typeof r.text !== 'string') throw Error();
        this.read.add(path);
        return {content:JSON.stringify({text:r.text, truncated:r.truncated})};
      }
      if (name !== 'publish_staging' || Object.keys(args).length !== 1 || !Array.isArray(edits) || !edits.length || edits.length > 32 ||
          !edits.every((e): e is {path:string; before:string; after:string} => !!e && typeof e === "object" && !Array.isArray(e) && Object.keys(e).length===3 && typeof e.path === "string" && this.read.has(e.path) && typeof e.before==='string' && !!e.before && typeof e.after==='string')) return denied;
      this.finished = true;
      const job = {v:2, id:this.id, action:'publish', base:this.revision, edits};
      const r = await exchange(this.socket, job, this.active);
      const files = [...new Set<string>(edits.map(e=>e.path))].sort();
      if (r.verified !== true || r.base !== this.revision || typeof r.revision !== 'string' || !/^[0-9a-f]{64}$/.test(r.revision) || r.revision === this.revision || JSON.stringify(files) !== JSON.stringify(r.files)) throw Error();
      this.release = {revision:r.revision, files};
      return {content:'Verified staging release.'};
    } catch {
      return {content:'Could not verify this staging request. Check the staging app before retrying.', isError:true};
    }
  }
}
