import { t, localeRevision } from '../../localization';
import { Container } from 'pixi.js';
import type { HudKit } from '../HudKit';
import { DoorSlot } from '../DoorSlot';
import { creamPlate, doorDock, doorDockCenter, doorSlotX } from '../hud/doorDockArt';
import { DockPopout } from '../DockPopout';
import { HudInput } from '../HudInput';
import { UpgradeHold } from '../UpgradeHold';
import { doorUpgrades, type DoorUpgrade } from '../UpgradeDock';
import { doorTitle, doorDescription, preview } from '../../game/UpgradeCatalog';
import { formatPrice } from '../../game-data/formatAmount';
import { doorCardFace } from '../DoorCardFace';
import type { EventEconomy } from '../../lte/economy/EventEconomy';
import type { HudEffects } from '../../vfx/HudEffects';

export class EventWheelDock {
  readonly root = new Container({ label: 'Event wheel upgrades', visible: false });
  private readonly plate = this.root.addChild(new Container());
  private readonly slots: DoorSlot[];
  private readonly input: HudInput;
  private readonly popout: DockPopout;
  private readonly abort = new AbortController();
  private readonly hold = new UpgradeHold(this.abort.signal);
  private selected?: DoorSlot;
  private revision = -1;
  private locale = -1;
  private detailKey = '';

  constructor(private readonly kit: HudKit, private readonly economy: EventEconomy, private readonly fx: HudEffects,
    private readonly baseRadius: number, private readonly earn: () => void, private readonly onOpen: () => void) {
    // Figma "HUD/Door dock": the same plate and slots as the campaign dock, centred on the root.
    creamPlate(kit, this.plate, doorDock.left, -doorDock.height / 2, doorDock.width, doorDock.height);
    this.slots = doorUpgrades.map((id, i) => {
      const slot = new DoorSlot(kit, id, doorSlotX(i));
      this.plate.addChild(slot.root);
      return slot;
    });
    this.input = new HudInput(this.plate);
    this.popout = new DockPopout(kit);
  }

  get panel() { return this.popout.panel; }
  get open() { return !!this.selected; }
  dismiss() {
    this.selected = undefined;
    this.hold.cancel();
    this.popout.hide();
    this.revision = -1;
    this.detailKey = '';
  }
  update(dt: number, height: number, scale: number, top: number, bottom: number, blocked: boolean) {
    this.root.visible = this.economy.wheelUpgradesUnlocked;
    if (blocked && this.open) this.dismiss();
    if (!this.root.visible) {
      if (this.open) this.dismiss();
      return;
    }
    this.plate.y = doorDockCenter(height, bottom);
    this.hold.update(dt);
    const revision = this.economy.model.revision;
    if (revision !== this.revision || this.locale !== localeRevision()) {
      this.locale = localeRevision();
      this.revision = revision;
      this.input.begin();
      for (const slot of this.slots) {
        const {price, affordable} = this.economy.wheelQuote(slot.id);
        slot.bind(price, affordable, slot === this.selected, 0);
        this.input.set('slot-' + slot.id, { x: slot.x - doorDock.pitch / 2, y: -doorDock.height / 2, width: doorDock.pitch, height: doorDock.height }, {
          label: doorTitle(slot.id) + ', ' + (price ? t('{amount} event rings', { amount: formatPrice(price) }) : t('maximum level')),
          activate: () => {
            if (slot === this.selected) { this.dismiss(); return; }
            this.onOpen();
            this.hold.cancel();
            this.selected = slot;
            this.revision = -1;
            this.detailKey = '';
            this.popout.open();
          }
        });
      }
      this.input.end();
      if (this.selected) this.detail(this.selected.id);
    }
    for (const slot of this.slots) slot.animate(dt);
    if (this.selected) {
      this.popout.layout(scale, top, this.plate.y - doorDock.height / 2 - 5);
      this.popout.animate(dt);
      this.popout.place(this.selected.x,0);
    }
  }
  private detail(id: DoorUpgrade) {
    const q = this.economy.wheelQuote(id), key = [localeRevision(),id,q.level,q.affordable].join('/');
    if (this.detailKey === key) return;
    this.detailKey = key;
    const p = this.popout, title = doorTitle(id);
    const rows = preview(id, this.economy.wheel, q.cap, this.baseRadius);
    // Figma "Door upgrade card · Event": the campaign door card without the level cap, with the part's description.
    const face = doorCardFace(this.kit, p, {
      title, part: id, description: doorDescription(id), rows: rows.length, marker: 'event:wheel:' + id, key: 'purchase',
      maxLabel: 'Max',
      buy: {
        hold: this.hold,
        earnRings: this.earn,
        purchase: (x, y) => {
          if (!this.economy.buyWheel(id)) return false;
          const next = this.economy.wheelQuote(id);
          if (this.selected) this.selected.pulse = 0;
          p.playUpgrade(this.fx, x, y, false, this.hold.repeatIndex);
          return next.affordable;
        },
      },
    });
    p.closeButton(t('Close wheel upgrade'), () => this.dismiss());
    const summary = face.refresh(q.level, rows, q.price, q.affordable);
    p.panel.accessibleHint = t('Level {level} of {cap}. {description}. {summary}.', { level: q.level, cap: q.cap, description: doorDescription(id), summary });
    p.input.end();
  }
  destroy() {
    this.abort.abort();
    this.input.destroy();
    this.popout.input.destroy();
    this.root.destroy({children:true});
  }
}
