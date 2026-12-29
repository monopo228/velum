import '../shared/t.js';
import {LANGUAGES} from './languages.js';

// People mostly want the language of their browser.
const own = LANGUAGES[$t.language] ? $t.language : {sr: 'sr-Cyrl'}[$t.language] ?? $t.language.split('-')[0];
const target = own in LANGUAGES ? own : 'en';

export const DEFAULTS = {
  provider: 'google-free',
  fallback: '',        // Second provider; empty: text never goes anywhere else.
  target,
  secondary: target === 'en' ? 'es' : 'en',  // Used when the text is already in the target language.
  server: '',          // LibreTranslate address.
  always: [],          // Languages of pages that are translated by themselves.
  never: [],           // Hosts that are left alone by the automatic translation.
  hover: true,         // Hold Shift over a word to translate it.
  subtitles: false,    // Captions of videos in two languages.
};
// API keys are kept apart from the settings so that sync does not pick them up.
export const SECRETS = 'secrets.translate';
