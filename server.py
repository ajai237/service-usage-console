from __future__ import annotations

import json
from collections import Counter
from datetime import date
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse

ROOT = Path(__file__).resolve().parent
DATA_PATH = ROOT / "service-usage.json"


def load_usage():
    """Load, normalize, and validate source rows without hiding data issues."""
    source = json.loads(DATA_PATH.read_text(encoding="utf-8"))
    rows, seen = [], set()
    issues = Counter()
    for index, item in enumerate(source):
        if not isinstance(item, dict):
            issues["invalid_rows"] += 1
            continue
        service = str(item.get("service") or "Unknown").strip().lower()
        identity = (item.get("date"), service, item.get("region"), item.get("requests"), item.get("errors"), item.get("p95_ms"), item.get("cost_usd"))
        if identity in seen:
            issues["duplicate_rows"] += 1
            continue
        seen.add(identity)
        original_service = str(item.get("service") or "Unknown").strip()
        if original_service != service:
            issues["service_case_variants"] += 1
        try:
            date.fromisoformat(str(item["date"]))
        except (KeyError, ValueError, TypeError):
            issues["invalid_rows"] += 1
            continue
        try:
            requests = max(0, int(item.get("requests") or 0))
            errors = max(0, int(item.get("errors") or 0))
        except (ValueError, TypeError):
            issues["invalid_rows"] += 1
            continue
        p95 = item.get("p95_ms")
        try:
            p95 = float(p95) if p95 is not None and float(p95) >= 0 else None
        except (ValueError, TypeError):
            p95 = None
        if p95 is None:
            issues["missing_latency"] += 1
        raw_cost = item.get("cost_usd")
        try:
            raw_cost = float(raw_cost) if raw_cost is not None else None
        except (ValueError, TypeError):
            raw_cost = None
        cost = raw_cost
        if cost is not None and cost < 0:
            issues["negative_costs"] += 1
            cost = None
        rows.append({
            "date": str(item["date"]), "service": service, "region": str(item.get("region") or "unknown"),
            "requests": requests, "errors": errors, "p95_ms": p95, "cost_usd": cost,
            "source_cost_usd": raw_cost,
            "quality": (["latency_missing"] if p95 is None else []) + (["negative_cost"] if raw_cost is not None and raw_cost < 0 else []) + (["service_case_normalized"] if original_service != service else []),
            "source_index": index,
        })
    rows.sort(key=lambda r: (r["date"], r["service"]))
    issues["source_rows"] = len(source)
    issues["included_rows"] = len(rows)
    return rows, dict(issues)


class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        path = urlparse(self.path).path
        if path == "/api/usage":
            rows, issues = load_usage()
            payload = json.dumps({"rows": rows, "issues": issues}, separators=(",", ":")).encode()
            self.send_response(200)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Length", str(len(payload)))
            self.end_headers()
            self.wfile.write(payload)
            return
        if path == "/" or path == "/index.html":
            path = "/index.html"
        file_path = (ROOT / path.lstrip("/")).resolve()
        if ROOT not in file_path.parents or not file_path.is_file():
            self.send_error(404)
            return
        content_type = "text/html; charset=utf-8" if file_path.suffix == ".html" else "text/css; charset=utf-8" if file_path.suffix == ".css" else "text/javascript; charset=utf-8" if file_path.suffix == ".js" else "application/octet-stream"
        body = file_path.read_bytes()
        self.send_response(200)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, fmt, *args):
        print(f"[{self.log_date_time_string()}] {fmt % args}")


if __name__ == "__main__":
    host, port = "127.0.0.1", 8000
    print(f"Service Usage Console → http://{host}:{port}")
    ThreadingHTTPServer((host, port), Handler).serve_forever()
