"""Copies the built browser to a folder of its own, so it can be used while the next build runs.

    py -3.14 -I tools/publish.py [dev] [--to E:/BrowserSSD/vela]

Only changed files are copied. Close the browser started from that folder first.
"""
import argparse
import shutil
import subprocess
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
from build import SRC, environment

ap = argparse.ArgumentParser()
ap.add_argument('flavor', nargs='?', default='dev')
ap.add_argument('--to', type=Path, default=Path('E:/BrowserSSD/vela'))
args = ap.parse_args()
out, to = SRC / 'out' / args.flavor, args.to
gn = SRC / 'buildtools/win/gn.exe'
listed = subprocess.run([gn, 'desc', str(out), '//chrome:chrome', 'runtime_deps'], cwd=SRC, env=environment(),
                        capture_output=True, text=True, check=True).stdout.splitlines()
files = {}
for line in [*listed, './vela_core/', './extensions/', './media_tools/']:
    path = (out / line.strip()).resolve()
    if not line.strip() or not path.is_relative_to(out) or path.suffix in ('.pdb', '.info'):
        continue
    for file in (path.rglob('*') if path.is_dir() else [path]):
        if file.is_file():
            files[file.relative_to(out)] = file
exe = to / 'chrome.exe'
if exe.exists():
    try:
        with open(exe, 'r+b'):
            pass
    except PermissionError:
        sys.exit(f'Закройте браузер, запущенный из {to}')
copied = size = 0
for name, file in files.items():
    target, stat = to / name, file.stat()
    if target.exists() and (target.stat().st_size, int(target.stat().st_mtime)) == (stat.st_size, int(stat.st_mtime)):
        continue
    target.parent.mkdir(parents=True, exist_ok=True)
    shutil.copy2(file, target)
    copied, size = copied + 1, size + stat.st_size
# Files that are gone from vela_core must not stay behind.
for file in (to / 'vela_core').rglob('*'):
    if file.is_file() and file.relative_to(to) not in files:
        file.unlink()
print(f'{len(files)} files, copied {copied} ({size / 1e9:.2f} GB) to {to}')
