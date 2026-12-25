import { currentLocale, t } from '../../localization';
import { rightToLeft, inlineX } from '../../localization/direction';
import { countries, worldFlags } from '../../shared/countries';
import { Graphics } from 'pixi.js';
import { ink } from '../HudKit';
import type { PlayerPanel } from './PlayerPanel';

const perPage = 16;
export class CountryPicker {
  private page = 0;
  private locale = '';
  private choices: { code: string; name: string }[] = [];

  private refresh() {
    const locale = currentLocale();
    if (locale === this.locale) return;
    const names = new Intl.DisplayNames(locale, { type: 'region' });
    const order = new Intl.Collator(locale);
    const countryChoices = countries.map(code => ({ code, name: names.of(code) ?? code }))
      .sort((a, b) => order.compare(a.name, b.name));
    this.choices = [
      ...Object.entries(worldFlags).map(([code, message]) => ({ code, name: t(message) })),
      ...countryChoices,
    ];
    this.locale = locale;
  }

  firstPage() {
    this.page = 0;
  }

  draw(p: PlayerPanel, selected: string | undefined, select: (code: string) => void, redraw: () => void) {
    this.refresh();
    p.frame(368, 492, t('Choose flag'), 37);
    const rtl = rightToLeft();
    this.choices.slice(this.page * perPage, (this.page + 1) * perPage).forEach(({ code, name }, i) => {
      const x = inlineX(368, 16 + i % 2 * 170, 165), y = 69 + Math.floor(i / 2) * 45;
      p.face.addChild(new Graphics().roundRect(x, y, 165, 42, 9).fill(code === selected ? 0xbfdef5 : 0xede0d3));
      p.kit.icon(p.face, 'flag-' + code.toLowerCase(), x + (rtl ? 143 : 22), y + 20, 30, 0xffffff);
      const label = p.kit.label(p.face, name, x + (rtl ? 122 : 43), y + 20, 14, ink, true, rtl ? 1 : 0);
      if (label.width > 115) { label.style.wordWrap = true; label.style.wordWrapWidth = 115; }
      label.scale.set(Math.min(1, 115 / Math.max(1, label.width), 34 / Math.max(1, label.height)));
      p.control('flag-' + code, name, x, y, 165, 42, () => select(code));
    });
    const last = Math.ceil(this.choices.length / perPage) - 1;
    const move = (step: number) => { this.page += step; redraw(); };
    p.tile('previous', t('Previous'), inlineX(368, 18, 100), 435, 100, 38, () => move(-1), { disabled: !this.page, clay: 'peach' });
    p.text((this.page + 1) + ' / ' + (last + 1), 184, 455, 15, 70, true);
    p.tile('next', t('Next'), inlineX(368, 250, 100), 435, 100, 38, () => move(1), { disabled: this.page === last, clay: 'peach' });
  }
}
