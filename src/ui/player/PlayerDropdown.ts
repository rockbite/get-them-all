import { unreadBadge } from './unreadBadge';
import type { GameMarkerManager } from '../../game-markers/GameMarkerManager';
import { inlineX, rightToLeft } from '../../localization/direction';
import { onLocaleChange, t } from '../../localization';
import { Container, Rectangle } from 'pixi.js';
import { HudModal } from '../HudModal';
import { HudInput } from '../HudInput';
import { HudKit, ink } from '../HudKit';

export class PlayerDropdown {
  readonly root = new Container();
  private readonly face = new Container({ eventMode: 'static', hitArea: new Rectangle(0, 0, 161, 151) });
  private readonly input: HudInput;
  private readonly modal: HudModal;
  private stopLocale: () => void;
  private top = 0;
  private elapsed = 0;
  private closing = false;
  private readonly reduce = window.matchMedia('(prefers-reduced-motion: reduce)');
  constructor(kit: HudKit, select: (page: 'profile' | 'settings') => void, markers?: GameMarkerManager) {
    this.root.visible = false;
    this.modal = new HudModal(this.root, () => this.close());
    this.root.addChild(this.face);
    this.input = new HudInput(this.face);
    this.input.bindBackdrop(this.modal.shield, 'Close');
    kit.panel(this.face, 'panel', 0, 0, 161, 151);
    const rows = [
      ['Profile', 'people'],
      ['Settings', 'gear'],
      ['Close', 'close'],
    ] as const;
    const labels = rows.map(([label, icon], i) => {
      const y = 8 + i * 45,
        row = this.face.addChild(new Container());
      const glyph = kit.icon(row, icon, 28, y + 19, 18);
      const caption = kit.label(row, t(label), 50, y + 20, 16, ink, true);
      if (i < 2) kit.rule(this.face, 15, y + 41, 130, 1, 0xdbcbbd);
      this.input.set(
        label,
        { x: 6, y: y - 2, width: 149, height: 44 },
        {
          label: t(label),
          press: (down) => (row.alpha = down ? 0.6 : 1),
          activate: () => {
            this.close();
            if (i < 2) select(i === 0 ? 'profile' : 'settings');
          },
        },
      );
      const alert = markers && label === 'Settings'
        ? unreadBadge(markers, 'settings', row, 0, y + 9) : undefined;
      return { key: label, glyph, caption, alert };
    });
    const refresh = () => {
      for (const { key, glyph, caption, alert } of labels) {
        if (alert) alert.x = inlineX(161, 38);
        glyph.x = inlineX(161, 28);
        caption.x = inlineX(161, 50);
        caption.anchor.x = rightToLeft() ? 1 : 0;
        caption.text = t(key);
        caption.scale.set(Math.min(1, 102 / Math.max(1, caption.getLocalBounds().width)));
        this.input.describe(key, t(key));
      }
    };
    refresh();
    this.stopLocale = onLocaleChange(refresh);
    this.face.addChild(this.input.root);
  }
  open(top: number) {
    this.closing = false;
    this.input.root.eventMode = 'passive';
    this.elapsed = 0;
    this.top = top;
    this.root.visible = true;
    this.update(0, top);
    this.modal.showModal();
  }
  update(dt: number, top = this.top) {
    if (!this.root.visible) return;
    this.top = top;
    const target = this.closing ? 0 : 1;
    this.elapsed = this.reduce.matches
      ? target
      : Math.min(1, Math.max(0, this.elapsed + dt * (this.closing ? -9 : 7)));
    if (this.closing && this.elapsed === 0) {
      this.modal.close();
      this.root.visible = false;
      return;
    }
    const remaining = (1 - this.elapsed) ** 2;
    this.face.position.set(224, top + 53 - 8 * remaining);
    this.face.alpha = 1 - remaining;
  }
  close() {
    this.closing = true;
    this.input.root.eventMode = 'none';
  }
  destroy() {
    this.stopLocale();
    this.modal.destroy();
    this.input.destroy();
    this.root.destroy({ children: true });
  }
}
