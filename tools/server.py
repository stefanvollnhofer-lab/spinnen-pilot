"""Vorschau der Karten am PC: python tools/server.py, dann http://localhost:8799/tools/vorschau.html"""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path


class Handler(SimpleHTTPRequestHandler):
    extensions_map = {**SimpleHTTPRequestHandler.extensions_map, ".js": "text/javascript"}

    def end_headers(self):
        # nur die eigene HA-Seite darf die Projektdateien abholen (zum Hochladen über den File editor)
        self.send_header("Access-Control-Allow-Origin", "http://homeassistant.local")
        self.send_header("Access-Control-Allow-Private-Network", "true")
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def do_OPTIONS(self):
        self.send_response(204)
        self.end_headers()


ThreadingHTTPServer(("127.0.0.1", 8799), partial(Handler, directory=str(Path(__file__).parents[1]))).serve_forever()
