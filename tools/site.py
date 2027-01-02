"""Makes the site https://monopo228.github.io/velum/ from the folder site.

    py -3.14 -I tools/site.py                  only the folder E:/BrowserSSD/public/site
    py -3.14 -I tools/site.py --commit "..."   and a commit in its branch gh-pages

The version, the size and the checksum are those of the newest folder in
E:/BrowserSSD/releases, so run it after a release. Nothing is sent anywhere:
look at the folder and run `git push origin gh-pages` there. The site loads
nothing from other sites and counts nobody.
"""
import argparse
import hashlib
import html
import json
import re
import shutil
import subprocess
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
from build import REPO, WORK
from version import constant

sys.path.insert(0, str(REPO / 'site'))
from content import PAGES, WAVES

ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
ap.add_argument('--commit', metavar='MESSAGE')
a = ap.parse_args()

owner, name = constant('kReleaseRepository').split('/')
REPOSITORY, SITE = f'https://github.com/{owner}/{name}', f'https://{owner.lower()}.github.io/{name}/'
releases = sorted((WORK / 'releases').glob('v*'), key=lambda each: [int(n) for n in each.name[1:].split('.')])
version = releases[-1].name[1:]
file = releases[-1] / f'Velum-{version}-Setup.exe'
values = dict(version=version, repo=REPOSITORY, sha=hashlib.file_digest(file.open('rb'), 'sha256').hexdigest(),
              size=round(file.stat().st_size / 1e6), setup=f'{REPOSITORY}/releases/download/v{version}/{file.name}')
esc = html.escape
STYLE = hashlib.sha256((REPO / 'site/style.css').read_bytes()).hexdigest()[:8]  # A changed style is not taken from the cache.


def fill(text):
    return re.sub(r'\{(\w+)\}', lambda m: str(values[m[1]]), text)


def size_of(image):
    """Width and height of a lossy WebP."""
    data = image.read_bytes()
    at = data.index(b'\x9d\x01\x2a') + 3
    return [int.from_bytes(data[at + i:at + i + 2], 'little') & 0x3fff for i in (0, 2)]


def picture(page, image, alt, more):
    width, height = size_of(REPO / 'site/img' / f'{image}.webp')
    return f'<img class="shot" src="{page["root"]}img/{image}.webp" width="{width}" height="{height}" alt="{esc(alt)}" {more}>'


def make(page):
    p, root, url = page, page['root'], SITE + page['path']
    plain = lambda text: re.sub('<[^>]+>', '', fill(text))
    data = [{'@context': 'https://schema.org', '@type': 'SoftwareApplication', 'name': 'Velum', 'applicationCategory': 'BrowserApplication',
             'operatingSystem': 'Windows 10, Windows 11', 'softwareVersion': version, 'url': url, 'downloadUrl': values['setup'], 'description': p['description'],
             'image': f'{SITE}img/og.png', 'publisher': {'@type': 'Organization', 'name': 'North Bačka Software', 'url': f'https://github.com/{owner}'}, 'license': f'{REPOSITORY}/blob/main/LICENSE', 'inLanguage': ['ru', 'en', 'de', 'es'],
             'offers': {'@type': 'Offer', 'price': '0', 'priceCurrency': 'USD'}},
            {'@context': 'https://schema.org', '@type': 'FAQPage', 'mainEntity': [
                {'@type': 'Question', 'name': q, 'acceptedAnswer': {'@type': 'Answer', 'text': plain(answer)}} for q, answer in p['faq']]}]
    rows = ''.join(f'<tr><th scope="row">{esc(row[0])}</th><td{"" if row[1] else " class=no"}>{esc(row[1] or row[2])}</td></tr>\n' for row in p['table'])
    features = ''.join(f'<article class="feature"><div><h3>{esc(title)}</h3><p>{esc(text)}</p></div>{picture(p, image, alt, "loading=lazy decoding=async")}</article>\n'
                       for image, title, text, alt in p['features'])
    items = lambda texts: ''.join(f'<li>{fill(each)}</li>\n' for each in texts)
    looks = ''.join(picture(p, image, alt, 'loading=lazy decoding=async') + '\n' for image, alt in p['looks'])
    faq = ''.join(f'<details><summary>{esc(q)}</summary><p>{fill(answer)}</p></details>\n' for q, answer in p['faq'])
    return f'''<!doctype html>
<html lang="{p['lang']}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{esc(p['title'])}</title>
<meta name="description" content="{esc(p['description'])}">
<link rel="canonical" href="{url}">
<link rel="alternate" hreflang="ru" href="{SITE}">
<link rel="alternate" hreflang="en" href="{SITE}en/">
<link rel="alternate" hreflang="x-default" href="{SITE}en/">
<link rel="icon" href="{root}img/velum.svg" type="image/svg+xml">
<link rel="stylesheet" href="{root}style.css?{STYLE}">
<meta name="color-scheme" content="light dark">
<meta name="theme-color" content="#eef4fb" media="(prefers-color-scheme: light)">
<meta name="theme-color" content="#121d33" media="(prefers-color-scheme: dark)">
<meta property="og:type" content="website">
<meta property="og:url" content="{url}">
<meta property="og:title" content="{esc(p['title'])}">
<meta property="og:description" content="{esc(p['description'])}">
<meta property="og:image" content="{SITE}img/og.png">
<meta name="twitter:card" content="summary_large_image">
<script type="application/ld+json">{json.dumps(data, ensure_ascii=False).replace('</', '<\\/')}</script>
</head>
<body>
<div class="hero">
{WAVES}
<header class="wrap top"><a class="brand" href="./"><img src="{root}img/velum.svg" width="34" height="34" alt="">Velum</a>
<nav>{''.join(f'<a href="{to}">{esc(text)}</a>' for to, text in p['nav'])}<a href="{REPOSITORY}">GitHub</a><a href="{p['other']}" hreflang="{p['other_lang']}" lang="{p['other_lang']}">{p['other_name']}</a></nav></header>
<div class="wrap">
<h1>{esc(p['h1'])}</h1>
<p class="lead">{esc(p['lead'])}</p>
<div class="get"><a class="button" href="{values['setup']}">{esc(p['download'])}</a><small>{esc(fill(p['facts']))}</small></div>
{picture(p, 'start', p['start_alt'], 'fetchpriority=high')}
</div>
</div>
<main>
<section id="{p['table_id']}"><div class="wrap"><h2>{esc(p['table_title'])}</h2><p>{esc(p['table_text'])}</p>
<div class="table"><table><thead><tr><th scope="col">{p['table_head'][0]}</th><th scope="col">{p['table_head'][1]}</th></tr></thead><tbody>
{rows}</tbody></table></div></div></section>
<section><div class="wrap"><h2>{esc(p['looks_title'])}</h2><p>{esc(p['looks_text'])}</p>
<div class="looks">
{looks}</div></div></section>
<section id="{p['features_id']}"><div class="wrap"><h2>{esc(p['features_title'])}</h2>
{features}</div></section>
<section><div class="wrap"><h2>{esc(p['more_title'])}</h2><ul class="more">
{items(p['more'])}</ul></div></section>
<section><div class="wrap"><h2>{esc(p['privacy_title'])}</h2><p>{fill(p['privacy'])}</p></div></section>
<section id="{p['install_id']}"><div class="wrap"><h2>{esc(p['install_title'])}</h2><ol class="steps">
{items(p['install'])}</ol></div></section>
<section id="{p['faq_id']}"><div class="wrap"><h2>{esc(p['faq_title'])}</h2><div class="faq">
{faq}</div></div></section>
</main>
<footer><div class="wrap"><p><a href="{REPOSITORY}">{esc(p['code'])}</a></p><p>{esc(p['legal'])}</p><p>{p['credit']}</p></div></footer>
</body>
</html>
'''


target = WORK / 'public/site'
git = lambda *args: subprocess.run(['git', '-C', str(target), *args], capture_output=True, check=True, encoding='utf-8').stdout
target.mkdir(parents=True, exist_ok=True)
if not (target / '.git').exists():
    git('init', '-q', '-b', 'gh-pages')
    git('remote', 'add', 'origin', f'{REPOSITORY}.git')
for old in target.iterdir():
    if old.name != '.git':
        shutil.rmtree(old) if old.is_dir() else old.unlink()
shutil.copytree(REPO / 'site/img', target / 'img')
shutil.copyfile(REPO / 'site/style.css', target / 'style.css')
for extra in (REPO / 'site/root').glob('*'):  # Files that search engines ask for.
    shutil.copyfile(extra, target / extra.name)
(target / '.nojekyll').touch()
for page in PAGES:
    (target / page['path']).mkdir(exist_ok=True)
    (target / page['path'] / 'index.html').write_text(make(page), 'utf-8', newline='\n')
today = time.strftime('%Y-%m-%d')
(target / 'sitemap.xml').write_text('<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
    + ''.join(f'<url><loc>{SITE}{page["path"]}</loc><lastmod>{today}</lastmod></url>\n' for page in PAGES) + '</urlset>\n', 'utf-8', newline='\n')
print(f'{target}: Velum {version}, {sum(f.stat().st_size for f in target.rglob("*") if f.is_file() and ".git" not in f.parts) / 1e6:.1f} MB')

if a.commit:
    if not git('config', '--default', '', 'user.email').strip().endswith('@users.noreply.github.com'):
        sys.exit(f'Set user.name and user.email of {target} to those of the GitHub account')
    git('add', '-A')
    if git('status', '--porcelain'):
        git('commit', '-q', '-m', a.commit)
    print(git('log', '-1', '--format=%h %an <%ae> %s'))
