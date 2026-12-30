import test from 'node:test';
import assert from 'node:assert/strict';
import {isGuess, languageInText, languageName} from '../../modules/core/translate/languages.js';

test('a language is shown by its name, not by its code', () => {
  assert.equal(languageInText('en'), 'английский');
  assert.equal(languageInText('kk'), 'казахский');
  assert.equal(languageName('sr-Latn'), 'Сербский (латиница)');
  assert.equal(languageName(undefined), '');
  assert.equal(languageName('not a code'), 'not a code');
});
test('an address taken for a rare language is not called by it', () => {
  assert.equal(isGuess('mg', '350 5th Ave, New York, NY 10118'), true);
  assert.equal(isGuess('en', '350 5th Ave, New York, NY 10118'), false);
  assert.equal(isGuess('kk', 'Сәлем, қалайсың?'), false);
});
