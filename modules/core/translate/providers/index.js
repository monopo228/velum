import builtin from './builtin.js';
import deepl from './deepl.js';
import googleCloud from './google-cloud.js';
import googleFree from './google-free.js';
import libretranslate from './libretranslate.js';
import mymemory from './mymemory.js';
import yandexCloud from './yandex-cloud.js';
import yandexFree from './yandex-free.js';

export const PROVIDERS = [googleFree, yandexFree, mymemory, builtin, googleCloud, yandexCloud, deepl, libretranslate];
export const byId = id => PROVIDERS.find(provider => provider.id === id);
