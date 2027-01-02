"""Makes the copy of the source code that anyone may see.

    py -3.14 -I tools/public.py               only the folder E:/BrowserSSD/public/velum
    py -3.14 -I tools/public.py --commit "What is new"

This repository has working notes and the name of its author in every commit, so
it is not published itself. Only the files below go out, as new commits of the
account that owns the public repository. Nothing is sent anywhere: look at the
folder and run `git push` there.
"""
import argparse
import getpass
import re
import shutil
import subprocess
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
from build import REPO, WORK
from version import constant

# Everything else stays here. A new document has to be added on purpose.
FOLDERS = ('branding/', 'legal/', 'modules/', 'overlay/', 'patches/', 'site/', 'tests/', 'tools/')
FILES = {'.gitattributes', '.gitignore', 'ARCHITECTURE.md', 'BUILD.md', 'DECISIONS.md', 'KNOWN_ISSUES.md', 'UPDATE.md',
         'docs/MODULES.md', 'docs/SYNC.md'}
PRIVATE = {'tests/ntp/grid.png'}
RENAMED = {'docs/public/README.md': 'README.md', 'docs/public/start.png': 'docs/start.png', 'docs/public/README.en.md': 'README.en.md', 'legal/LICENSE.txt': 'LICENSE'}
SECRETS = re.compile(rb'-----BEGIN [A-Z ]*PRIVATE KEY|gh[pousr]_[A-Za-z0-9]{30}|github_pat_\w{20}|AIza[\w-]{35}|GOCSPX-[\w-]{20}|sk-[A-Za-z0-9-]{24}|(?<![\w+/])AKIA[A-Z0-9]{16}(?![\w+/])')

ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
ap.add_argument('--commit', metavar='MESSAGE')
a = ap.parse_args()


def git(*args, at=REPO):
    return subprocess.run(['git', '-C', str(at), *args], capture_output=True, check=True).stdout.decode()


if git('status', '--porcelain'):
    sys.exit('Commit the changes here first: only what is saved goes out')
tracked = git('ls-files', '-z').split('\0')[:-1]
files = {name: name for name in tracked if (name.startswith(FOLDERS) or name in FILES) and name not in PRIVATE}
files |= {target: name for name, target in RENAMED.items() if name in tracked}
files |= {name.replace('docs/public/', 'docs/'): name for name in tracked if name.startswith('docs/public/shots/')}

# Names that must not go out are taken from this computer, not written here.
owner = [git('config', 'user.email').strip(), *git('config', 'user.name').split(), getpass.getuser(), REPO.parent.name]
owner.append(owner[0].split('@')[0])
words = [form for word in {w for w in owner if len(w) > 3} for form in (word.encode(), word.encode('utf-16-le'))]
bad = []
for name in set(files.values()):
    data = (REPO / name).read_bytes()
    low = data.lower()
    # Random letters in packed code of others may look like a short name.
    foreign = '/vendor/' in name
    hits = [w for w in words if (w.lower() in low if not foreign else re.search(rb'(?<![\w+/])' + re.escape(w) + rb'(?![\w+/])', data))]
    if hits or SECRETS.search(data):
        bad.append(name)
if bad:
    sys.exit('Personal data or a secret, nothing was copied:\n  ' + '\n  '.join(sorted(bad)))

target = WORK / 'public/velum'
target.mkdir(parents=True, exist_ok=True)
if not (target / '.git').exists():
    git('init', '-q', '-b', 'main', '--object-format=sha1', at=target)
    git('remote', 'add', 'origin', f'https://github.com/{constant("kReleaseRepository")}.git', at=target)
for old in target.rglob('*'):
    if old.is_file() and '.git' not in old.relative_to(target).parts and old.relative_to(target).as_posix() not in files:
        old.unlink()
for name, source in files.items():
    (target / name).parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(REPO / source, target / name)
print(f'{target}: {len(files)} files, {sum((target / n).stat().st_size for n in files) / 1e6:.0f} MB; {len(tracked) - len(set(files.values()) & set(tracked))} stay here')

if a.commit:
    email = git('config', '--default', '', 'user.email', at=target).strip()
    if not email.endswith('@users.noreply.github.com'):
        sys.exit(f'Set user.name and user.email of {target} to those of the GitHub account, the address must end with @users.noreply.github.com')
    git('add', '-A', at=target)
    if git('status', '--porcelain', at=target):
        git('commit', '-q', '-m', a.commit, at=target)
    sys.stdout.reconfigure(errors='replace')
    print(git('log', '--oneline', '-3', '--format=%h %an <%ae> %s', at=target))
