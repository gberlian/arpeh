import { execFileSync } from 'node:child_process';
import { readFileSync, lstatSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
const root = fileURLToPath(new URL('../', import.meta.url));
const pkg = JSON.parse(readFileSync(path.join(root,'package.json'),'utf8'));
const dirs = pkg.files.filter(f => f.endsWith('/'));
const allowed = new Set(['package.json','README.md','LICENSE',...pkg.files.filter(f => !f.endsWith('/') && !f.startsWith('!'))]);
const ok = name => allowed.has(name) || dirs.some(d => name.startsWith(d));
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const [pack] = JSON.parse(execFileSync(npm,['pack','--dry-run','--json','--ignore-scripts'],{cwd:root,encoding:'utf8',shell:process.platform==='win32'}));
const actual = new Set();
for (const {path: name} of pack.files) {
  console.log(name); actual.add(name);
  if (!ok(name) || /(?:^|\/)(?:\.git[^/]*|\.env[^/]*|tests?|fixtures?|secrets?|keys?|credentials?)(?:\/|$)|\.(?:pem|key|p12|pfx|kdbx|zip)$/i.test(name)) throw Error(`Forbidden packed file: ${name}`);
  const full = path.join(root,name);
  if (!lstatSync(full).isFile() || lstatSync(full).isSymbolicLink()) throw Error(`Not a regular file: ${name}`);
  const contents = readFileSync(full,'utf8');
  if (/-----BEGIN (?:[A-Z]+ )*PRIVATE KEY-----|\b(?:ghp_|github_pat_|npm_|sk-proj-)[A-Za-z0-9_]{25,}|\bAKIA[A-Z0-9]{16}\b/.test(contents)) throw Error(`Potential secret: ${name}`);
}
for (const name of allowed) if (!actual.has(name)) throw Error(`Missing packed file: ${name}`);
console.log(`PASS pack allowlist (${actual.size} files)`);
