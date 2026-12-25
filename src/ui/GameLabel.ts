import { BitmapFontManager, BitmapText, CanvasTextMetrics, Container, Text, type DestroyOptions, type TextStyleOptions } from 'pixi.js';
import { currentLocale } from '../localization';
import { fontFamilies, hudFontWeight, isCjkLocale } from '../localization/hudFonts';

const arabic = /(?=\p{Letter})\p{Script=Arabic}/u;
const eastAsian = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;
const installed = new Set<string>();

function bitmapFamily(base: string, text: string) {
  const id = currentLocale();
  if (!isCjkLocale(id) || !eastAsian.test(text)) return base;
  const family = base + ' ' + id;
  if (!installed.has(family)) {
    BitmapFontManager.install({
      name: family, style: { fontFamily: fontFamilies(id), fontSize: 32, fill: 'white',
        fontWeight: hudFontWeight(base) },
      chars: '', resolution: 2, padding: 3, skipKerning: true,
    });
    installed.add(family);
  }
  return family;
}

/** A retained HUD label. Arabic needs the browser's whole-run shaping and bidi layout;
 * all other scripts and numerical counters use the game's batched Pixi bitmap fonts. */
export class GameLabel extends Container {
  private face: BitmapText | Text;
  private source = '';
  private language?: string;
  private readonly base: string;
  private shaped = false;

  constructor(options: { text?: string; style: TextStyleOptions & {fontFamily: string} }) {
    super({ eventMode: 'none' });
    this.base = options.style.fontFamily;
    this.face = this.addChild(new BitmapText({style: options.style}));
    this.text = options.text ?? '';
  }

  get style() { return this.face.style; }
  get anchor() { return this.face.anchor; }
  get text() { return this.source; }
  set text(value: string) {
    const language = currentLocale();
    if (value === this.source && this.language === language) return;
    this.language = language;
    const shaped = arabic.test(value);
    if (shaped !== this.shaped) {
      const old = this.face;
      const style = old.style.clone();
      style.fontFamily = shaped ? fontFamilies('ar') : this.base;
      style.fontWeight = hudFontWeight(this.base);
      if (style.align !== 'center') style.align = shaped ? 'right' : 'left';
      this.face = this.addChild(shaped ? new Text({ style, resolution: 2 }) : new BitmapText({ style }));
      this.face.anchor.copyFrom(old.anchor);
      old.destroy({style: true});
      this.shaped = shaped;
    }
    if (!shaped && String(this.face.style.fontFamily).startsWith(this.base)) {
      this.face.style.fontFamily = bitmapFamily(this.base, value);
      this.face.style.breakWords = eastAsian.test(value);
    }
    this.source = value;
    // Offscreen glyph canvases can inherit LTR even under an RTL document. Isolate
    // each shaped paragraph so a trailing player name or store price stays in place.
    this.face.text = shaped ? value.split('\n').map(line => '\u2067' + line + '\u2069').join('\n') : value;
  }

  measureWidth(value: string) {
    if (this.shaped) return CanvasTextMetrics.measureText(value, this.style).width;
    const metrics = BitmapFontManager.measureText(value, this.style, false);
    return metrics.width * metrics.scale;
  }

  override destroy(options?: DestroyOptions) {
    if (this.destroyed) return;
    this.face.destroy({ style: true });
    super.destroy(options);
  }
}
