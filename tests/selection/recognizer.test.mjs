// The recogniser of selected text against cases.json, which was written without looking at the code.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {existsSync, readFileSync} from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {REPO} from '../cdp.mjs';

const program = path.join(path.dirname(process.env.VELA_BROWSER ?? 'E:/BrowserSSD/src/out/dev/chrome.exe'), 'selection_test.exe');
const skip = !existsSync(program);
const LENGTH = {mm: .001, cm: .01, m: 1, km: 1000}, MASS = {g: 1, kg: 1000, t: 1e6}, VOLUME = {ml: .001, l: 1, m3: 1000}, AREA = {cm2: 1e-4, m2: 1, ha: 1e4, km2: 1e6};
const PRESSURE = {Pa: 1, kPa: 1e3, bar: 1e5, MPa: 1e6}, ENERGY = {J: 1, kJ: 1e3, MJ: 1e6}, FLOW = {'m3/h': 1, 'l/s': 3.6}, RATE = {'kB/s': 1e3, 'MB/s': 1e6, 'Mbit/s': 125e3, 'Gbit/s': 125e6};
const TIMES = Object.assign({}, LENGTH, MASS, VOLUME, AREA, PRESSURE, ENERGY, FLOW, RATE);
const amounts = text => {
  const [, numbers, unit] = text.replaceAll('²', '2').replaceAll('³', '3').match(/^(.*\d) ?(\D.*)$/) ?? [null, text, ''];
  const times = typeof TIMES[unit] === 'number' ? TIMES[unit] : 1;
  return {unit: !(unit in TIMES) && !['PS', 'hp'].includes(unit) ? unit : ['PS', 'hp'].includes(unit) ? 'hp' : '', numbers: (numbers.match(/^-?[\d.e+]+|(?<=[-x ])-?[\d.e+]+/g) ?? []).map(n => n * times)};
};
const near = (a, b, part) => a.length === b.length && a.every((n, i) => Math.abs(n - b[i]) <= Math.abs(b[i]) * part + 1e-9);

export function compare(want, got) {
  if (want.kind !== (got.kind ?? 'none')) return false;
  switch (want.kind) {
    case 'unit': {
      const a = amounts(got.plain), b = amounts(want.out);
      return a.unit === b.unit && near(a.numbers, b.numbers, want.out.includes(' x ') ? .004 : .0011);
    }
    case 'money': {
      const [a, one] = got.plain.split(' '), [b, two] = want.out.split(' ');
      return one === two && near(a.split(/(?<=\d)-/).map(Number), b.split(/(?<=\d)-/).map(Number), 1e-9);
    }
    case 'math': return near([+got.plain], [+want.out], 1e-9);
    case 'geo': return got.plain.split(',').every((n, i) => Math.abs(n - want.out.split(',')[i]) < 2e-4);
    case 'address': case 'none': return true;
    default: return got.plain === want.out;
  }
}
export function run(cases, language = 'ru') {
  const {stdout, status, stderr} = spawnSync(program, [cases, language], {encoding: 'utf8', maxBuffer: 1e8});
  assert.equal(status, 0, stderr);
  return stdout.trim().split(/\r?\n/).map(line => JSON.parse(line));
}

test('what people select is recognised, and nothing else is', {skip}, () => {
  const file = `${REPO}/tests/selection/cases.json`, cases = JSON.parse(readFileSync(file, 'utf8')), results = run(file);
  assert.equal(results.length, cases.length);
  const wrong = cases.flatMap((want, i) => compare(want, results[i]) ? [] :
    [`${want.kind.padEnd(8)} ${JSON.stringify(want.text)} [${want.page ?? ''} ${want.host ?? ''}] want ${want.out ?? ''} got ${results[i].kind ?? 'none'} ${results[i].plain ?? ''}`]);
  const times = results.map(({us}) => us).sort((a, b) => a - b);
  console.log(`${cases.length - wrong.length} of ${cases.length}; microseconds: median ${times[times.length >> 1]}, 99 % ${times[Math.floor(times.length * .99)]}, longest ${times.at(-1)}`);
  assert.deepEqual(wrong, []);
});
