"""Socket-activated staging CSS publisher. No command execution, provider or TCP."""
import hashlib
import http.client
import json
import os
from pathlib import Path
import re
import socket
import tempfile


class StagingHTTP(http.client.HTTPConnection):
    def connect(self):
        self.sock = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
        self.sock.settimeout(4)
        self.sock.connect(self.endpoint)


def replace(file, data):
    with tempfile.NamedTemporaryFile(dir=file.parent, delete=False) as tmp:
        tmp.write(data)
        tmp.flush()
        os.fchmod(tmp.fileno(), 0o644)
        os.fsync(tmp.fileno())
    os.replace(tmp.name, file)


def deploy(job, folder, readback):
    if (not isinstance(job, dict) or set(job) != {'v', 'id', 'action', 'color'} or
        type(job['v']) is not int or job['v'] != 1 or job['action'] != 'set_background' or
        not re.fullmatch(r'[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}', job['id']) or
        not re.fullmatch(r'#[0-9a-f]{6}', job['color'])):
        raise ValueError('unsupported request')
    css = ('[data-staging-background] { background: %s !important; }\n' % job['color']).encode('ascii')
    file = folder / 'arpeh-staging.css'
    if file.is_symlink() or (file.exists() and (not file.is_file() or file.stat().st_size > 4096)):
        raise ValueError('unexpected asset')
    previous = file.read_bytes() if file.exists() else None
    client = StagingHTTP('staging.local')
    client.endpoint = readback
    replace(file, css)
    try:
        client.request('GET', '/arpeh-staging.css', headers={'Cache-Control': 'no-cache'})
        result = client.getresponse()
        if (result.status != 200 or result.headers.get_content_type() != 'text/css' or
                result.read(len(css) + 1) != css):
            raise ValueError('stale or invalid asset')
    except Exception:
        if previous is None:
            file.unlink()
        else:
            replace(file, previous)
        raise
    finally:
        client.close()
    return dict(job, verified=True, revision=hashlib.sha256(css).hexdigest())


def serve(listener, folder, readback):
    # Single consumer: another account cannot interleave publishing and verification.
    while True:
        conn, _ = listener.accept()
        with conn:
            conn.settimeout(3)
            try:
                with conn.makefile('rb') as stream:
                    line = stream.readline(513)
                if not line.endswith(b'\n') or len(line) > 512:
                    raise ValueError('invalid frame')
                receipt = deploy(json.loads(line), folder, readback)
                print(receipt['id'], receipt['revision'], flush=True)
            except Exception as exc:
                print('staging request failed:', type(exc).__name__, flush=True)
                receipt = {'verified': False}
            try:
                conn.sendall(json.dumps(receipt).encode('ascii') + b'\n')
            except OSError:
                pass


if __name__ == '__main__':
    serve(socket.socket(fileno=3), Path('/var/lib/arpeh-stage'), '/run/velenie3-assets.sock')
