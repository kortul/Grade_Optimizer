"""Local unified review site. Run python preview.py from any directory."""
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit
import webbrowser

class Preview(SimpleHTTPRequestHandler):
    def __init__(self,*args,**kwargs):
        super().__init__(*args,directory=str(Path(__file__).resolve().parent),**kwargs)
    def send_head(self):
        if urlsplit(self.path).path in ('/', '/index.html'):
            self.path = '/analysis-integration.html'
        return super().send_head()
    def list_directory(self,path):
        self.send_error(404)
    def end_headers(self):
        self.send_header('Cache-Control','no-store')
        super().end_headers()

if __name__ == '__main__':
    with ThreadingHTTPServer(('127.0.0.1',8179),Preview) as server:
        url='http://127.0.0.1:8179/'
        print(url,flush=True)
        webbrowser.open(url)
        server.serve_forever()
