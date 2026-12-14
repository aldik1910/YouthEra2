"""Build a separate static copy with the original Tamyr web configuration."""
import argparse
import json
from pathlib import Path
import re
import shutil

root = Path(__file__).resolve().parent
src = root / 'frontend'
dest = root / 'dist'

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('original', type=Path, help='Original Tamyr index.html')
    args = parser.parse_args()
    if dest.exists():
        parser.error('dist already exists. Rename it before building another copy.')
    original = args.original.read_text(encoding='utf-8')
    match = re.search(r'const\s+FIREBASE_CONFIG\s*=\s*\{(.*?)\}\s*;', original, re.S)
    if not match:
        parser.error('Could not find the original FIREBASE_CONFIG object.')
    # Only accept the public Firebase web fields as literal strings. Never evaluate input.
    fields = ('apiKey', 'authDomain', 'projectId', 'storageBucket', 'messagingSenderId',
              'appId', 'measurementId', 'databaseURL')
    pairs = re.findall(r'''(?m)^\s*["']?(\w+)["']?\s*:\s*["']([^"'\r\n]+)["']''', match[1])
    config = {k: v for k, v in pairs if k in fields}
    if not all(config.get(k) for k in ('apiKey', 'authDomain', 'projectId', 'appId')):
        parser.error('Incomplete Firebase web configuration. Check the original file.')
    js = (src / 'app.js').read_text(encoding='utf-8')
    marker = 'const FIREBASE_CONFIG=null;'
    if js.count(marker) != 1:
        parser.error('Unexpected configuration marker in app.js')
    js = js.replace(marker, 'const FIREBASE_CONFIG=' + json.dumps(config, indent=2) + ';')
    data = {p.stem: json.loads(p.read_bytes()) for p in sorted((src/'orgs').glob('*.json'))}
    catalog = json.dumps(data, ensure_ascii=False, separators=(',', ':')).replace('<', r'\u003c')
    html = (src / 'index.html').read_text(encoding='utf-8')
    html = html.replace('<script src="app.js">',
                        '<script type="application/json" id="local-orgs">' + catalog +
                        '</script>\n<script src="app.js">')
    shutil.copytree(src, dest)
    (dest / 'app.js').write_text(js, encoding='utf-8')
    (dest / 'index.html').write_text(html, encoding='utf-8')
    print('Ready: dist/index.html')

if __name__ == '__main__':
    main()
