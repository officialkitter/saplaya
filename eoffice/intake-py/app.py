"""Saplaya e-Office intake service: POST /extract, GET /health. Only the gateway calls it."""
from __future__ import annotations

import hmac
import json
import logging
import os
import re
import socket
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import anthropic

from intake import IntakeError, extract

MAX_BODY = 8 * 1024 * 1024
KEY = os.environ.get("EOFFICE_SERVICE_KEY", "")
MODEL = os.environ.get("EOFFICE_INTAKE_MODEL", "claude-opus-5-5")
DAY = re.compile(r"^\d{4}-\d{2}-\d{2}$")
log = logging.getLogger("eoffice-intake")
client = anthropic.Anthropic() if os.environ.get("ANTHROPIC_API_KEY") else None


class Handler(BaseHTTPRequestHandler):
    server_version = "eoffice-intake"

    def _send(self, status: int, body: dict) -> None:
        data = json.dumps(body).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def log_message(self, fmt: str, *args) -> None:  # no order text in logs
        log.info("%s %s", self.command, self.path)

    def do_GET(self) -> None:
        if self.path == "/health":
            self._send(200, {"status": "ok", "service": "eoffice-intake", "ready": client is not None})
        else:
            self._send(404, {"error": "not found"})

    def do_POST(self) -> None:
        if self.path != "/extract":
            return self._send(404, {"error": "not found"})
        if KEY and not hmac.compare_digest(self.headers.get("x-eoffice-key", ""), KEY):
            return self._send(403, {"error": "forbidden"})
        if client is None:
            return self._send(503, {"error": "intake is not configured"})
        length = int(self.headers.get("Content-Length") or 0)
        if length <= 0 or length > MAX_BODY:
            return self._send(413, {"error": "request too large or empty"})
        try:
            body = json.loads(self.rfile.read(length))
        except (ValueError, UnicodeDecodeError):
            return self._send(400, {"error": "invalid request"})
        today = body.get("today") if isinstance(body, dict) else None
        if not isinstance(today, str) or not DAY.match(today):
            return self._send(400, {"error": "today is required"})
        text = body.get("text") if isinstance(body.get("text"), str) else None
        image = body.get("image") if isinstance(body.get("image"), dict) else None
        if not (text and text.strip()) and not image:
            return self._send(400, {"error": "text or image is required"})
        try:
            result = extract(client, MODEL, today=today, text=text[:8000] if text else None, image=image)
        except IntakeError as error:
            return self._send(422, {"error": str(error)})
        except anthropic.APIError as error:
            log.warning("model call failed: %s", type(error).__name__)
            return self._send(502, {"error": "the reader is unavailable"})
        return self._send(200, result.model_dump())


class DualStackServer(ThreadingHTTPServer):
    """Listens on IPv6 and IPv4, so Railway's private network (IPv6) and local tests both reach it."""

    address_family = socket.AF_INET6

    def server_bind(self) -> None:
        self.socket.setsockopt(socket.IPPROTO_IPV6, socket.IPV6_V6ONLY, 0)
        super().server_bind()


def main() -> None:
    logging.basicConfig(level=logging.INFO)
    if not KEY:
        log.warning("EOFFICE_SERVICE_KEY is not set: only run like this on your own computer")
    port = int(os.environ.get("PORT", "8082"))
    log.info("e-Office intake service on :%d", port)
    DualStackServer(("::", port), Handler).serve_forever()


if __name__ == "__main__":
    main()
