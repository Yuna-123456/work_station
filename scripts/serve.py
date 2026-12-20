#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""投放数据中枢 · 本地启动器（静态页面 + 飞书实时拉取接口）。

用法：
  python scripts/serve.py            # 默认 http://127.0.0.1:8000
  python scripts/serve.py --port 8000

接口：
  POST /api/sync  → 运行 scripts/sync_feishu.py，把飞书最新数据写入云端快照表
页面上的「拉取飞书数据」按钮会先调用这个接口；如果当前不是用本脚本启动的
（例如在 WorkBuddy 侧边栏的静态预览里），按钮会自动退化为读取最近一次同步快照。
"""
import argparse
import http.server
import json
import os
import subprocess
import sys
import threading

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SYNC_SCRIPT = os.path.join(ROOT, 'scripts', 'sync_feishu.py')
SYNC_LOCK = threading.Lock()


class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=ROOT, **kwargs)

    def log_message(self, fmt, *args):
        pass

    def end_headers(self):
        self.send_header('Cache-Control', 'no-store')
        super().end_headers()

    def _send_json(self, code, payload):
        body = json.dumps(payload, ensure_ascii=False).encode('utf-8')
        self.send_response(code)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_POST(self):
        path = self.path.split('?', 1)[0]
        if path != '/api/sync':
            self._send_json(404, {'ok': False, 'error': '接口不存在'})
            return
        if not SYNC_LOCK.acquire(blocking=False):
            self._send_json(409, {'ok': False, 'error': '已有同步任务在进行，请稍候再点'})
            return
        try:
            proc = subprocess.run(
                [sys.executable, SYNC_SCRIPT],
                cwd=ROOT, capture_output=True, text=True,
                encoding='utf-8', errors='replace', timeout=240,
            )
            out_lines = [x for x in (proc.stdout or '').strip().splitlines() if x.strip()]
            if proc.returncode == 0:
                message = out_lines[0] if out_lines else '飞书数据已同步'
                self._send_json(200, {'ok': True, 'message': message})
            else:
                err = (proc.stderr or proc.stdout or '同步失败').strip().splitlines()
                self._send_json(500, {'ok': False, 'error': err[-1][-300:] if err else '同步失败'})
        except Exception as e:  # noqa: BLE001
            self._send_json(500, {'ok': False, 'error': str(e)})
        finally:
            SYNC_LOCK.release()


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--port', type=int, default=8000)
    args = parser.parse_args()
    http.server.ThreadingHTTPServer.allow_reuse_address = True
    server = http.server.ThreadingHTTPServer(('127.0.0.1', args.port), Handler)
    print(f'投放数据中枢已启动：http://127.0.0.1:{args.port}/index.html', flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        server.server_close()


if __name__ == '__main__':
    main()
