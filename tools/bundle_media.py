"""Collects the programs the browser uses to download video and audio.

    py -3.14 -I tools/bundle_media.py

yt-dlp (Unlicense, bundled parts have their own licences) finds the media,
ffmpeg (GPL-3.0, a separate program) joins picture and sound, Deno (MIT) runs
the scripts of YouTube in its sandbox. All come from the official releases and
are checked by hash. Then run `build.py stage`.

Only yt-dlp goes out of date quickly: the browser updates its own copy in the
user's profile (overlay/vela/media/media_tool_updater.cc) and falls back to
this one. The rest is updated here: put the new version and hash, run again.
"""
import hashlib
import shutil
import sys
import urllib.request
import zipfile
from pathlib import Path

WORK = Path('E:/BrowserSSD')
TARGET = WORK / 'media_tools'
GITHUB = 'https://github.com'
YTDLP, FFMPEG, FFMPEG_NAME, DENO = '2026.12.12', 'autobuild-2026-12-27-19-04', 'ffmpeg-N-130994-gbce9601cf5-win64-gpl-shared', 'v2.9.10'
FILES = {
    'yt-dlp.exe': (f'{GITHUB}/yt-dlp/yt-dlp/releases/download/{YTDLP}/yt-dlp.exe',
                   '4ecf269cf8d492df9a1e5c8b52658a2b531bb18cb7739045229707fa3d8c76b6'),
    'ffmpeg.zip': (f'{GITHUB}/yt-dlp/FFmpeg-Builds/releases/download/{FFMPEG}/{FFMPEG_NAME}.zip', None),
    'deno.zip': (f'{GITHUB}/denoland/deno/releases/download/{DENO}/deno-x86_64-pc-windows-msvc.zip',
                 'a450f28de01bcad49005eb4a1963883e871c19a0a1f642292882e5d079f3482d'),
    'yt-dlp-LICENSE': (f'https://raw.githubusercontent.com/yt-dlp/yt-dlp/{YTDLP}/LICENSE', None),
    'yt-dlp-THIRD_PARTY_LICENSES.txt': (f'https://raw.githubusercontent.com/yt-dlp/yt-dlp/{YTDLP}/THIRD_PARTY_LICENSES.txt', None),
    'deno-LICENSE.md': (f'https://raw.githubusercontent.com/denoland/deno/{DENO}/LICENSE.md', None),
}
# The one of ffmpeg.zip is from checksums.sha256 of its release.
PINNED = {
    'ffmpeg.zip': '6ff2448b7a4b3612cce567f63214897251f933766757de4f021fed2db4a14797',
    'yt-dlp-LICENSE': '7e12e5df4bae12cb21581ba157ced20e1986a0508dd10d0e8a4ab9a4cf94e85c',
    'yt-dlp-THIRD_PARTY_LICENSES.txt': '510233b06ab5222b087d3384ac82ee3f369fde9991fb71e08175d88b72383584',
    'deno-LICENSE.md': 'f62497fffecc0852960c8d3e6934b9db86d16396e9b604072e923892cae3a588',
}

cache = WORK / 'dl/media' / f'{YTDLP}-{FFMPEG}-{DENO}'
cache.mkdir(parents=True, exist_ok=True)
for name, (url, expected) in FILES.items():
    file = cache / name
    if not file.exists():
        part = file.with_suffix('.part')
        urllib.request.urlretrieve(url, part)
        part.rename(file)
    actual = hashlib.sha256(file.read_bytes()).hexdigest()
    expected = expected or PINNED[name]
    if actual != expected:
        sys.exit(f'wrong hash: {file}')

if TARGET.exists():
    shutil.rmtree(TARGET)
(TARGET / 'licenses').mkdir(parents=True)
shutil.copy(cache / 'yt-dlp.exe', TARGET)
(TARGET / 'yt-dlp.version').write_text(YTDLP)
for name in FILES:
    if 'LICENSE' in name:
        shutil.copy(cache / name, TARGET / 'licenses')
with zipfile.ZipFile(cache / 'deno.zip') as z:
    (TARGET / 'deno.exe').write_bytes(z.read('deno.exe'))
with zipfile.ZipFile(cache / 'ffmpeg.zip') as z:
    for entry in z.namelist():
        name = entry.rsplit('/', 1)[-1]
        if '/bin/' in entry and name and not name.startswith('ffplay'):
            (TARGET / name).write_bytes(z.read(entry))
        elif name.startswith('LICENSE'):
            (TARGET / 'licenses/ffmpeg-LICENSE.txt').write_bytes(z.read(entry))
(TARGET / 'licenses/README.txt').write_text(
    f'yt-dlp {YTDLP}: {GITHUB}/yt-dlp/yt-dlp\n'
    f'ffmpeg {FFMPEG_NAME} (GPL-3.0): the source and the build scripts are at\n'
    f'  {GITHUB}/FFmpeg/FFmpeg (commit {FFMPEG_NAME.split("-g")[1].split("-")[0]}) and\n'
    f'  {GITHUB}/yt-dlp/FFmpeg-Builds (tag {FFMPEG})\n'
    f'Deno {DENO}: {GITHUB}/denoland/deno\n', 'utf-8')
print(sum(f.stat().st_size for f in TARGET.rglob('*') if f.is_file()) // 2**20, 'MB in', TARGET)
