"""Copies bookmarks, history, icons, start page tiles and open tabs from Yandex Browser.

    py -3.14 -I tools/import_yandex.py --to E:/BrowserSSD/profiles/main [--from <User Data/Default>]

Yandex Browser files are only read (they are copied first, so it may be running).
The target must be a Vela profile that was started once and is closed now.
Passwords, cookies and payment data are never touched.
Tiles are written to <target>/yandex-tiles.json; the browser itself adds them
(tools/import_tiles.mjs), because they live in the storage of Vela Core.
"""
import argparse, json, os, shutil, sqlite3, struct, sys, time
from pathlib import Path

WORK = Path('E:/BrowserSSD/profiles/yandex-copy')


def varint(b, i):
    r = s = 0
    while True:
        r |= (b[i] & 127) << s
        i += 1
        if b[i - 1] < 128:
            return r, i
        s += 7


def fields(b):
    """Top-level protobuf fields as (number, value); raises on anything else."""
    i, out = 0, []
    while i < len(b):
        tag, i = varint(b, i)
        kind, number = tag & 7, tag >> 3
        if not number:
            raise ValueError
        if kind == 0:
            v, i = varint(b, i)
        elif kind == 1:
            v, i = b[i:i + 8], i + 8
        elif kind == 5:
            v, i = b[i:i + 4], i + 4
        elif kind == 2:
            n, i = varint(b, i)
            v, i = b[i:i + n], i + n
            if len(v) != n:
                raise ValueError
        else:
            raise ValueError
        out.append((number, v))
    return out


def text(b):
    try:
        return b.decode('utf8') if isinstance(b, bytes) else None
    except UnicodeDecodeError:
        return None


def copy_sources(src):
    WORK.mkdir(parents=True, exist_ok=True)
    for name in ('Bookmarks', 'History', 'History-journal', 'Favicons', 'Favicons-journal', 'Tablo'):
        (WORK / name).unlink(missing_ok=True)
        if (src / name).exists():
            shutil.copy2(src / name, WORK / name)
    sessions = sorted((src / 'Sessions').glob('Session_*'), key=lambda p: p.stat().st_mtime)
    shutil.rmtree(WORK / 'Sessions', ignore_errors=True)
    (WORK / 'Sessions').mkdir()
    for p in sessions:
        try:
            shutil.copy2(p, WORK / 'Sessions' / p.name)
        except OSError:
            print('  занят:', p.name)
    return [p.name for p in sessions]


def pickle_reader(b):
    """Chromium base::Pickle payload: 4-byte aligned values."""
    pos = 4
    def u32():
        nonlocal pos
        v = struct.unpack_from('<i', b, pos)[0]
        pos += 4
        return v
    def string(wide=False):
        nonlocal pos
        n = u32() * (2 if wide else 1)
        if n < 0 or pos + n > len(b):
            raise ValueError
        v = b[pos:pos + n].decode('utf-16-le' if wide else 'utf8', 'replace')
        pos += (n + 3) & ~3
        return v
    return u32, string


def open_tabs(path):
    """[(window, position, url, title)] of the tabs open when the file was last written."""
    b = path.read_bytes()
    if b[:4] != b'SNSS':
        return []
    i, nav, selected, window, order, closed, closed_w = 8, {}, {}, {}, {}, set(), set()
    while i + 2 < len(b):
        n = struct.unpack_from('<H', b, i)[0]
        if not n or i + 2 + n > len(b):
            break
        cmd, data = b[i + 2], b[i + 3:i + 2 + n]
        i += 2 + n
        try:
            if cmd == 0:                      # SetTabWindow
                w, t = struct.unpack_from('<ii', data); window[t] = w
            elif cmd == 2:                    # SetTabIndexInWindow
                t, k = struct.unpack_from('<ii', data); order[t] = k
            elif cmd == 6:                    # UpdateTabNavigation
                u32, string = pickle_reader(data)
                t, k = u32(), u32()
                nav.setdefault(t, {})[k] = (string(), string(True))
            elif cmd == 7:                    # SetSelectedNavigationIndex
                t, k = struct.unpack_from('<ii', data); selected[t] = k
            elif cmd == 16:                   # TabClosed
                closed.add(struct.unpack_from('<i', data)[0])
            elif cmd == 17:                   # WindowClosed
                closed_w.add(struct.unpack_from('<i', data)[0])
        except (ValueError, struct.error):
            continue
    tabs = []
    for t, pages in nav.items():
        if t in closed or window.get(t) in closed_w:
            continue
        url, title = pages.get(selected.get(t)) or pages[max(pages)]
        if url.startswith(('http://', 'https://')):
            tabs.append((window.get(t, 0), order.get(t, 0), url, title))
    return sorted(tabs)


def tiles():
    path = WORK / 'Tablo'
    return path.read_bytes() if path.exists() else b''


def tile_urls():
    urls = []
    for number, item in fields(tiles()):
        if number != 2:
            continue
        inner = dict(fields(dict(fields(item))[1]))
        url = text(inner.get(1))
        if url and url.startswith(('http://', 'https://')):
            urls.append(url)
    return urls


# ---------- bookmarks ----------

def import_bookmarks(profile, tabs):
    source = json.loads((WORK / 'Bookmarks').read_text('utf8'))['roots']
    path = profile / 'Bookmarks'
    if path.exists():
        shutil.copy2(path, profile / 'Bookmarks.before-import')
        target = json.loads(path.read_text('utf8'))
    else:
        target = {'version': 1, 'roots': {
            key: {'children': [], 'id': str(n), 'name': key, 'type': 'folder',
                  'date_added': '0', 'date_modified': '0', 'guid': guid}
            for n, (key, guid) in enumerate({
                'bookmark_bar': '0bc5d13f-2cba-5d74-951f-3f233fe6c908',
                'other': '82b081ec-3dd3-529c-8475-ab6c344590dd',
                'synced': '4cf2e351-0e85-532b-bb37-df045d8f8d0f'}.items(), 1)}}
    target.pop('checksum', None)  # Recomputed by the browser.
    roots, seen = target['roots'], set()
    last = 0

    def scan(node):
        nonlocal last
        last = max(last, int(node.get('id', 0)))
        if node.get('type') == 'url':
            seen.add(node['url'])
        for child in node.get('children', []):
            scan(child)
    for root in roots.values():
        if isinstance(root, dict):
            scan(root)
    count = 0

    def node(kind, name, **extra):
        nonlocal last
        last += 1
        import uuid
        now = str(int((time.time() + 11644473600) * 1e6))
        return {'type': kind, 'name': name, 'id': str(last), 'guid': str(uuid.uuid4()),
                'date_added': now, 'date_last_used': '0', **extra}

    def convert(item):
        nonlocal count
        if item['type'] == 'url':
            if item['url'] in seen:
                return None
            seen.add(item['url'])
            count += 1
            new = node('url', item['name'], url=item['url'])
        else:
            children = [c for c in map(convert, item.get('children', [])) if c]
            if not children:
                return None
            new = node('folder', item['name'], children=children, date_modified='0')
        new['date_added'] = item.get('date_added', new['date_added'])
        return new

    for key, root in source.items():
        if not isinstance(root, dict):
            continue
        items = [c for c in map(convert, root.get('children', [])) if c]
        if key in ('bookmark_bar', 'other', 'synced'):
            roots[key]['children'] += items
        elif items:
            title = 'Коллекции Яндекса' if key == 'collections' else root.get('name', key)
            roots['other']['children'].append(node('folder', title, children=items, date_modified='0'))
    if tabs:
        pages = [node('url', title or url, url=url) for _, _, url, title in tabs]
        roots['other']['children'].append(node('folder', time.strftime('Вкладки Яндекса %d.%m.%Y'),
                                               children=pages, date_modified='0'))
    path.write_text(json.dumps(target, ensure_ascii=False, indent=3), 'utf8')
    print(f'закладки: {count}, вкладки отдельной папкой: {len(tabs)}')


# ---------- databases ----------

def columns(db, schema, table):
    return [r[1] for r in db.execute(f'pragma {schema}.table_info({table})')]


def copy_table(db, table, where='', **override):
    """Copies the columns both versions have; `override` replaces values."""
    shared = [c for c in columns(db, 'main', table) if c in columns(db, 'src', table)]
    values = [override.get(c, f'"{c}"') for c in shared]
    names = ', '.join(f'"{c}"' for c in shared)
    db.execute(f'insert or ignore into main.{table} ({names}) '
               f'select {", ".join(values)} from src.{table} {where}')


def attach(profile, name):
    source = sqlite3.connect(WORK / name)  # Rolls back the copied journal.
    assert source.execute('pragma quick_check').fetchone() == ('ok',), name
    source.close()
    db = sqlite3.connect(profile / name)
    db.execute('attach ? as src', (str(WORK / name),))
    return db


def import_history(profile):
    db = attach(profile, 'History')
    if db.execute('select count(*) from main.visits').fetchone()[0] > 50:
        sys.exit('В профиле уже есть история: перенос рассчитан на новый профиль.')
    with db:
        db.execute('delete from main.visits')
        db.execute('delete from main.urls')
        copy_table(db, 'urls', "where url like 'http%'")
        copy_table(db, 'visits', 'where url in (select id from main.urls)',
                   segment_id='0', visited_link_id='0', is_known_to_sync='0',
                   originator_cache_guid="''", originator_visit_id='0',
                   originator_from_visit='0', originator_opener_visit='0')
    print('история: адресов', db.execute('select count(*) from main.urls').fetchone()[0],
          'посещений', db.execute('select count(*) from main.visits').fetchone()[0])
    db.close()


def import_icons(profile):
    db = attach(profile, 'Favicons')
    with db:
        for table in ('favicon_bitmaps', 'icon_mapping', 'favicons'):
            db.execute(f'delete from main.{table}')
            copy_table(db, table)
    print('значки сайтов:', db.execute('select count(*) from main.favicons').fetchone()[0])
    db.close()


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--to', required=True, type=Path)
    parser.add_argument('--from', dest='source', type=Path, default=Path(
        os.environ['LOCALAPPDATA']) / 'Yandex/YandexBrowser/User Data/Default')
    args = parser.parse_args()
    profile = args.to / 'Default'
    if 'yandex' in str(profile.resolve()).lower():
        sys.exit('Это профиль Яндекс.Браузера, писать в него нельзя.')
    if not (profile / 'History').exists():
        sys.exit('Сначала один раз запустите и закройте браузер с этим профилем.')
    names = copy_sources(args.source)
    tabs = []
    for name in reversed(names):  # The newest file may hold no tabs yet.
        path = WORK / 'Sessions' / name
        if path.exists() and (tabs := open_tabs(path)):
            break
    import_bookmarks(profile, tabs)
    import_history(profile)
    import_icons(profile)
    urls = tile_urls()
    (args.to / 'yandex-tiles.json').write_text(json.dumps(urls), 'utf8')
    print('плитки:', len(urls))
    shutil.rmtree(WORK)


if __name__ == '__main__':
    main()
