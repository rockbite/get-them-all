import { Container, Graphics } from 'pixi.js';
import { BigNumber } from '../game-data/BigNumber';
import { formatRings } from '../game-data/formatAmount';
import type { GameSession } from '../game/GameSession';
import { atTimerLimit, consumables, remainingSeconds, type ConsumableStock } from '../game/rewards/Consumables';
import { consumableIds, type ConsumableId } from '../game/rewards/RewardItem';
import { rewardPayload } from '../game/rewards/RewardPayload';
import { localeRevision, t } from '../localization';
import { inlineX, rightToLeft } from '../localization/direction';
import { HudDialog } from './HudDialog';
import { HudInput } from './HudInput';
import { HudKit, ink, muted } from './HudKit';
import { outingDuration } from './StationUpgradeCard';
import { wrapToFit } from './twoLines';
import { HudTile, tileSize } from './hud/HudTile';

const width = 336, rowHeight = 78, rowStep = 82;
const rowStart = 56;

function stockBadge(kit: HudKit, parent: Container, x: number, y: number) {
  const plate = parent.addChild(new Graphics());
  const count = kit.label(parent, '', x, y - 8, 13, 0xffffff, true, 1);
  return (value: string) => {
    count.text = value;
    count.scale.set(Math.min(1, 36 / Math.max(1, count.getLocalBounds().width)));
    plate.clear().roundRect(x - count.width - 4, y - 18, count.width + 8, 18, 6).fill(ink);
  };
}

/** Campaign inventory entry. A grant changes the stock reference in one saved transaction. */
export class StoredBoostHud {
  readonly entry = new Container({ label: 'Stored boosts entry' });
  readonly dialog: HudDialog;
  private readonly entryInput = new HudInput(this.entry);
  private readonly stockTotal: (value: string) => void;
  readonly entryHeight = tileSize;
  private stock?: ConsumableStock;
  private language = -1;
  private second = -1;
  private error?: ConsumableId;
  private height = 0;
  private refreshTimers: ((now: number) => void)[] = [];

  constructor(private readonly game: GameSession, private readonly kit: HudKit) {
    this.entry.visible = false;
    // HUD tile "Stored boosts": a plain tile, the flask 34 at (9, 6) and the stock in a Count inner pill.
    const tile = new HudTile(kit, 'plain', { alias: 'boost-flask', extent: 34, x: 26, y: 23 });
    this.entry.addChildAt(tile.root, 0);
    this.stockTotal = (value: string) => tile.setInner({ kind: 'count', text: value });
    this.entryInput.set('stored-boosts', { x: 0, y: 0, width: tileSize, height: tileSize }, {
      label: t('Boosts'), press: down => { tile.root.y = down ? 2 : 0; }, activate: source => this.open(source),
    });
    this.dialog = new HudDialog(kit, 'Stored boosts', .52, () => this.dialog.close());
  }

  private open(source: Container) {
    if (this.dialog.modal.open || !this.entry.visible) return;
    this.error = undefined;
    this.draw();
    this.dialog.open(source);
    this.dialog.input.focus('close');
  }

  private use(id: ConsumableId) {
    if (this.dialog.closing) return;
    try {
      if (this.game.inventory.useConsumable(id)) this.error = undefined;
    } catch (error) {
      console.error('Stored boost activation could not be saved', error);
      this.error = id;
    }
    this.refreshStock();
  }

  private refreshStock() {
    this.stock = this.game.data.consumableStock;
    this.language = localeRevision();
    const total = BigNumber.pool();
    for (const id of consumableIds) total.add(this.stock[id] ?? BigNumber.ZERO);
    this.entry.visible = total.compareTo(BigNumber.ZERO) > 0;
    this.stockTotal(formatRings(total));
    total.free();
    this.entryInput.describe('stored-boosts', t('Boosts'));
    if (this.dialog.modal.open && !this.dialog.closing) {
      if (this.entry.visible) this.draw();
      else this.dialog.close();
    }
  }

  private draw() {
    const { kit, dialog, game } = this;
    const ids = consumableIds.filter(id => (game.data.consumableStock[id]?.compareTo(BigNumber.ZERO) ?? 0) > 0);
    this.height = rowStart + rowStep * ids.length + 9;
    for (const item of dialog.face.removeChildren()) item.destroy({ children: true });
    dialog.input.begin();
    kit.dialogPanel(dialog.face, 0, width, this.height, t('Boosts'));
    dialog.closeButton(inlineX(width, width - 33), 30, t('Close'), () => dialog.close());
    this.refreshTimers = ids.map((id, index) => this.row(id, rowStart + index * rowStep));
    this.second = -1;
    this.tickTimers(Date.now());
    dialog.input.end();
  }

  private row(id: ConsumableId, y: number) {
    const { game, kit, dialog } = this;
    const reward = rewardPayload({ kind: 'consumable', id, count: 1, delivery: 'store' });
    const row = dialog.face.addChild(new Container());
    row.y = y;
    kit.panel(row, 'panel', 6, 0, width - 12, rowHeight);
    const iconX = inlineX(width, 16, 54);
    kit.panel(row, 'panel', iconX, 11, 54, 54);
    kit.icon(row, reward.icon, iconX + 27, 36, 45, 0xffffff);
    stockBadge(kit, row, iconX + 50, 62)('×' + formatRings(game.data.consumableStock[id]!));
    const anchor = rightToLeft() ? 1 : 0, copyX = inlineX(width, 80);
    const name = kit.label(row, reward.name, copyX, 24, 17, ink, true, anchor);
    name.scale.set(Math.min(1, 155 / Math.max(1, name.getLocalBounds().width)));
    const description = kit.label(row, '', copyX, 48, 13, muted, true, anchor);
    const minutes = consumables[id].seconds / 60;
    const detail = id === 'superDoor' ? t('Spin faster and vacuum the crowd into your door for {minutes} min.', { minutes }) : t('{minutes} min', { minutes });
    const buttonX = inlineX(width, width - 86, 68);
    const action = kit.dialogButton(row, 'buy', buttonX, 18, 68, 41, false);
    const caption = kit.label(action.face, '', buttonX + 34, 37, 17, ink, true, .5);
    return (now: number) => {
      const capped = atTimerLimit(game.data.consumableUntil, id, now);
      const seconds = remainingSeconds(game.data.consumableUntil, id, now);
      const active = seconds > 0 ? t('{action}: {title}', { action: t('Active'), title: outingDuration(Math.ceil(seconds)) }) : detail;
      wrapToFit(description, this.error === id ? t('Could not save. Tap to retry.') : active, 155);
      const title = t(capped ? 'Max' : 'Use');
      caption.text = title;
      caption.scale.set(Math.min(1, 57 / Math.max(1, caption.getLocalBounds().width)));
      action.face.alpha = capped ? .55 : 1;
      dialog.input.set('use-' + id, { x: buttonX - 1, y: y + 14, width: 70, height: 49 }, {
        label: t('{action}: {title}', { action: title, title: reward.name }),
        disabled: capped, press: action.press, activate: () => this.use(id),
      });
    };
  }

  private tickTimers(now: number) {
    const second = Math.floor(now / 1000);
    if (second === this.second) return;
    this.second = second;
    for (const refresh of this.refreshTimers) refresh(now);
  }

  update(dt: number, viewHeight: number, top: number, bottom: number) {
    if (this.stock !== this.game.data.consumableStock || this.language !== localeRevision()) this.refreshStock();
    if (!this.dialog.modal.open) return;
    if (this.game.levelFinished || this.game.suspended) this.dialog.closeImmediately();
    else {
      this.tickTimers(Date.now());
      this.dialog.layout(width, this.height, viewHeight, top, bottom);
      this.dialog.update(dt);
    }
  }

  destroy() { this.entryInput.destroy(); this.entry.destroy({ children: true }); this.dialog.destroy(); }
}
