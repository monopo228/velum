"""Prepares a release for GitHub, and publishes it when told to.

    py -3.14 -I tools/release.py --notes "Что нового"        only the folder
    py -3.14 -I tools/release.py --notes "..." --publish     and to GitHub

Run tools/installer.py release first. The folder E:/BrowserSSD/releases/v0.8.0 gets
    Velum-0.8.0-Setup.exe    for people who do not have Velum
    Velum-0.8.0-Update.exe   the same without the window, for the browser itself
    velum.json               what is new, where it is and the signature
Publishing needs GitHub's program gh with the user signed in. Without it the
three files can be put on the page "New release" by hand, with the tag v0.8.0.
"""
import argparse
import hashlib
import json
import shutil
import subprocess
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
from build import REPO, SRC, WORK
from version import build_number, constant

# Browsers up to 0.11.3 refuse a package at any other address. GitHub leads from
# it to where the project is now, and newer browsers take only the name of the
# file from it. So it stays the same after a move of the project.
PACKAGES = 'monopo228/velum'

ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
ap.add_argument('--notes', required=True, help='shown to people in the settings')
ap.add_argument('--key', default='E:/BrowserSSD/keys/velum-update.pem')
ap.add_argument('--publish', action='store_true')
a = ap.parse_args()

version, build, repository = constant('kReleaseVersion'), build_number(), constant('kReleaseRepository')
if not repository:
    sys.exit('No repository in overlay/vela/updates/release.h: installed browsers would not know where to look')
setup = WORK / 'installer' / f'Velum-{version}-Setup.exe'
package = SRC / 'out/release/mini_installer.exe'
# The number inside the package must be the promised one, or browsers would
# install it again and again.
found = subprocess.run(['powershell', '-NoProfile', '-Command', f"(Get-Item '{package}').VersionInfo.ProductVersion"],
                       capture_output=True, text=True, check=True).stdout.strip()
if found != build:
    sys.exit(f'{package} is {found}, not {build}: run tools/installer.py release')
if not setup.exists() or setup.stat().st_mtime < package.stat().st_mtime:
    sys.exit(f'{setup} is older than the package: run tools/installer.py release')

folder = WORK / 'releases' / f'v{version}'
folder.mkdir(parents=True, exist_ok=True)
update = folder / f'Velum-{version}-Update.exe'
shutil.copyfile(package, update)
shutil.copyfile(setup, folder / setup.name)
with open(update, 'rb') as f:
    digest = hashlib.file_digest(f, 'sha256').hexdigest()
manifest = json.dumps({
    'format': 1, 'version': version, 'build': build, 'size': update.stat().st_size, 'sha256': digest,
    'url': f'https://github.com/{PACKAGES}/releases/download/v{version}/{update.name}',
    'published': time.strftime('%Y-%m-%d'), 'notes': a.notes}, ensure_ascii=False)
draft = folder / 'manifest.tmp'
draft.write_text(manifest, 'utf-8', newline='')
signature = subprocess.run(['node', str(REPO / 'tools/update_keys.mjs'), 'sign', str(draft), a.key],
                           capture_output=True, text=True, check=True).stdout.strip()
draft.unlink()
(folder / 'velum.json').write_text(json.dumps({'manifest': manifest, 'signature': signature}, ensure_ascii=False), 'utf-8', newline='')
print(f'{folder}: Velum {version}, build {build}')

if a.publish:
    gh = shutil.which('gh')
    if not gh:
        sys.exit("GitHub's program gh is not installed: put the three files on the page by hand")
    found = subprocess.run([gh, 'api', f'repos/{repository}', '--jq', '.full_name'], capture_output=True, text=True).stdout.strip()
    if found != repository:
        sys.exit(f'{repository} is not where the project is: run tools/address.py')
    # A draft first: browsers must not see a release with half of its files.
    subprocess.run([gh, 'release', 'create', f'v{version}', '--repo', repository, '--title', f'Velum {version}',
                    '--notes', a.notes, '--draft', *map(str, sorted(folder.iterdir()))], check=True)
    subprocess.run([gh, 'release', 'edit', f'v{version}', '--repo', repository, '--draft=false', '--latest'], check=True)
    print(f'https://github.com/{repository}/releases/tag/v{version}')
