"""Run the Lambda HTTP handler on loopback for local planner development."""

import argparse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import os
from urllib.parse import urlsplit

from backend.handler import lambda_handler


class Handler(BaseHTTPRequestHandler):
    def _dispatch(self):
        length = int(self.headers.get("Content-Length", "0"))
        if length < 0 or length > 1_000_000:
            self.send_error(413, "Request body is too large")
            return
        result = lambda_handler({
            "requestContext": {"http": {"method": self.command}},
            "rawPath": urlsplit(self.path).path,
            "body": self.rfile.read(length).decode("utf-8") if length else None,
        }, None)
        self.send_response(result["statusCode"])
        for key, value in result["headers"].items():
            self.send_header(key, value)
        body = result["body"].encode("utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    do_GET = do_POST = do_OPTIONS = _dispatch


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=3001)
    args = parser.parse_args()
    os.environ["AWS_SAM_LOCAL"] = "true"
    with ThreadingHTTPServer(("127.0.0.1", args.port), Handler) as server:
        print(f"ShaadiSync API on http://127.0.0.1:{args.port}", flush=True)
        server.serve_forever()
