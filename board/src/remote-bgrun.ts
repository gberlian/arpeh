import type { BgrunLike, BgrunProc } from './service-backend';

/** The SSH adapter must implement these operations on existing registrations only.
 * In particular start must not send a command or environment from the board. */
export type RegisteredProcess = BgrunProc & { group: string | null };
export type RemoteBgrun = Pick<BgrunLike, 'logs'> & {
  list(): Promise<RegisteredProcess[]>;
  get(name: string): Promise<RegisteredProcess | null>;
  startRegistered(name: string): Promise<RegisteredProcess>;
  stop(name: string): Promise<RegisteredProcess>;
  restart(name: string): Promise<RegisteredProcess>;
};
export type ConnectBgrun = (dir: string) => RemoteBgrun;

// No CLI, remote board or local-process fallback. Wire the released SDK here.
export const connectBgrun: ConnectBgrun = () => { throw Error('Remote bgrun SDK not installed.'); };

export function matchesProcess(p: RegisteredProcess | null, binding: {name:string; scope:string}): p is RegisteredProcess {
  return !!p && p.name === binding.name && p.group === binding.scope && ['running','stopped'].includes(p.status);
}
