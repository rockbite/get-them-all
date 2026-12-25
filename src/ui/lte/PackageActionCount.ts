import { Container } from 'pixi.js';
import { rightToLeft } from '../../localization/direction';
import { packagePluralParts } from '../../lte/content/skinText';
import type { SkinDoc } from '../../lte/content/types';
import type { PackageAction } from '../../lte/eventClass/PackageGameplay';
import type { GameLabel } from '../GameLabel';
import { type HudKit, ink } from '../HudKit';

export class PackageActionCount {
  private readonly line: Container;
  private readonly runs: GameLabel[];
  private displayed?: number;

  constructor(kit: HudKit, parent: Container, private readonly skin: SkinDoc,
    private readonly count: NonNullable<PackageAction['count']>, y: number) {
    const rtl = rightToLeft();
    this.line = parent.addChild(new Container({ label: 'Package action count' }));
    this.line.position.set(rtl ? 322 : 20, y);
    const anchor = rtl ? 1 : 0;
    this.runs = [
      kit.label(this.line, '', 0, 0, 16, ink, false, anchor),
      kit.label(this.line, '', 0, 0, 16, count.color ?? ink, count.bold ?? false, anchor),
      kit.label(this.line, '', 0, 0, 16, ink, false, anchor),
    ];
  }

  update() {
    const value = this.count.value();
    if (value === this.displayed) return;
    this.displayed = value;
    const { before, number, after } = packagePluralParts(this.skin, this.count.singular, this.count.other, value);
    const [prefix, digits, suffix] = this.runs;
    prefix.text = before.trimEnd();
    digits.text = number;
    suffix.text = after.trimStart();

    // Bitmap bounds trim word spaces. Include only the gaps present in the translation.
    const space = digits.measureWidth('0 0') - digits.measureWidth('00');
    const direction = rightToLeft() ? -1 : 1;
    let width = (prefix.text ? prefix.width : 0) + (/\s$/u.test(before) ? space : 0);
    digits.x = direction * width;
    width += (digits.text ? digits.width : 0) + (/^\s/u.test(after) ? space : 0);
    suffix.x = direction * width;
    width += suffix.text ? suffix.width : 0;
    this.line.scale.set(Math.min(1, 302 / Math.max(1, width)));
  }
}
