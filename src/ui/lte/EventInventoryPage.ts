import { shopBack } from '../boxes/ShopTile';
import { inlineX } from '../../localization/direction';
import { castName } from '../../lte/content/skinText';
import { t, localeRevision } from '../../localization';
import { Container, type Texture } from 'pixi.js';
import { stationQuestIcon } from '../../game/stations/StationLayout';
import { eventVenueLevel } from '../../lte/content/eventVenue';
import type { EventContent } from '../../lte/content/types';
import type { EventEconomy } from '../../lte/economy/EventEconomy';
import { HudInput } from '../HudInput';
import { HudModal } from '../HudModal';
import { HudKit, ink, muted } from '../HudKit';
import { ShopScroll } from '../boxes/ShopScroll';
import { captionedRowStep, cardColumnStep, cardHeight, cardWidth, inventoryTile } from '../managers/InventoryTile';
import { managerAssignment } from '../managers/ManagerBadge';
import { drawStationRow, stationRowWidth } from './EventStationRow';
import { eventManagerBadge, eventManagerScopeIcon } from './eventManagerBadge';
import { loadManagerArt } from '../managers/ManagerArt';

export type InventoryKind = 'managers' | 'station-cards';
// Figma's event roster: 112 × 134 cards 124 apart, with a two-line ability caption in each 168-unit row.
const managerLayout = { columns: 3, width: cardWidth, height: cardHeight, x: 14, columnStep: cardColumnStep, rowStep: captionedRowStep };
// Figma's Stations page: 370-wide rows 10 from the edge and 8 apart. Each row is as tall as its bonus lines need,
// and the first starts 4 down so the upgrade marker over its corner stays inside the scroll window.
const stationLeft = 10, stationGap = 8, stationTop = 4;
type ManagerTile = Parameters<typeof inventoryTile>[2];
type InventoryCard = Omit<ManagerTile, 'rarity' | 'stationIcon'> & { id: string } & (
  | { station?: undefined; rarity: ManagerTile['rarity'] }
  | { station: { icon: string; tint: number; maxLevel: number } }
);
export class EventInventoryPage {
  readonly root = new Container({label:'Event inventory', visible:false});
  private readonly modal: HudModal;
  private readonly background;
  private readonly title;
  private readonly back = new Container();
  private readonly controls = new HudInput(this.root);
  private scroll?: ShopScroll;
  private rows?: Container;
  private cards?: HudInput;
  private restore?: () => void;
  private textures?: ReadonlyMap<string, Texture>;
  private readonly venue;
  private layoutKey = '';
  private revision = -1;
  private dataKey = '';
  private readonly rowHeights = new WeakMap<Container, number>();
  kind?: InventoryKind;

  constructor(private readonly kit: HudKit, private readonly economy: EventEconomy,
    private readonly content: EventContent, private readonly name: (slot: number) => string,
    private readonly attach: (parent: Container) => () => void,
    private readonly select: (kind: InventoryKind, id: string, source: Container) => void) {
    this.modal = new HudModal(this.root, () => this.close(), 'fullscreen');
    this.background = kit.rule(this.root, 0, 0, 390, 1, 0xf3eade);
    this.title = kit.label(this.root, '', 195, 0, 24, ink, true, .5);
    this.root.addChild(this.back);
    kit.rule(this.back, 0, 0, 390, 1, 0xd3c3b3);
    shopBack(this.back, kit);
    this.root.addChild(this.controls.root);
    this.venue = eventVenueLevel(content);
    void loadManagerArt().then(art => { this.textures = art.icons; this.revision = -1; this.dataKey = ''; });
  }

  open(kind: InventoryKind) {
    if (this.kind === kind) return;
    this.close();
    this.kind = kind;
    this.title.text = kind === 'managers' ? t('Managers') : t('Stations');
    const count = this.items().length;
    const { columns, height, rowStep } = managerLayout;
    const captions = kind === 'managers' ? 29 : 0;
    // Station rows are measured when drawn, which sets the real content height.
    const contentHeight = kind === 'managers' ? (Math.ceil(count / columns) - 1) * rowStep + height + captions + 16 : 0;
    this.scroll = new ShopScroll(contentHeight, false, (offset, visibleHeight) => {
      for (const tile of this.rows?.children ?? []) {
        const extent = kind === 'managers' ? height + captions : this.rowHeights.get(tile) ?? 0;
        tile.visible = tile.y + extent + 4 > offset && tile.y - 6 < offset + visibleHeight;
      }
    });
    this.root.addChildAt(this.scroll.root, this.root.getChildIndex(this.title));
    this.rows = this.scroll.content.addChild(new Container({eventMode:'none'}));
    this.cards = new HudInput(this.scroll.content);
    this.root.visible = true;
    this.restore = this.attach(this.root);
    this.modal.showModal();
    this.layoutKey = this.dataKey = '';
    this.revision = -1;
  }

  close() {
    if (!this.kind) return;
    this.restore?.();
    this.restore = undefined;
    this.modal.close();
    this.cards?.destroy();
    this.scroll?.root.destroy({children:true});
    this.scroll = undefined;
    this.cards = undefined;
    this.rows = undefined;
    this.kind = undefined;
    this.root.visible = false;
  }

  private items(): InventoryCard[] {
    const model = this.economy.model;
    if (this.kind === 'station-cards') return model.stations.flatMap(s => {
      const card = s.card;
      if (!card) return [];
      const illustration = stationQuestIcon(this.venue, s.slot);
      return [{ id:s.id, name:this.name(s.slot), ...card, requiredCards:card.cardsRequired,
        locked:card.blockedBy === 'locked', station: { ...illustration, maxLevel: card.maxLevel } }];
    });
    return model.managers.map(m => {
      const binding = this.content.managers.get(m.id)!;
      return { id:m.id, rarity:m.rarity, name:castName(this.content.skin, binding), level:m.level, cards:m.cards,
        requiredCards:m.level >= m.maxLevel ? undefined : m.cardsRequired,
        canUpgrade:m.canUpgrade, locked:!m.owned, texture:this.textures?.get(binding.art),
      };
    }).sort((a,b) => Number(a.locked)-Number(b.locked));
  }

  update(dt: number, height: number, scale: number, top: number, bottom: number) {
    const {kind, scroll, cards, rows} = this;
    if (!kind || !scroll || !cards || !rows) return;
    scroll.update(dt);
    const layout = [localeRevision(), height, scale, top, bottom].join('/');
    if (layout !== this.layoutKey) {
      this.layoutKey = layout;
      this.revision = -1;
      this.title.text = kind === 'managers' ? t('Managers') : t('Stations');
      this.background.height = height;
      this.title.y = top + 75;
      this.back.y = height - bottom - 62;
      const listY = top + 104;
      scroll.layout(listY, this.back.y - listY, scale);
      this.controls.begin();
      this.controls.set('back', {x:inlineX(390, 6, 54), y:this.back.y+3, width:54, height:54},
        {label:t('Back to venue'), activate:() => this.close()});
      this.controls.end();
    }
    if (this.economy.model.revision === this.revision) return;
    this.revision = this.economy.model.revision;
    const items = this.items();
    const key = localeRevision() + JSON.stringify(items.map(m => [m.id, m.level, m.cards, m.requiredCards, m.canUpgrade, m.locked, m.station ? m.station.maxLevel : m.rarity]));
    if (this.dataKey === key) return;
    this.dataKey = key;
    for (const child of rows.removeChildren()) child.destroy({children:true});
    cards.begin();
    const { columns, width: managerWidth, height: managerHeight, x: managerLeft, columnStep, rowStep } = managerLayout;
    let stationY = stationTop;
    items.forEach((m,i) => {
      const width = m.station ? stationRowWidth : managerWidth;
      const x = m.station ? inlineX(390, stationLeft, width) : inlineX(390, managerLeft + i % columns * columnStep, width);
      const y = m.station ? stationY : 3 + Math.floor(i / columns) * rowStep;
      let itemHeight = managerHeight;
      const tile = rows.addChild(new Container());
      tile.position.set(x,y);
      const badge = kind === 'managers' ? eventManagerBadge(this.venue, this.content.managers.get(m.id)!,
        this.economy.runtime.characterById.get(m.id)!) : undefined;
      const status = m.locked ? t('{name}, locked', { name: m.name }) : t('{name}, level {level}', { name: m.name, level: m.level });
      let label = status;
      if (m.station) {
        const bonuses = this.economy.runtime.businessById.get(m.id)!.cardBonuses;
        const drawn = drawStationRow(this.kit, tile, m, m.station, bonuses);
        label = [status, ...drawn.spoken].join(' · ');
        itemHeight = drawn.height;
        this.rowHeights.set(tile, itemHeight);
        stationY += itemHeight + stationGap;
      } else {
        const binding = this.content.managers.get(m.id)!;
        inventoryTile(this.kit, tile, { ...m, badge, stationIcon: eventManagerScopeIcon(this.venue, binding) });
        if (badge) label += ' · ' + managerAssignment(badge);
      }
      cards.set(m.id, {x,y,width,height:itemHeight}, {
        label,
        focus:() => scroll.reveal(y, itemHeight), activate:source => this.select(kind,m.id,source),
      });
    });
    if (!items.length) this.kit.label(rows, t('No station cards in this event'), 195, 64, 16, muted, false, .5);
    if (kind === 'station-cards') scroll.extendContent(Math.max(stationTop, stationY - stationGap) + 16);
    cards.end();
    scroll.refresh();
  }

  destroy() { this.close(); this.controls.destroy(); this.modal.destroy(); }
}
