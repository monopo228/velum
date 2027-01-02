"""Changes the address of the project on GitHub everywhere at once.

    py -3.14 -I tools/address.py                   where the project is and what else names an address
    py -3.14 -I tools/address.py NorthBacka/velum  after the move: the project is there now

Run the second after GitHub has moved the repository: links in the documents and
the terms, the scripts, the site and both public copies then use the new
address. Nothing is sent anywhere. What installed browsers need is left alone:
kReleaseAddresses in release.h and PACKAGES in release.py keep the old names.
"""
import argparse
import re
import subprocess
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
from build import REPO, WORK
from version import HEADER, constant

ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
ap.add_argument('address', nargs='?', help='owner/name')
a = ap.parse_args()

# Notes about the past are not changed.
HISTORY = {'PROGRESS.md', 'DECISIONS.md', 'docs/NEXT_BUILD.md', 'docs/MOVE.md'}
KEPT = {'overlay/vela/updates/release.h', 'tools/release.py', 'tools/address.py'}
old = constant('kReleaseRepository')
known = re.findall(r'"([\w.-]+/[\w.-]+)",', HEADER.read_text('utf-8').split('kReleaseAddresses', 1)[1].split('}', 1)[0])


def forms(address):
    owner, name = address.split('/')
    return {f'github.com/{owner}/{name}', f'{owner.lower()}.github.io/{name}'}


def git(*args, at=REPO):
    return subprocess.run(['git', '-C', str(at), *args], capture_output=True, check=True, encoding='utf-8').stdout.strip()


texts = {}
for name in git('ls-files', '-z').split('\0'):
    if name and name not in HISTORY | KEPT and '/vendor/' not in name:
        try:
            texts[name] = (REPO / name).read_bytes().decode()
        except (UnicodeDecodeError, FileNotFoundError):
            pass
copies = [copy for copy in (WORK / 'public/velum', WORK / 'public/site') if (copy / '.git').exists()]

if a.address and a.address != old:
    if a.address not in known:
        sys.exit(f'Browsers do not look at {a.address}: add it to kReleaseAddresses in release.h first')
    found = subprocess.run(['gh', 'api', f'repos/{a.address}', '--jq', '.full_name'], capture_output=True, text=True).stdout.strip()
    if found != a.address:
        sys.exit(f'GitHub does not have {a.address} yet' + (f', it is {found}' if '/' in found and ' ' not in found else ''))
    changes = {f'github.com/{old}': f'github.com/{a.address}',
               '{}.github.io/{}'.format(*old.lower().split('/')): '{}.github.io/{}'.format(*a.address.lower().split('/'))}
    for name, text in texts.items():
        new = text
        for was, now in changes.items():
            new = new.replace(was, now)
        if new != text:
            (REPO / name).write_bytes(new.encode())
            texts[name] = new
            print(f'  {name}')
    header = HEADER.read_bytes().decode()
    HEADER.write_bytes(header.replace(f'kReleaseRepository[] = "{old}"', f'kReleaseRepository[] = "{a.address}"').encode())
    for copy in copies:
        git('remote', 'set-url', 'origin', f'https://github.com/{a.address}.git', at=copy)
    old = a.address

print(f'The project is at {old}; browsers look at {", then ".join(known)}')
bad = [f'  {name}: names {form}' for name, text in texts.items() for address in known if address != old for form in forms(address) if form in text.lower() or form in text]
bad += [f'  {copy}: origin is {url}' for copy in copies if (url := git('remote', 'get-url', 'origin', at=copy)) != f'https://github.com/{old}.git']
if old not in known:
    bad.append(f'  release.h: browsers do not look at {old}')
if bad:
    sys.exit('Another address is left in:\n' + '\n'.join(bad))
print('No other address is left')
