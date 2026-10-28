"""Open the independent pickup audition over loopback HTTP."""
import argparse
from functools import partial
from http.server import SimpleHTTPRequestHandler,ThreadingHTTPServer
import json
from pathlib import Path
from urllib.parse import unquote,urlsplit,quote
from urllib.request import urlopen
import webbrowser

ROOT=Path(__file__).resolve().parents[2]
OUT=ROOT/'experiments/.runtime/pickup-audition'
PORT=8767
ADDRESS=f'http://127.0.0.1:{PORT}'
IDENTITY='TabLens pickup audition'


class Handler(SimpleHTTPRequestHandler):
    def do_GET(self):
        path=unquote(urlsplit(self.path).path)
        if path=='/health':
            data=json.dumps({'app':IDENTITY}).encode()
            self.send_response(200);self.send_header('Content-Type','application/json');self.send_header('Content-Length',str(len(data)));self.end_headers();self.wfile.write(data);return
        if path in ('/','/index.html'):
            self.path='/'+quote('试听.html')
        elif path=='/favicon.ico':
            self.send_response(204);self.end_headers();return
        elif path!='/试听.html' and not (path.count('/')==1 and Path(path).suffix in ('.mp3','.wav')):
            self.send_error(404);return
        try:super().do_GET()
        except (BrokenPipeError,ConnectionAbortedError,ConnectionResetError):pass

    def log_message(self,*args):pass


def main():
    parser=argparse.ArgumentParser(description=__doc__);parser.add_argument('--open-browser',action='store_true');args=parser.parse_args()
    if not (OUT/'试听.html').is_file():raise RuntimeError('Audition is not generated yet')
    try:host=ThreadingHTTPServer(('127.0.0.1',PORT),partial(Handler,directory=str(OUT)))
    except OSError:
        with urlopen(ADDRESS+'/health',timeout=2) as response:
            if json.load(response).get('app')!=IDENTITY:raise RuntimeError('Audition port is occupied')
        if args.open_browser:webbrowser.open(ADDRESS)
        return
    if args.open_browser:webbrowser.open(ADDRESS)
    print(ADDRESS,flush=True)
    try:host.serve_forever()
    finally:host.server_close()


if __name__=='__main__':main()
