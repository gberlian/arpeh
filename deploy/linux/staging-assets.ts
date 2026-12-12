// Trusted server code. Use this same handler in Velenie3Bot's HTTP front and its private read-back socket.
import { readFile } from 'node:fs/promises';

const assets = new Map([
  ['/arpeh-stage/app.css', 'text/css'],
  ['/arpeh-stage/app.js', 'text/javascript'],
]);

export async function stagingAsset(request: Request): Promise<Response | undefined> {
  const path = new URL(request.url).pathname;
  if (!path.startsWith('/arpeh-stage/')) return;
  const mime = assets.get(path);
  if (!mime || request.method !== 'GET') return new Response(null, {status:404});
  try {
    const data = await readFile('/var/lib/arpeh-source/current/' + path.slice('/arpeh-stage/'.length));
    return new Response(data, {headers:{'Content-Type':mime+'; charset=utf-8', 'Cache-Control':'no-store',
      'X-Content-Type-Options':'nosniff', 'Cross-Origin-Resource-Policy':'same-origin'}});
  } catch { return new Response(null, {status:503}); }
}
