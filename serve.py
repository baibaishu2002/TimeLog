#!/usr/bin/env python3
"""时间记录本地静态服务器（仅用于电脑端开发和文件夹授权）。

使用 Python 标准库，不依赖第三方包。File System Access API 需要安全上下文，
推荐通过 http://127.0.0.1 打开，而不是直接双击 index.html。
"""

from __future__ import annotations

import argparse
import http.server
import mimetypes
import os
import socket
import sys
import threading
import webbrowser
from functools import partial

mimetypes.add_type("text/javascript", ".js")
mimetypes.add_type("text/javascript", ".mjs")
mimetypes.add_type("text/css", ".css")
mimetypes.add_type("image/svg+xml", ".svg")
mimetypes.add_type("application/manifest+json", ".webmanifest")
mimetypes.add_type("application/json", ".json")
mimetypes.add_type("text/markdown", ".md")


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self) -> None:
        self.send_header("Cache-Control", "no-store, max-age=0")
        self.send_header("X-Content-Type-Options", "nosniff")
        super().end_headers()

    def log_message(self, format: str, *args) -> None:  # noqa: A003
        # 保持终端干净，只输出启动信息。
        return


def find_free_port(start: int, end: int) -> int:
    for port in range(start, end + 1):
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
            sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
            try:
                sock.bind(("127.0.0.1", port))
            except OSError:
                continue
            return port
    raise RuntimeError(f"端口 {start}-{end} 均被占用")


def main() -> int:
    parser = argparse.ArgumentParser(description="启动时间记录网页端")
    parser.add_argument("--port", type=int, default=0, help="指定端口；默认自动从 8000 开始寻找")
    parser.add_argument("--no-browser", action="store_true", help="不自动打开浏览器")
    args = parser.parse_args()

    root = os.path.dirname(os.path.abspath(__file__))
    port = args.port or find_free_port(8000, 8010)
    handler = partial(QuietHandler, directory=root)
    server = http.server.ThreadingHTTPServer(("127.0.0.1", port), handler)
    url = f"http://127.0.0.1:{port}/"

    print("=" * 58)
    print("  时间记录 · 本地网页")
    print(f"  地址: {url}")
    print("  停止: Ctrl+C")
    print("=" * 58)

    if not args.no_browser:
        threading.Timer(0.6, lambda: webbrowser.open(url)).start()

    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\n正在停止...")
    finally:
        server.server_close()
    return 0


if __name__ == "__main__":
    sys.exit(main())