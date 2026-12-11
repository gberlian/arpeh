#!/usr/bin/env bash
# Run from the ARPEH source root after installing board dependencies.
set -euo pipefail
cd "$(dirname "$0")/.."
base=$PWD
bun=$(command -v bun)
owner=${OWNER_TEST_PORT:-5965}
guest=${GUEST_TEST_PORT:-5966}
host=pilot.example.test
umask 077
tmp=$(mktemp -d)
pid=
cleanup() { if [[ -n $pid ]]; then kill "$pid" 2>/dev/null || :; wait "$pid" 2>/dev/null || :; fi; rm -rf "$tmp"; }
trap cleanup EXIT
trap 'exit 1' INT TERM
mkdir -p "$tmp"/{home,data,workspaces/velenie-test,workspaces/outside-pilot,projects}
printf '# Velenie Test\n' > "$tmp/workspaces/velenie-test/GOALS.md"
printf '# Outside Pilot\n' > "$tmp/workspaces/outside-pilot/GOALS.md"
clean() { env -i HOME="$tmp/home" PATH="$PATH" APETOWN_HOME="$tmp/data" APETOWN_AGENTS=off TAILSCALE_BIN=/nonexistent "$@"; }
# Refuse to start on ports already in use before ever sending a fixture cookie.
clean "$bun" -e 'import net from "node:net"; const listeners=[]; for(const p of process.argv.slice(1)){ const s=net.createServer(); await new Promise((ok,no)=>s.once("error",no).listen(Number(p),"127.0.0.1",ok)); listeners.push(s); } listeners.forEach(s=>s.close());' "$owner" "$guest"
clean "$bun" -e '
import {writeFileSync} from "node:fs";
import {randomUUID} from "node:crypto";
import {addPerson} from "./board/src/people.ts";
const [tmp,owner,guest,host] = process.argv.slice(1);
const dir=process.env.APETOWN_HOME!;
writeFileSync(dir+"/settings.json",JSON.stringify({root:tmp+"/workspaces",codeRoot:tmp+"/projects",port:Number(owner),publicBoard:{port:Number(guest),host},token:randomUUID(),runtime:process.execPath,runtimeArgs:[],ownsRoot:true,agent:"claude-code"}),{mode:0o600});
writeFileSync(tmp+"/invite",addPerson(dir,"velenie-test","Pilot Smoke").token,{mode:0o600});
' "$tmp" "$owner" "$guest" "$host"
env -i HOME="$tmp/home" PATH="$PATH" APETOWN_HOME="$tmp/data" APETOWN_AGENTS=off TAILSCALE_BIN=/nonexistent "$bun" "$base/board/src/server.ts" > "$tmp/board.log" 2>&1 & pid=$!
local_url=http://127.0.0.1:$owner
public_url=http://127.0.0.1:$guest
ready=0
for _ in $(seq 1 60); do
  if ! kill -0 "$pid" 2>/dev/null; then cat "$tmp/board.log" >&2; exit 1; fi
  if curl --noproxy '*' -fsS --max-time 1 "$local_url/board" -o /dev/null 2>/dev/null; then ready=1; break; fi
  sleep 0.25
done
if [[ $ready != 1 ]]; then cat "$tmp/board.log" >&2; exit 1; fi
request() {
  local want=$1 route=$2 got; shift 2
  got=$(curl --noproxy '*' -sS --max-time 10 -o "$tmp/body" -D "$tmp/headers" -w '%{http_code}' -H "Host: $host" "$@" "$public_url$route")
  if [[ $got != "$want" ]]; then printf 'FAIL %s: expected %s, got %s\n' "${route%%/join/*}" "$want" "$got" >&2; exit 1; fi
}
host=wrong.example.test request 404 /
request 200 /
grep -qi 'private board' "$tmp/body"
request 403 /board -H 'Tailscale-User-Login: ignored@example.test' -H "X-Forwarded-Host: localhost:$owner"
request 403 /api/rays/velenie-test/projects
invite=$(cat "$tmp/invite")
request 200 "/join/$invite"
request 303 "/join/$invite" -X POST
grep -qi '^location: /board/p/velenie-test' "$tmp/headers"
grep -Eqi '^set-cookie: arpeh_member=[^;]+;.*HttpOnly.*Secure.*SameSite=Lax' "$tmp/headers"
cookie=$(sed -nE 's/^[Ss]et-[Cc]ookie: (arpeh_member=[^;]+);.*/\1/p' "$tmp/headers")
[[ -n $cookie ]]
request 404 "/join/$invite" -X POST
request 200 /api/board/me -H "Cookie: $cookie"
ME=$(cat "$tmp/body") "$bun" -e 'const m=JSON.parse(process.env.ME); if(!m.guest||m.name!=="Pilot Smoke"||m.workspace!=="velenie-test")process.exit(1);'
request 200 /board/p/velenie-test -H "Cookie: $cookie"
request 200 /board/client/workspace.js -H "Cookie: $cookie"
request 302 /board/p/outside-pilot -H "Cookie: $cookie"
grep -qi '^location: /board/p/velenie-test' "$tmp/headers"
request 403 /api/rays/outside-pilot/projects -H "Cookie: $cookie"
request 403 /api/rays/velenie-test/people -H "Cookie: $cookie"
request 403 /api/board/subscriptions -H "Cookie: $cookie"
clean "$bun" -e 'import {listPeople,removePerson} from "./board/src/people.ts"; const d=process.env.APETOWN_HOME!,w="velenie-test";removePerson(d,w,listPeople(d,w)[0]!.id);'
request 403 /api/board/me -H "Cookie: $cookie"
echo 'PASS guest listener: private gate, single-use invite, scoped workspace, owner routes blocked, revocation.'
