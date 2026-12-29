#!/usr/bin/env python3
"""Fetch the DEPS entries that the official Chromium source tarball leaves out.

The tarball is produced on Linux, so Windows-only repositories and all prebuilt
host tools (clang, rust, node, gn, ...) are missing. This script evaluates DEPS
for a win/x64 checkout and downloads what is absent, at the pinned revisions.

  fetch_win_deps.py --src E:/BrowserSSD/src --list          show what is missing
  fetch_win_deps.py --src E:/BrowserSSD/src [--only REGEX]  download in parallel

GCS objects are verified against the sha256 in DEPS. Git dependencies are
checked out at the exact commit. CIPD verifies its own packages.
"""
import argparse
import concurrent.futures as cf
import hashlib
import os
import re
import shutil
import subprocess
import sys
import tarfile
import urllib.parse
import zipfile
from pathlib import Path

BUILTIN_VARS = {
    'host_os': 'win', 'host_cpu': 'x64',
    'checkout_win': True, 'checkout_x64': True,
    **{f'checkout_{n}': False for n in (
        'linux', 'mac', 'ios', 'android', 'chromeos', 'fuchsia',
        'x86', 'arm', 'arm64', 'mips', 'mips64', 'ppc', 's390', 'riscv64',
        'loong64')},
}
# Not needed to build or run the browser.
SKIP = re.compile(
    r'(^|/)(web_tests|test_data|testdata|perfetto/test|VK-GL-CTS|'
    r'lighttpd|chromevox|catapult_build|webpagereplay|wpr|'
    r'clang-format|clang_format|speedometer|jetstream|motionmark|'
    r'test_fonts|test_traces|crossbench|instrumented_libs|'
    # Other platforms, test corpora, updater and infrastructure clients.
    r'linux(-amd64)?|windows_386|apache-win32|apache-windows-arm64|'
    r'updater|enterprise_companion|meet_effects(_videos)?|website|'
    r'emscripten-releases|windows-arm64|wasm_corpus|perftest_data|page_sets|skia_goldctl|resultdb|luci-go|'
    r'js_code_coverage|chromium-bidi|webgpu-cts|webgl)(/|$)'
    r'|opus/tests|base/tracing/test', re.I)


class Str(str):
    pass


def load_deps(path):
    scope = {'Str': Str}
    text = path.read_text(encoding='utf-8')
    raw = {}
    scope['Var'] = lambda name: '{' + name + '}'
    exec(compile(text, str(path), 'exec'), scope)  # DEPS is Python by design
    raw = dict(scope['vars'])
    raw.update(BUILTIN_VARS)
    return scope, raw


def resolve(value, variables):
    for _ in range(8):
        if not isinstance(value, str) or '{' not in value:
            break
        new = re.sub(r'\{(\w+)\}',
                     lambda m: str(variables.get(m.group(1), m.group(0))), value)
        if new == value:
            break
        value = new
    return value


def condition_true(cond, variables):
    if not cond:
        return True

    class Names(dict):
        def __missing__(self, key):
            value = variables.get(key, False)
            # A variable may itself hold a condition expression.
            if isinstance(value, str) and re.search(r'\b(or|and|not|checkout_\w+)\b', value):
                return eval(value, {'__builtins__': {}}, self)
            return value
    return bool(eval(cond, {'__builtins__': {}}, Names()))


def populated(path, nested):
    """True if path has content of its own, not just nested dependencies."""
    return path.is_dir() and any(
        not any(n == c or c in n.parents for n in nested) for c in path.iterdir())


def collect(src, only):
    items = collect_one(src, src, only, {})
    scope, variables = load_deps(src / 'DEPS')
    for entry in scope.get('recursedeps', []):
        path = entry if isinstance(entry, str) else entry[0]
        nested = src / re.sub(r'^src/', '', path)
        if (nested / 'DEPS').is_file():
            # Values that the parent sets on the dependency take precedence.
            items += collect_one(src, nested, only, variables)
    return items


def collect_one(src, base, only, inherited):
    scope, variables = load_deps(base / 'DEPS')
    variables.update(inherited)
    relative = scope.get('use_relative_paths', False)
    if base != src and not relative:
        return []
    items = []
    all_paths = [base / n.split(':')[0] if base != src else
                 src / re.sub(r'^src/', '', n.split(':')[0]) for n in scope['deps']]
    for name, dep in scope['deps'].items():
        if isinstance(dep, str):
            dep = {'url': dep}
        if not condition_true(dep.get('condition'), variables):
            continue
        rel = name.split(':')[0]
        rel = ((base / rel).relative_to(src).as_posix() if base != src
               else re.sub(r'^src/', '', rel))
        if SKIP.search(rel) or (only and not re.search(only, rel)):
            continue
        dest = src / rel
        kind = dep.get('dep_type', 'git')
        if kind == 'git':
            url, _, rev = resolve(dep['url'], variables).rpartition('@')
            if not populated(dest, [p for p in all_paths if dest in p.parents]):
                items.append(('git', rel, dest, (url, rev)))
        elif kind == 'cipd':
            pkgs = [(resolve(p['package'], variables)
                     .replace('${{platform}}', 'windows-amd64')
                     .replace('${platform}', 'windows-amd64'),
                     resolve(p['version'], variables)) for p in dep['packages']]
            stamp = '\n'.join(f'{a} {b}' for a, b in pkgs)
            if not stamped(dest, 'cipd', stamp):
                items.append(('cipd', rel, dest, (pkgs, stamp)))
        elif kind == 'gcs':
            objs = [o for o in dep['objects']
                    if condition_true(o.get('condition'), variables)]
            stamp = '\n'.join(o['sha256sum'] for o in objs)
            if objs and not stamped(dest, 'gcs', stamp):
                items.append(('gcs', rel, dest, (dep['bucket'], objs, stamp)))
    return items


def stamp_file(dest, kind):
    return dest / f'.vela_{kind}_stamp'


def stamped(dest, kind, stamp):
    f = stamp_file(dest, kind)
    return f.exists() and f.read_text(encoding='utf-8') == stamp


def run(cmd, **kw):
    p = subprocess.run(cmd, capture_output=True, text=True, encoding='utf-8',
                       errors='replace', **kw)
    if p.returncode:
        raise RuntimeError(f'{cmd[:4]} -> {p.returncode}: {(p.stdout + p.stderr)[-600:]}')


def safe_members(root, names):
    root = root.resolve()
    for n in names:
        target = (root / n).resolve()
        if root != target and root not in target.parents:
            raise RuntimeError(f'archive entry escapes destination: {n}')


def fetch(item, cipd, cache):
    kind, rel, dest, spec = item
    dest.mkdir(parents=True, exist_ok=True)
    if kind == 'git':
        url, rev = spec
        git = ['git', '-c', 'core.autocrlf=false', '-c', 'core.longpaths=true', '-C', str(dest)]
        run(git + ['init', '-q'])
        run(git + ['fetch', '-q', '--depth=1', url, rev])
        run(git + ['checkout', '-q', '--force', 'FETCH_HEAD'])
    elif kind == 'cipd':
        pkgs, stamp = spec
        ensure = cache / ('ensure_' + re.sub(r'\W', '_', rel) + '.txt')
        ensure.write_text(''.join(f'{p} {v}\n' for p, v in pkgs), encoding='utf-8')
        run([str(cipd), 'ensure', '-root', str(dest), '-ensure-file', str(ensure),
             '-log-level', 'warning'])
        stamp_file(dest, kind).write_text(stamp, encoding='utf-8')
    else:
        bucket, objs, stamp = spec
        for o in objs:
            blob = cache / o['sha256sum']
            if not blob.exists():
                url = (f'https://storage.googleapis.com/{bucket}/'
                       + urllib.parse.quote(o['object_name']))
                part = blob.with_suffix('.part')
                # curl rather than urllib: Python fails to load some Windows
                # certificate stores. Certificates are still verified.
                run(['curl', '-fsSL', '--retry', '5', '--retry-all-errors',
                     '-o', str(part), url])
                with open(part, 'rb') as f:
                    digest = hashlib.file_digest(f, 'sha256')
                if digest.hexdigest() != o['sha256sum']:
                    part.unlink()
                    raise RuntimeError(f'sha256 mismatch: {url}')
                part.replace(blob)
            out = o.get('output_file')
            if out:
                shutil.copyfile(blob, dest / out)
            elif tarfile.is_tarfile(blob):
                with tarfile.open(blob) as t:
                    t.extractall(dest, filter='tar')  # rejects escaping paths
            elif zipfile.is_zipfile(blob):
                with zipfile.ZipFile(blob) as z:
                    safe_members(dest, z.namelist())
                    z.extractall(dest)
            else:
                shutil.copyfile(blob, dest / Path(o['object_name']).name)
            blob.unlink()  # disk space is tight
        stamp_file(dest, kind).write_text(stamp, encoding='utf-8')
    return rel


def main():
    ap = argparse.ArgumentParser(description=__doc__,
                                 formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--src', type=Path, required=True)
    ap.add_argument('--depot-tools', type=Path)
    ap.add_argument('--only', help='regex on the path inside src')
    ap.add_argument('--list', action='store_true')
    ap.add_argument('-j', type=int, default=6)
    args = ap.parse_args()
    items = collect(args.src, args.only)
    if args.list:
        for kind, rel, _, spec in items:
            extra = ''
            if kind == 'gcs':
                extra = f"{sum(o.get('size_bytes', 0) for o in spec[1]) / 1e6:.0f} MB"
            print(f'{kind:5} {rel} {extra}')
        print(f'{len(items)} missing')
        return 0
    depot = args.depot_tools or args.src.parent / 'depot_tools'
    cipd = depot / '.cipd_client.exe'
    if not cipd.exists() and any(i[0] == 'cipd' for i in items):
        subprocess.run(['cmd', '/c', str(depot / 'cipd.bat'), 'version'], check=True)
    cache = args.src.parent / 'dl' / 'deps'
    cache.mkdir(parents=True, exist_ok=True)
    os.environ['CIPD_CACHE_DIR'] = str(cache / 'cipd')
    failed = []
    with cf.ThreadPoolExecutor(args.j) as pool:
        jobs = {pool.submit(fetch, i, cipd, cache): i[1] for i in items}
        for n, job in enumerate(cf.as_completed(jobs), 1):
            try:
                print(f'[{n}/{len(jobs)}] {job.result()}', flush=True)
            except Exception as e:
                failed.append(jobs[job])
                print(f'[{n}/{len(jobs)}] FAILED {jobs[job]}: {e}', flush=True)
    print(f'failed: {failed}' if failed else 'all fetched')
    return 1 if failed else 0


if __name__ == '__main__':
    sys.exit(main())
