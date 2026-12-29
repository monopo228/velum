#!/usr/bin/env python3
"""Keep Vela's changes to Chromium as small per-topic patches.

  patches.py --src E:/BrowserSSD/src edit FILE...      remember the originals before editing
  patches.py --src E:/BrowserSSD/src export TOPIC FILE...  write patches/TOPIC.patch
  patches.py --src E:/BrowserSSD/src apply             copy overlay/ and apply all patches
  patches.py --src E:/BrowserSSD/src check             dry run: list patches that conflict
  patches.py --src E:/BrowserSSD/src status            changed files not covered by a patch

Originals live in <src>/../pristine, so the huge source tree needs no Git
repository. A file belongs to exactly one topic.
"""
import argparse
import difflib
import re
import shutil
import subprocess
import sys
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
PATCHES = REPO / 'patches'
OVERLAY = REPO / 'overlay'


def read(path):
    with open(path, encoding='utf-8', newline='') as f:
        return f.read()


def patched_files(patch):
    return re.findall(r'^\+\+\+ b/(.+)$', read(patch), re.M)


def series():
    return [PATCHES / n for n in read(PATCHES / 'series').split() if n]


def save_original(src, pristine, rel):
    if not (src / rel).is_file():
        raise SystemExit(f'no such file: {rel}')
    keep = pristine / rel
    if not keep.exists():
        keep.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(src / rel, keep)


def export(src, pristine, topic, files):
    # A file in two patches would be changed twice when they are applied.
    for patch in PATCHES.glob('*.patch'):
        held = {line[6:].strip() for line in patch.read_text(encoding='utf-8').splitlines() if line.startswith('+++ b/')}
        if patch.stem != topic and (both := held.intersection(files)):
            sys.exit(f'{patch.name} already holds {", ".join(sorted(both))}')
    out = []
    for rel in sorted(files):
        old, new = read(pristine / rel), read(src / rel)
        if old == new:
            continue
        out.append(f'diff --git a/{rel} b/{rel}\n')
        for line in difflib.unified_diff(old.splitlines(True), new.splitlines(True),
                                         f'a/{rel}', f'b/{rel}'):
            out.append(line if line.endswith('\n') else line + '\n\\ No newline at end of file\n')
    target = PATCHES / f'{topic}.patch'
    with open(target, 'w', encoding='utf-8', newline='') as f:
        f.write(''.join(out))
    names = [p.name for p in series()] if (PATCHES / 'series').exists() else []
    if target.name not in names:
        names.append(target.name)
        (PATCHES / 'series').write_text('\n'.join(names) + '\n', encoding='utf-8', newline='\n')
    print(f'{target.name}: {len(files)} file(s), {len(out)} lines')


def git_apply(src, patch, *flags):
    return subprocess.run(['git', 'apply', '--whitespace=nowarn', *flags, str(patch)],
                          cwd=src, capture_output=True, text=True, encoding='utf-8')


def sync_overlay(src):
    for f in OVERLAY.rglob('*'):
        if f.is_file():
            dest = src / f.relative_to(OVERLAY)
            # Unchanged files keep their timestamps, so nothing is rebuilt.
            if not dest.exists() or dest.read_bytes() != f.read_bytes():
                dest.parent.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(f, dest)


def main():
    ap = argparse.ArgumentParser(description=__doc__,
                                 formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--src', type=Path, required=True)
    ap.add_argument('command', choices=['edit', 'export', 'apply', 'check', 'status', 'overlay'])
    ap.add_argument('args', nargs='*')
    a = ap.parse_args()
    pristine = a.src.parent / 'pristine'
    if a.command == 'edit':
        for rel in a.args:
            save_original(a.src, pristine, rel)
    elif a.command == 'export':
        export(a.src, pristine, a.args[0], a.args[1:] or patched_files(PATCHES / f'{a.args[0]}.patch'))
    elif a.command == 'overlay':
        sync_overlay(a.src)
    elif a.command == 'status':
        covered = {f for p in series() for f in patched_files(p)}
        for f in pristine.rglob('*'):
            rel = f.relative_to(pristine).as_posix()
            if f.is_file() and rel not in covered and read(f) != read(a.src / rel):
                print('not exported:', rel)
    else:
        failed = 0
        for p in series():
            if git_apply(a.src, p, '--check', '-R').returncode == 0:
                print('already applied:', p.name)
                continue
            r = git_apply(a.src, p, '--check')
            if r.returncode:
                failed += 1
                print('CONFLICT:', p.name, '\n' + r.stderr.strip())
                continue
            if a.command == 'apply':
                for rel in patched_files(p):
                    save_original(a.src, pristine, rel)
                r = git_apply(a.src, p)
                if r.returncode:
                    raise SystemExit(r.stderr)
            print('ok:', p.name)
        if a.command == 'apply':
            sync_overlay(a.src)
        return 1 if failed else 0
    return 0


if __name__ == '__main__':
    sys.exit(main())
