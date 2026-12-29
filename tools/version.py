"""Shows or changes the version of Velum.

    py -3.14 -I tools/version.py              what it is now
    py -3.14 -I tools/version.py 0.8.1        a new version, the build number grows by one

People see "0.8.1". What is newer is decided by the version of chrome.exe, the
one of Chromium with a longer last part: 113 becomes 11301, 11302 and so on.
Chromium's installer needs it: it puts a new version next to the running one
only if the numbers differ.
"""
import re
import subprocess
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
from build import REPO, SRC

HEADER = REPO / 'overlay/vela/updates/release.h'
NUMBERS = SRC / 'chrome/VERSION'


def constant(name):
    return re.search(rf'{name}\[\] = "([^"]*)"', HEADER.read_text('utf-8'))[1]


def build_number():
    return '.'.join(re.findall(r'=(\d+)', NUMBERS.read_text('utf-8')))


def change(version):
    if not re.fullmatch(r'\d+\.\d+\.\d+', version):
        sys.exit('A version looks like 0.8.1')
    if tuple(map(int, version.split('.'))) <= tuple(map(int, constant('kReleaseVersion').split('.'))):
        sys.exit(f'It is already {constant("kReleaseVersion")}')
    patch = int(re.search(r'PATCH=(\d+)', NUMBERS.read_text('utf-8'))[1])
    if patch % 100 == 99:
        sys.exit('No numbers left for this version of Chromium')
    HEADER.write_text(re.sub(r'(kReleaseVersion\[\] = )"[^"]*"', rf'\1"{version}"', HEADER.read_text('utf-8')), 'utf-8', newline='\n')
    NUMBERS.write_text(re.sub(r'PATCH=\d+', f'PATCH={patch + 1}', NUMBERS.read_text('utf-8')), 'utf-8', newline='\n')
    patches = [sys.executable, '-I', str(REPO / 'tools/patches.py'), '--src', str(SRC)]
    held = re.findall(r'^\+\+\+ b/(.+)$', (REPO / 'patches/updates.patch').read_text('utf-8'), re.M)
    subprocess.run([*patches, 'export', 'updates', *held], check=True)
    subprocess.run([*patches, 'overlay'], check=True)


if __name__ == '__main__':
    if len(sys.argv) > 1:
        change(sys.argv[1])
    print(f'Velum {constant("kReleaseVersion")}, build {build_number()}')
