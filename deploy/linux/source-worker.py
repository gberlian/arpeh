"""Socket-activated source publisher. Only the worker may write this directory."""
import http.client
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import socket
import stat


def require(ok):
    if not ok:
        raise ValueError('invalid staging request or state')


def snapshot(folder):
    require(folder.is_dir() and not folder.is_symlink())
    files, size = {}, 0
    for file in sorted(folder.rglob('*')):
        name = file.relative_to(folder).as_posix()
        require(len(name) <= 180 and all(re.fullmatch(r'[A-Za-z0-9_][A-Za-z0-9_.-]*', part)
                                       for part in name.split('/')))
        info = file.lstat()
        if stat.S_ISDIR(info.st_mode):
            continue
        require(stat.S_ISREG(info.st_mode) and info.st_nlink == 1 and info.st_size <= 1_000_000)
        require(file.suffix in MIME)
        size += info.st_size
        require(len(files) < 24 and size <= 2_000_000)
        files[name] = file.read_bytes().decode('utf-8')
        require('\0' not in files[name])
    require(files)
    return files


def revision(files):
    h = hashlib.sha256()
    for name, text in sorted(files.items()):
        h.update(name.encode() + b'\0' + text.encode() + b'\0')
    return h.hexdigest()


def switch(root, slot):
    temp = root / 'switch'
    temp.unlink(missing_ok=True)
    temp.symlink_to(slot)
    os.replace(temp, root / 'current')


MIME = {'.css': ('text/css',), '.js': ('text/javascript', 'application/javascript'),
        '.html': ('text/html',), '.json': ('application/json',)}


class StagingHTTP(http.client.HTTPConnection):
    def connect(self):
        self.sock = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
        self.sock.settimeout(3)
        self.sock.connect(self.endpoint)


def verify(endpoint, files):
    for path, text in files.items():
        expected = text.encode()
        client = StagingHTTP('staging.local')
        client.endpoint = endpoint
        try:
            client.request('GET', '/arpeh-stage/' + path, headers={'Cache-Control': 'no-cache'})
            response = client.getresponse()
            require(response.status == 200 and response.headers.get_content_type() in MIME[Path(path).suffix]
                    and response.read(len(expected) + 1) == expected)
        finally:
            client.close()


def recover(root, endpoint):
    pending = root / 'pending'
    if pending.exists():
        old = pending.read_text()
        require(old in ('blue', 'green'))
        switch(root, old)
        verify(endpoint, snapshot(root / old))
        pending.unlink()


def handle(job, root, endpoint):
    require(type(job) is dict and type(job['v']) is int and job['v'] == 2 and
            re.fullmatch(r'[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}', job['id']))
    response = {k: job[k] for k in ('v', 'id', 'action')}
    old = os.readlink(root / 'current')
    require(old in ('blue', 'green'))
    files = snapshot(root / old)
    base = revision(files)
    if job['action'] == 'list':
        require(job.keys() == response.keys())
        return dict(response, revision=base, files=sorted(files))
    require(job['base'] == base)
    if job['action'] == 'read':
        require(job.keys() == response.keys() | {'base', 'path', 'search'} and len(job['search']) <= 256)
        text = files[job['path']]
        pos = text.index(job['search'])
        start = max(0, pos - 1500)
        return dict(response, revision=base, path=job['path'], text=text[start:start+16000],
                    truncated=start > 0 or len(text) > 16000)
    require(job['action'] == 'publish' and job.keys() == response.keys() | {'base', 'edits'} and
            isinstance(job['edits'], list) and 1 <= len(job['edits']) <= 32)
    changed = set()
    for edit in job['edits']:
        require(set(edit) == {'path', 'before', 'after'})
        name, before, after = edit['path'], edit['before'], edit['after']
        text = files[name]  # No supplied path is ever opened. Only existing seed entries are addressable.
        require(before and text.find(before) >= 0 and text.find(before) == text.rfind(before) and '\0' not in after)
        files[name] = text.replace(before, after, 1)
        changed.add(name)
    digest = revision(files)
    require(digest != base)
    new = 'blue' if old == 'green' else 'green'
    target = root / new
    if target.exists():
        shutil.rmtree(target)
    target.mkdir(mode=0o755)
    for name, text in files.items():
        file = target / name
        file.parent.mkdir(parents=True, exist_ok=True)
        file.write_bytes(text.encode())
    require(revision(snapshot(target)) == digest)
    marker = root / 'pending'
    marker.write_text(old)
    try:
        switch(root, new)
        verify(endpoint, files)
        marker.unlink()
    except Exception:
        recover(root, endpoint)
        raise
    return dict(response, verified=True, base=base, revision=digest, files=sorted(changed))


def serve(listener, root, endpoint):
    recover(root, endpoint)
    while True:
        conn, _ = listener.accept()
        with conn:
            conn.settimeout(4)
            try:
                recover(root, endpoint)
                with conn.makefile('rb') as stream:
                    line = stream.readline(128001)
                require(line.endswith(b'\n') and len(line) <= 128000)
                response = handle(json.loads(line), root, endpoint)
                if response.get('verified'):
                    print(response['id'], response['revision'], response['files'], flush=True)
            except Exception as exc:
                print('staging request failed:', type(exc).__name__, flush=True)
                response = {'verified': False}
            try:
                conn.sendall(json.dumps(response, ensure_ascii=False).encode() + b'\n')
            except OSError:
                pass


if __name__ == '__main__':
    serve(socket.socket(fileno=3), Path('/var/lib/arpeh-source'), '/run/velenie3-assets.sock')
