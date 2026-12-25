import { shopBack } from '../boxes/ShopTile';
import { inlineX } from '../../localization/direction';
import { t, tContent, localeRevision } from '../../localization';
import { ShopScroll } from '../boxes/ShopScroll';
import { Container, type Texture } from 'pixi.js';
import type { GameSession } from '../../game/GameSession';
import { managerRoster, type ManagerDef } from '../../game/managers/ManagerEconomy';
import { formatRings } from '../../game-data/formatAmount';
import { HudModal } from '../HudModal';
import { HudInput } from '../HudInput';
import { HudKit, ink, muted } from '../HudKit';
import { currencyCounter, type TopBar } from '../TopBar';
import { percent, scopeIcon } from './ManagerArt';

import { refreshCopy, refreshLabel } from '../boxes/refreshCopy';
import { cardColumnStep, cardHeight, cardRowStep, cardWidth, inventoryTile } from './InventoryTile';

const step = cardRowStep;
export class ManagerPage {
  readonly root = new Container({ label: 'Managers' });
  private readonly modal = new HudModal(this.root, () => this.close(), 'fullscreen');
  private readonly input: HudInput;
  private readonly rows = new Container();
  private readonly tiles = new Map<string, { root: Container; refresh: ReturnType<typeof inventoryTile> }>();
  private tileLanguage = -1;
  private readonly scroll = new ShopScroll((Math.ceil(managerRoster.length / 3) - 1) * step + cardHeight + 16, false, (offset, height) => {
    for (const tile of this.rows.children) {
      tile.visible = tile.y + cardHeight + 4 > offset && tile.y - 2 < offset + height;
    }
  });
  private readonly cards: HudInput;
  private readonly bar = new Container();
  private readonly back = new Container();
  private readonly background;
  private readonly cash;
  private readonly profit;
  private restoreBar?: () => void;
  private layoutKey = '';
  private revision = -1;

  constructor(private readonly game: GameSession, private readonly kit: HudKit,
    private readonly topbar: TopBar, readonly icons: ReadonlyMap<string, Texture>,
    private readonly select: (manager: ManagerDef, source: Container) => void,
    private readonly openCashOffers: () => void) {
    this.root.visible = false;
    this.background = kit.rule(this.root, 0, 0, 390, 1, 0xf3eade);
    this.root.addChild(this.bar);
    refreshLabel(kit.label(this.bar, '', 195, 18, 24, ink, true, .5), () => t('Managers'), 300);
    const profitPanel = kit.panel(this.bar, 'quiet', 10, 40, 144, 43);
    kit.icon(this.bar, 'upgrade-earnings', 33, 60, 26, 0xffffff);
    // Longer translations widen the panel toward the cash counter before the title shrinks.
    const profitTitle = kit.label(this.bar, '', 53, 51, 12, muted);
    refreshCopy(profitTitle, () => {
      profitTitle.text = t('Walker value at all stations');
      profitTitle.scale.set(1);
      const room = Math.min(160, Math.max(94, profitTitle.width));
      profitPanel.width = 50 + room;
      profitTitle.scale.set(Math.min(1, room / Math.max(1, profitTitle.width)));
    });
    this.profit = kit.label(this.bar, '', 53, 69, 19, ink, true);
    this.cash = currencyCounter(this.bar, kit, 'cash', '');
    this.cash.panel.position.set(238, 29);
    this.root.addChild(this.scroll.root, this.back);
    this.scroll.content.label = 'Manager roster';
    this.scroll.content.addChild(this.rows);
    this.rows.eventMode = 'none';
    kit.rule(this.back, 0, 0, 390, 1, 0xd3c3b3);
    shopBack(this.back, kit);
    this.cards = new HudInput(this.scroll.content);
    this.input = new HudInput(this.root);
  }

  open() {
    if (this.modal.open) return;
    this.root.visible = true;
    this.restoreBar = this.topbar.attachToPage(this.root);
    this.modal.showModal();
    this.scroll.scrollTo(0);
    this.layoutKey = '';
    this.revision = -1;
  }

  close() {
    if (!this.modal.open) return;
    this.restoreBar?.();
    this.restoreBar = undefined;
    this.modal.close();
    this.root.visible = false;
    this.scroll.stop();
  }

  update(dt: number, height: number, scale: number, top: number, bottom: number) {
    if (!this.modal.open) return;
    this.scroll.update(dt);
    const layout = [localeRevision(), height, scale, top, bottom].join('/');
    if (this.layoutKey !== layout) {
      this.layoutKey = layout;
      this.revision = -1;
      this.background.height = height;
      this.bar.y = top + 57;
      this.back.y = height - bottom - 62;
      const y = this.bar.y + 91, visible = Math.max(1, this.back.y - y);
      this.scroll.layout(y, visible, scale);
      this.input.begin(scale);
      this.input.set('managers-back', { x: inlineX(390, 6, 54), y: this.back.y + 3, width: 54, height: 54 }, {
        label: t('Back to venue'), activate: () => this.close() });
      this.input.set('add-cash', { x: this.cash.panel.x, y: this.bar.y + 37, width: this.cash.width, height: 44 }, {
        label: t('Open cash offers in shop'),
        press: down => this.cash.plus.scale.set(down ? .86 : 1),
        activate: () => {
          this.close();
          this.openCashOffers();
        } });
      this.input.end();
    }
    if (this.revision !== this.game.upgradeRevision) {
      this.revision = this.game.upgradeRevision;
      this.draw();
    }
  }

  private draw() {
    if (this.tileLanguage !== localeRevision()) {
      this.tileLanguage = localeRevision();
      this.tiles.clear();
      for (const child of this.rows.removeChildren()) child.destroy({ children: true });
    }
    this.profit.text = '+' + percent(this.game.managerCircleBonus);
    this.cash.label.text = formatRings(this.game.data.cash);
    this.cash.label.scale.set(Math.min(1, 65 / this.cash.label.getLocalBounds().width));
    const owned = (m: ManagerDef) => !!this.game.data.managers[m.id]?.level;
    const ordered = [...managerRoster.filter(owned), ...managerRoster.filter(m => !owned(m))];
    this.cards.begin();
    ordered.forEach((m, i) => {
      const x = inlineX(390, 14 + (i % 3) * cardColumnStep, cardWidth), y = 3 + Math.floor(i / 3) * step;
      const card = this.game.managerCard(m.id);
      const progress = { level: card.level, cards: card.cards, locked: !card.level, canUpgrade: card.canUpgrade,
        requiredCards: card.level === card.maxLevel ? undefined : card.requiredCards };
      const assignment = m.scope === 'group' ? t('Global profit increase') : tContent(m.assignment);
      let tile = this.tiles.get(m.id);
      if (tile) tile.refresh(progress);
      else {
        const root = this.rows.addChild(new Container());
        // Figma's roster names the station with the icon in the level chip and shows rarity in the card art.
        const refresh = inventoryTile(this.kit, root, { ...progress, name: tContent(m.name),
          stationIcon: scopeIcon(m), rarity: m.rarity,
          texture: this.icons.get(m.id), eventExclusive: m.eventExclusive });
        tile = { root, refresh };
        this.tiles.set(m.id, tile);
      }
      tile.root.position.set(x, y);
      this.cards.set(m.id, { x, y, width: cardWidth, height: cardHeight }, {
        label: [card.level ? t('{name}, level {level}', { name: tContent(m.name), level: card.level }) : t('{name}, locked', { name: tContent(m.name) }), assignment].join(' · '),
        activate: source => this.select(m, source),
        focus: () => this.scroll.reveal(y, cardHeight) });
    });
    this.cards.end();
    this.scroll.refresh();
  }

  destroy() { this.close(); this.cards.destroy(); this.input.destroy(); this.modal.destroy(); }
}
