"""Packs uBlock Origin Lite (GPL-3.0) for installation together with the browser.

    py -3.14 -I tools/bundle_ublock.py

Takes the official release from GitHub, checks its hash and signs it with our
own key, which gives a constant id. The user can switch it off or remove it.
To update: put the new version and hash here, run again, then `build.py stage`.
"""
import hashlib
import json
import shutil
import subprocess
import sys
import urllib.request
import zipfile
from pathlib import Path

VERSION = '2026.1228.1533'
SHA256 = 'df2da56b58a3322df722771caad81fdf334a482f44254f9f010956d978a7daf0'
WORK = Path('E:/BrowserSSD')
REPO = Path(__file__).resolve().parent.parent
KEY = WORK / 'keys/ublock.pem'  # Not in the repository. A new key means a new id.

name = f'uBOLite_{VERSION}.chromium.zip'
archive = WORK / 'dl/ubol' / name
if not archive.exists():
    archive.parent.mkdir(parents=True, exist_ok=True)
    urllib.request.urlretrieve(f'https://github.com/uBlockOrigin/uBOL-home/releases/download/{VERSION}/{name}', archive)
if hashlib.sha256(archive.read_bytes()).hexdigest() != SHA256:
    sys.exit(f'wrong hash: {archive}')
source = WORK / 'tmp/ublock'
if source.exists():
    shutil.rmtree(source)
with zipfile.ZipFile(archive) as z:
    z.extractall(source)
command = [WORK / 'cft/chrome-win64/chrome.exe', f'--pack-extension={source}', '--no-message-box',
           f'--user-data-dir={WORK / "tmp/pack-profile"}']
if KEY.exists():
    command.append(f'--pack-extension-key={KEY}')
subprocess.run(command, check=True, timeout=60)
if not KEY.exists():
    KEY.parent.mkdir(exist_ok=True)
    shutil.move(source.with_suffix('.pem'), KEY)
crx = source.with_suffix('.crx')
data = crx.read_bytes()
assert data[:4] == b'Cr24'
# The id is in the signed header: field 1 of SignedData, 16 bytes.
header = data[12:12 + int.from_bytes(data[8:12], 'little')]
raw = header[header.rindex(b'\x0a\x10') + 2:][:16]
extension_id = ''.join(chr(97 + int(c, 16)) for c in raw.hex())
target = WORK / 'addons'
target.mkdir(exist_ok=True)
shutil.move(crx, target / 'ublock.crx')
version = json.loads((source / 'manifest.json').read_text('utf-8'))['version']
entry = json.dumps({extension_id: {'external_crx': 'ublock.crx', 'external_version': version}}, indent=2)
(target / 'external_extensions.json').write_text(entry)
# Ninja copies the list of Chromium over the staged one, so that is ours too.
(REPO / 'overlay/chrome/browser/extensions/default_extensions/external_extensions.json').write_text(entry)
print(extension_id, version, len(data))
