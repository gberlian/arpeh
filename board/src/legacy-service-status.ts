/** Migration only. Delete when Infra confirms the last legacy app moved.
 * No lifecycle commands, journal, credentials or arbitrary SSH arguments. */
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { readFileSync } from 'node:fs';
import path from 'node:path';

export function serviceHost(dir: string): string {
  const {host} = JSON.parse(readFileSync(path.join(dir, 'service-host.json'), 'utf8'));
  if (typeof host !== 'string' || !/^(?:[a-z_][a-z0-9_-]*@)?[a-zA-Z0-9][a-zA-Z0-9.-]{0,252}$/.test(host)) throw Error('Invalid server.');
  return host;
}

export async function legacyStatus(dir: string, names: string[]) {
  if (!names.length || names.some(name => !/^[a-zA-Z0-9][\w.-]{0,127}$/.test(name))) throw Error('Invalid service.');
  const {stdout} = await promisify(execFile)('ssh', [
    '-nT', '-oBatchMode=yes', '-oStrictHostKeyChecking=yes', '-oConnectTimeout=4', '-oClearAllForwardings=yes',
    '--', serviceHost(dir), 'systemctl', 'show', '--no-pager', '-p', 'Id,LoadState,ActiveState,MainPID', '--',
    ...names.map(name => name + '.service'),
  ], { timeout: 5500, maxBuffer: 128 * 1024 });
  return parseStatus(stdout);
}

export function parseStatus(output: string) {
  return output.trim().split(/\n\n+/).flatMap(block => {
    const item = Object.fromEntries(block.split('\n').map(line => line.split('=')));
    if (!item.Id?.endsWith('.service') || !item.LoadState) throw Error('Invalid service status.');
    if (item.LoadState === 'not-found') return [];
    const status = ({active:'running', activating:'starting', inactive:'stopped', failed:'crashed'} as Record<string,string>)[item.ActiveState ?? ''] ?? 'unknown';
    return [{name:item.Id.slice(0,-8), status, pid:Number(item.MainPID) || null}];
  });
}
