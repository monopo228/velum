#!/usr/bin/env python3
"""Configure and build Vela.

  build.py gen dev|release        write args.gn and run gn
  build.py check dev              check the dependencies of //vela (after gen)
  build.py build dev|release [TARGET...]   (default target: chrome)
  build.py stage dev|release      only copy modules/core next to the binaries

dev:     many DLLs, no symbols: fast incremental links, for development.
release: official build with PGO and ThinLTO, for daily use and benchmarks.
"""
import argparse
import json
import os
import re
import shutil
import subprocess
import sys
import time
from pathlib import Path

WORK = Path(os.environ.get('VELA_WORK', 'E:/BrowserSSD'))
SRC = WORK / 'src'
REPO = Path(__file__).resolve().parent.parent
COMMON = {
    'target_cpu': '"x64"',
    'is_debug': 'false',
    'dcheck_always_on': 'false',
    'symbol_level': '0',
    'blink_symbol_level': '0',
    'v8_symbol_level': '0',
    'proprietary_codecs': 'true',       # H.264/AAC, needed by many sites
    'ffmpeg_branding': '"Chrome"',
    'disable_fieldtrial_testing_config': 'true',  # no upstream experiments
    'use_remoteexec': 'false',
    'treat_warnings_as_errors': 'false',
    'enable_update_notifications': 'true',  # the button "update" after vela/updates has installed one
}
FLAVORS = {
    'dev': {**COMMON, 'is_component_build': 'true', 'is_official_build': 'false'},
    'release': {**COMMON, 'is_component_build': 'false', 'is_official_build': 'true',
                'chrome_pgo_phase': '2',
                # Or every new version of Velum would compile everything again, for hours.
                'compute_build_timestamp': '"//vela/build_timestamp.py"'},
}


def environment():
    env = dict(os.environ)
    python = SRC / 'third_party/cpython3/host/bin'
    system = env['SYSTEMROOT']
    # A short fixed PATH: tools from the user's PATH must not leak in.
    env['PATH'] = os.pathsep.join(str(p) for p in (
        python, WORK / 'depot_tools', 'C:/Program Files/Git/cmd',
        f'{system}/System32', system, f'{system}/System32/WindowsPowerShell/v1.0'))
    env['DEPOT_TOOLS_WIN_TOOLCHAIN'] = '0'
    env['DEPOT_TOOLS_UPDATE'] = '0'
    env['PYTHONUTF8'] = '1'
    env['VSLANG'] = '1033'  # English output from Microsoft tools
    env['PYTHONDONTWRITEBYTECODE'] = '1'
    env.pop('PYTHONPATH', None)
    vs = Path(env['PROGRAMFILES(X86)']) / 'Microsoft Visual Studio/18/BuildTools'
    if vs.exists():
        env['GYP_MSVS_OVERRIDE_PATH'] = str(vs)
        env['GYP_MSVS_VERSION'] = '2026'
        env['vs2026_install'] = str(vs)
    tmp = WORK / 'tmp'
    tmp.mkdir(exist_ok=True)
    env['TEMP'] = env['TMP'] = str(tmp)
    return env


def text_key(text):
    """cyrb53, the same as in modules/core/shared/t.js."""
    units = text.encode('utf-16-le')
    a, b = 0xdeadbeef, 0x41c6ce57
    for i in range(0, len(units), 2):
        c = units[i] | units[i + 1] << 8
        a = (a ^ c) * 2654435761 & 0xffffffff
        b = (b ^ c) * 1597334677 & 0xffffffff
    a = (a ^ a >> 16) * 2246822507 & 0xffffffff ^ (b ^ b >> 13) * 3266489909 & 0xffffffff
    b = (b ^ b >> 16) * 2246822507 & 0xffffffff ^ (a ^ a >> 13) * 3266489909 & 0xffffffff
    n, digits = (b & 2097151) << 32 | a, ''
    while n:
        n, d = divmod(n, 36)
        digits = '0123456789abcdefghijklmnopqrstuvwxyz'[d] + digits
    return 't' + digits


def stage_texts(target, manifest):
    """Turns modules/core/i18n into _locales. Returns the manifest without Russian."""
    shutil.rmtree(target / 'i18n')
    russian = {}
    def names(value):
        if isinstance(value, dict):
            return {k: names(v) for k, v in value.items()}
        if isinstance(value, list):
            return [names(v) for v in value]
        if isinstance(value, str) and re.search('[А-Яа-яЁё]', value):
            russian[value] = value
            return f'__MSG_{text_key(value)}__'
        return value
    manifest = {'default_locale': 'en', **names(manifest)}
    languages = {f.stem: json.loads(f.read_text('utf-8')) for f in (REPO / 'modules/core/i18n').iterdir()}
    for language, words in {**languages, 'ru': russian}.items():
        messages = {text_key(k): {'message': v.replace('$', '$$')} for k, v in words.items()}
        assert len(messages) == len(words), 'two texts with one key'
        folder = target / '_locales' / language
        folder.mkdir(parents=True)
        (folder / 'messages.json').write_text(json.dumps(messages, ensure_ascii=False), 'utf-8')
    return manifest


def stage_core(out):
    """Put the built-in extension next to the binaries, replacing the old copy."""
    target = out / 'vela_core'
    if target.exists():
        shutil.rmtree(target)
    source = REPO / 'modules/core'
    shutil.copytree(source, target)
    # The terms and licences, opened from the settings. The mark tells the encoding.
    (target / 'legal').mkdir()
    for file in (REPO / 'legal').iterdir():
        (target / 'legal' / file.name).write_text(file.read_text('utf-8'), 'utf-8-sig')
    # The browser keeps the old service worker while the version is the same.
    newest = max(f.stat().st_mtime for f in source.rglob('*') if f.is_file())
    t = time.localtime(newest)
    manifest = json.loads((target / 'manifest.json').read_text('utf-8'))
    manifest['version'] = f'{t.tm_year}.{t.tm_mon * 100 + t.tm_mday}.{t.tm_hour * 100 + t.tm_min}.{t.tm_sec}'
    manifest = stage_texts(target, manifest)
    (target / 'manifest.json').write_text(json.dumps(manifest, ensure_ascii=False, indent=2), 'utf-8')
    # Ordinary extensions installed with the browser, see bundle_ublock.py.
    if (WORK / 'addons').exists():
        shutil.copytree(WORK / 'addons', out / 'extensions', dirs_exist_ok=True)
    # yt-dlp and ffmpeg, see bundle_media.py. Large, so only what changed.
    for file in (WORK / 'media_tools').rglob('*'):
        copy = out / 'media_tools' / file.relative_to(WORK / 'media_tools')
        if file.is_file() and not (copy.exists() and copy.stat().st_size == file.stat().st_size and copy.stat().st_mtime >= file.stat().st_mtime):
            copy.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(file, copy)


def main():
    ap = argparse.ArgumentParser(description=__doc__,
                                 formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('action', choices=['gen', 'check', 'build', 'stage'])
    ap.add_argument('flavor', choices=FLAVORS)
    ap.add_argument('targets', nargs='*', default=['chrome'])
    ap.add_argument('-j', type=int, help='parallel jobs')
    a = ap.parse_args()
    out = SRC / 'out' / a.flavor
    env = environment()
    if a.action == 'stage':
        stage_core(out)
        return 0
    if a.action == 'check':
        cmd = [str(SRC / 'buildtools/win/gn.exe'), 'check', str(out), '//vela/*']
    elif a.action == 'gen':
        out.mkdir(parents=True, exist_ok=True)
        text = ''.join(f'{k} = {v}\n' for k, v in FLAVORS[a.flavor].items())
        f = out / 'args.gn'
        if not f.exists() or f.read_text() != text:
            f.write_text(text)
        cmd = [str(SRC / 'buildtools/win/gn.exe'), 'gen', str(out),
               f'--script-executable={SRC / "third_party/cpython3/host/bin/python3.exe"}']
    else:
        cmd = [str(SRC / 'third_party/siso/cipd/siso.exe'), 'ninja', '-offline', '-k', '0', '-C', str(out)]
        if a.j:
            cmd += ['-local_jobs', str(a.j)]
        cmd += a.targets
        stage_core(out)
    # Below-normal priority keeps the computer usable during long builds.
    return subprocess.run(cmd, cwd=SRC, env=env,
                          creationflags=subprocess.BELOW_NORMAL_PRIORITY_CLASS).returncode


if __name__ == '__main__':
    sys.exit(main())
