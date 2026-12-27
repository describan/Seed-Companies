"""
Adaptador WSGI para ejecutar la aplicación en PythonAnywhere (o Gunicorn/Waitress)
sin dependencias externas, reutilizando toda la lógica de backend/server.py.
"""

import io
import sys
from http import HTTPStatus
from http.client import HTTPMessage
from pathlib import Path

# Asegurar que la carpeta backend/ esté en sys.path
BACKEND_DIR = Path(__file__).resolve().parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from database import init_db
from server import AppHandler

# Inicializar las tablas SQLite al arrancar el worker WSGI
init_db()


class WSGIAppHandler(AppHandler):
    """Subclase de AppHandler que captura la respuesta en memoria para WSGI."""

    def __init__(self, method: str, path: str, headers: HTTPMessage, body: bytes):
        self.command = method
        self.path = path
        self.headers = headers
        self.rfile = io.BytesIO(body)
        self.wfile = io.BytesIO()
        self.client_address = ("wsgi", 0)
        self._status_code = 200
        self._headers_out: list[tuple[str, str]] = []

    def send_response(self, code: int, message: str | None = None) -> None:
        self._status_code = code

    def send_header(self, keyword: str, value: str) -> None:
        self._headers_out.append((keyword, value))

    def end_headers(self) -> None:
        pass

    def send_error(self, code: int, message: str | None = None, explain: str | None = None) -> None:
        self._status_code = code
        text = (message or "Error").encode("utf-8")
        self._headers_out = [("Content-Type", "text/plain; charset=utf-8"), ("Content-Length", str(len(text)))]
        self.wfile = io.BytesIO(text)

    def log_message(self, format: str, *args) -> None:
        pass


def _build_headers(environ: dict) -> HTTPMessage:
    headers = HTTPMessage()
    if environ.get("CONTENT_TYPE"):
        headers["Content-Type"] = environ["CONTENT_TYPE"]
    if environ.get("CONTENT_LENGTH"):
        headers["Content-Length"] = environ["CONTENT_LENGTH"]
    for key, val in environ.items():
        if key.startswith("HTTP_"):
            name = key[5:].replace("_", "-").title()
            headers[name] = val
    return headers


def application(environ: dict, start_response):
    """Punto de entrada estándar WSGI."""
    method = environ.get("REQUEST_METHOD", "GET").upper()
    path = environ.get("PATH_INFO", "/")
    query = environ.get("QUERY_STRING", "")
    if query:
        path = f"{path}?{query}"

    try:
        content_length = int(environ.get("CONTENT_LENGTH") or 0)
    except ValueError:
        content_length = 0
    body = environ["wsgi.input"].read(content_length) if content_length > 0 else b""

    headers = _build_headers(environ)
    handler = WSGIAppHandler(method, path, headers, body)

    dispatch = {
        "GET": handler.do_GET,
        "POST": handler.do_POST,
        "PUT": handler.do_PUT,
        "DELETE": handler.do_DELETE,
        "OPTIONS": handler.do_OPTIONS,
    }
    fn = dispatch.get(method)
    if fn is None:
        handler.send_error(405, "Method Not Allowed")
    else:
        fn()

    try:
        phrase = HTTPStatus(handler._status_code).phrase
    except ValueError:
        phrase = "OK"

    status_line = f"{handler._status_code} {phrase}"
    start_response(status_line, handler._headers_out)
    return [handler.wfile.getvalue()]
