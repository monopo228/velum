// Service worker entry. Each feature registers its listeners synchronously in
// init(): MV3 drops events whose listeners are added after the first tick.
import * as paste from '../paste/background.js';
import * as ntp from '../ntp/background.js';
import * as quick from '../quick/background.js';
import * as speech from '../speech/background.js';
import * as translate from '../translate/background.js';
import * as qr from '../qr/background.js';
import * as viewer from '../viewer/background.js';
import * as media from '../media/background.js';
import * as sync from '../sync/background.js';
import * as glass from './glass.js';

for (const [name, module] of Object.entries({ntp, paste, quick, speech, translate, qr, viewer, media, sync, glass})) {
  try {
    module.init();
  } catch (error) {
    console.error(`[vela] ${name} failed to start`, error);
  }
}
