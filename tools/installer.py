"""Makes one file that installs Velum on any computer.

    py -3.14 -I tools/installer.py [release|dev] [-j 10] [--no-build]

Chromium's mini_installer does the work, tools/setup/Setup.cs is the window
around it with the terms of use. The result: E:/BrowserSSD/installer.
"""
import argparse
import hashlib
import os
import re
import subprocess
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
from build import REPO, SRC, WORK, environment
from version import constant

ap = argparse.ArgumentParser()
ap.add_argument('flavor', nargs='?', default='release')
ap.add_argument('--version', default=constant('kReleaseVersion'), help='see tools/version.py')
ap.add_argument('-j', default='10')
ap.add_argument('--no-build', action='store_true', help='only the window around the built mini_installer.exe')
args = ap.parse_args()
out = SRC / 'out' / args.flavor
if not args.no_build:
    build = [sys.executable, '-I', str(REPO / 'tools/build.py'), 'build', args.flavor]
    subprocess.run([*build, 'chrome', 'setup.exe', '-j', args.j], check=True)
    # Ninja does not know the folders of Vela, so it has to be told to pack again.
    for name in ('chrome.7z', 'chrome.packed.7z', 'mini_installer.exe'):
        (out / name).unlink(missing_ok=True)
    subprocess.run([*build, 'mini_installer', '-j', args.j], check=True)

listed = subprocess.run([SRC / 'third_party/lzma_sdk/bin/win64/7za.exe', 'l', '-ba', '-slt', out / 'chrome.7z'],
                        capture_output=True, text=True, encoding='utf-8', errors='replace', check=True).stdout.replace('\\', '/')
for name in ('vela_core/manifest.json', 'vela_core/legal/terms.txt', 'vela_core/legal/terms.en.txt', 'vela_core/_locales/en/messages.json', 'media_tools/yt-dlp.exe', 'media_tools/ffmpeg.exe',
             'Extensions/ublock.crx', 'Extensions/external_extensions.json', 'Locales/ru.pak', 'chrome.dll'):
    if name.lower() not in listed.lower():
        sys.exit(f'{name} is not in the installer')

# An empty list means no blocker: so it was up to 0.8.2.
names = subprocess.run([SRC / 'third_party/lzma_sdk/bin/win64/7za.exe', 'e', '-so', out / 'chrome.7z', '-r', 'external_extensions.json'],
                       capture_output=True, text=True, check=True).stdout
if 'ublock.crx' not in names:
    sys.exit('The blocker is not in the list of extensions')

terms = REPO / 'legal/terms.txt'
day, month, year = re.search(r'от (\d+) (\S+) (\d{4})', terms.read_text('utf-8')).groups()
months = 'января февраля марта апреля мая июня июля августа сентября октября ноября декабря'.split()
if f'{int(day)} {"January February March April May June July August September October November December".split()[months.index(month)]} {year}' not in (REPO / 'legal/terms.en.txt').read_text('utf-8'):
    sys.exit('The translation of the terms has another date')
tmp = WORK / 'tmp/setup'
tmp.mkdir(parents=True, exist_ok=True)
(tmp / 'terms.version').write_text(f'{year}-{months.index(month) + 1:02}-{int(day):02}', 'utf-8')
four = '.'.join((args.version.split('.') + ['0'] * 4)[:4])
(tmp / 'version.cs').write_text(
    'using System.Reflection;\n[assembly: AssemblyTitle("Velum Setup")]\n[assembly: AssemblyProduct("Velum")]\n[assembly: AssemblyCompany("North Bačka Software")]\n'
    f'[assembly: AssemblyVersion("{four}")]\n[assembly: AssemblyInformationalVersion("{args.version}")]\n', 'utf-8-sig')
theme = REPO / 'overlay/chrome/app/theme/chromium'
target = WORK / 'installer' / f'Velum-{args.version}-Setup.exe'
target.parent.mkdir(exist_ok=True)
resources = {'mini_installer.exe': out / 'mini_installer.exe', 'terms.txt': terms, 'terms.en.txt': REPO / 'legal/terms.en.txt', 'terms.version': tmp / 'terms.version',
             'velum.ico': theme / 'win/chromium.ico', 'velum.png': theme / 'product_logo_256.png'}
subprocess.run([Path(os.environ['SYSTEMROOT']) / 'Microsoft.NET/Framework64/v4.0.30319/csc.exe', '/nologo', '/codepage:65001',
                '/target:winexe', '/platform:x64', '/optimize+', f'/out:{target}', f'/win32icon:{theme / "win/chromium.ico"}',
                f'/win32manifest:{REPO / "tools/setup/app.manifest"}', '/r:System.Windows.Forms.dll', '/r:System.Drawing.dll',
                *(f'/resource:{file},{name}' for name, file in resources.items()),
                REPO / 'tools/setup/Setup.cs', tmp / 'version.cs'], check=True, env=environment())
print(f'{target}: {target.stat().st_size / 1e6:.0f} MB, sha256 {hashlib.sha256(target.read_bytes()).hexdigest()}')
