import json
from http.server import BaseHTTPRequestHandler

from server import load_usage


class handler(BaseHTTPRequestHandler):
    def do_GET(self):
        rows, issues = load_usage()
        body = json.dumps({"rows": rows, "issues": issues}).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)
