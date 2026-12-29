import '../shared/frame.js';
import {load, save} from '../shared/settings.js';
import {LANGS} from './ocr.js';
import {FORMATS, mergeSettings} from './types.js';

const options = mergeSettings(await load('viewer', {}));
function list(id, names, isOn, change) {
  document.getElementById(id).append(...names.map(([key, name]) => {
    const label = document.createElement('label'), box = document.createElement('input');
    box.type = 'checkbox';
    box.checked = isOn(key);
    box.addEventListener('change', () => change(key, box.checked));
    label.append(box, name);
    return label;
  }));
}
list('types', Object.entries(FORMATS).map(([key, format]) => [key, format.label]), key => options.types[key], (key, on) => {
  options.types[key] = on;
  save('viewer', {types: options.types});
});
list('languages', Object.entries(LANGS), key => options.ocrLangs.includes(key), (key, on) => {
  options.ocrLangs = Object.keys(LANGS).filter(each => each === key ? on : options.ocrLangs.includes(each));
  save('viewer', {ocrLangs: options.ocrLangs});
});
