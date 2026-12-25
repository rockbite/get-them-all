import assert from 'node:assert/strict';
import test from 'node:test';
import { fontStringFromTextStyle, TextStyle } from 'pixi.js';
import { availableLocales } from '../../src/localization';
import { canvasFont, fontFamilies, hudFontFamilies } from '../../src/localization/hudFonts';

test('Pixi quoting a style font list never reaches the shared HUD font stack', () => {
  for (const { id } of availableLocales) fontStringFromTextStyle(new TextStyle({ fontFamily: fontFamilies(id) }));
  fontStringFromTextStyle(new TextStyle({ fontFamily: hudFontFamilies() }));
  for (const { id } of availableLocales) {
    for (const name of fontFamilies(id)) assert.doesNotMatch(name, /["']/, id + ' font ' + name);
  }
});

test('canvas text gets a valid font shorthand in every language', () => {
  for (const { id } of availableLocales) {
    const font = canvasFont(id, 800, 42);
    // Latin locales start with the packaged Asap face; CJK locales with their own Gate face.
    assert.match(font, /^800 42px "(?:Asap|Gate [A-Z][a-z]+)", /, id);
    assert.doesNotMatch(font, /""|"sans-serif"/, id);
    assert.match(font, /, sans-serif$/, id);
  }
});
