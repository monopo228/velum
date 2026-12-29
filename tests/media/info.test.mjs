import {test} from 'node:test';
import assert from 'node:assert/strict';
import {clock, digest, explain, parseClock, pick, size} from '../../modules/core/media/info.js';
import {fileName} from '../../modules/core/media/picture.js';

test('times', () => {
  assert.equal(clock(0), '0:00');
  assert.equal(clock(65.4), '1:05');
  assert.equal(clock(65.4, true), '1:05,4');
  assert.equal(clock(59.96, true), '1:00');
  assert.equal(clock(3725), '1:02:05');
  for (const [text, value] of [['1:05', 65], ['1:02:05,5', 3725.5], ['90', 90], ['2.5', 2.5], ['1 05', 65], ['', null], ['a', null], ['1:2:3:4', null], ['1:', null], ['-5', null]]) {
    assert.equal(parseClock(text), value, text);
  }
  for (const time of [0, 7.3, 61, 3600, 7325.9]) assert.equal(parseClock(clock(time, true)), time);
});

test('sizes', () => {
  assert.equal(size(0), '');
  assert.equal(size(1536), '2 КБ');
  assert.equal(size(5.25 * 1024 ** 2), '5,3 МБ');
});

const formats = [
  {format_id: 'sb', format_note: 'storyboard', vcodec: 'none', acodec: 'none', ext: 'mhtml'},
  {format_id: '140', vcodec: 'none', acodec: 'mp4a.40.2', abr: 128, filesize: 1000},
  {format_id: '251', vcodec: 'none', acodec: 'opus', abr: 160, filesize: 1500},
  {format_id: '137', vcodec: 'avc1.64', acodec: 'none', width: 1920, height: 800, format_note: '1080p', tbr: 100, filesize: 9000},
  {format_id: '248', vcodec: 'vp9', acodec: 'none', width: 1920, height: 800, format_note: '1080p', tbr: 200, filesize: 7000},
  {format_id: '18', vcodec: 'avc1.42', acodec: 'mp4a.40.2', width: 640, height: 266, format_note: '360p', tbr: 8},
  {format_id: 'v', vcodec: 'avc1.42', acodec: 'none', width: 720, height: 1280, tbr: 80},
];
test('qualities', () => {
  const info = digest(JSON.stringify({title: 'T', duration: 10, formats, webpage_url: 'https://a/b', extractor_key: 'Youtube'}));
  assert.deepEqual(info.qualities.map(q => [q.label, q.height, q.bytes]), [[1080, 800, 10000], [720, 720, 101000], [360, 266, 10000]]);
  assert.equal(info.site, 'Youtube');
  assert.equal(pick(info.qualities, 720).label, 720);
  assert.equal(pick(info.qualities, 4320).label, 1080);
  assert.equal(pick(info.qualities, 144).label, 360);
  assert.equal(pick([], 720), null);
});
test('sound only, live, protected', () => {
  assert.equal(digest({formats: formats.slice(1, 3)}).sound, true);
  assert.equal(digest({formats, is_live: true}).live, true);
  assert.equal(digest({formats: [{...formats[3], has_drm: true}]}).drm, true);
});
test('several on a page', () => {
  const page = digest({_type: 'playlist', entries: [{title: 'a', formats, duration: 5}, null, {title: 'b', url: 'https://x/y', duration: 7}]});
  assert.deepEqual(page.entries.map(each => [each.title, each.item, each.url]), [['a', 1, ''], ['b', undefined, 'https://x/y']]);
  assert.equal(digest({_type: 'playlist', entries: [{title: 'a', formats}]}).item, 1);
});
test('errors in plain words', () => {
  assert.match(explain('ERROR: [DRM] The requested site is known to use DRM protection').text, /DRM/);
  assert.equal(explain('ERROR: Unsupported URL: https://a').none, true);
  assert.match(explain('ERROR: [youtube] x: Sign in to confirm your age').text, /после входа/);
  assert.equal(explain('ERROR: [youtube] x: Unable to extract something').retry, true);
});
test('file names', () => {
  assert.equal(fileName('Эйфелева башня – Google Карты', 'image/jpeg'), 'Эйфелева башня – Google Карты.jpg');
  assert.equal(fileName('a/b:c*?"<>|\u202egnp', 'image/png'), 'a b c gnp.png');
  assert.equal(fileName('...', 'image/webp'), 'Картинка.webp');
  assert.equal(fileName('CON', 'image/gif'), 'Картинка.gif');
  assert.equal(fileName('x'.repeat(300), 'text/html'), `${'x'.repeat(100)}.jpg`);
});
