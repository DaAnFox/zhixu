from http.server import HTTPServer, BaseHTTPRequestHandler
import json
import sys
from datetime import datetime

class Handler(BaseHTTPRequestHandler):
    def do_POST(self):
        length = int(self.headers.get('content-length', 0))
        body = self.rfile.read(length).decode('utf-8')
        time = datetime.now().strftime('%H:%M:%S.%f')[:-3]
        try:
            data = json.loads(body)
            print(f"[{time}] {data}")
            sys.stdout.flush()
        except:
            print(f"[{time}] {body}")
            sys.stdout.flush()
        self.send_response(200)
        self.end_headers()
        self.wfile.write(b"ok")

    def log_message(self, format, *args):
        pass

print("HTTP debug server listening on http://localhost:9999")
sys.stdout.flush()
server = HTTPServer(("localhost", 9999), Handler)
server.serve_forever()
