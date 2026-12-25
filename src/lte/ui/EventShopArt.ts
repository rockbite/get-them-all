import { eventStationIcon } from '../content/eventVenue';
import type { Sprite } from 'pixi.js';
import { type HudKit, itemTintOnPanel } from '../../ui/HudKit';
import { loadManagerArt } from '../../ui/managers/ManagerArt';
import type { EventCommerceSource } from './EventCommerceSource';
import type { EventReadModel } from '../economy/EventReadModel';
import type { LteCrate } from '../../../vendor/lte-runner/src/runtime/types';
import { t } from '../../localization';
import { crateArt } from '../crateArt';

type BlueCashPacks = EventReadModel['shop']['blueCashPacks'];

export function storeBoxArt(crate?: LteCrate) {
  const art = crateArt(crate?.sourcePayloads ? crate.displayType : 'StoreGold');
  return {title: art.title, icon: 'box-' + art.carton};
}

export function sourceBoxRows(crate: LteCrate) {
  const rarities = {common: 'Common', rare: 'Rare', epic: 'Epic', legendary: 'Legendary'} as const;
  return crate.sourcePayloads!.map(p => {
    if (p.type === 'uc') return {label: t('Blue cash'), value: p.amount};
    const amount = p.count.min === p.count.max ? String(p.count.min) : p.count.min + '–' + p.count.max;
    if (p.type === 'item') return {label: t('Blue cash'), value: amount};
    const group = p.type === 'rcard' ? t('Stations') : t('Managers');
    const label = p.rarity ? group + ' · ' + t(rarities[p.rarity]) : group;
    return {label, value: t('+{amount} cards', {amount})};
  });
}

export function blueCashPackArt(packs: BlueCashPacks, pack: BlueCashPacks[number]) {
  if (!packs.some(other => other.blueCash.compareTo(pack.blueCash) < 0)) return 'cash-blue-small';
  return packs.some(other => other.blueCash.compareTo(pack.blueCash) > 0) ? 'cash-blue-medium' : 'cash-blue-large';
}

const bindings = new WeakMap<Sprite, string>();
export function setEventShopArt(kit: HudKit, sprite: Sprite, source: EventCommerceSource,
  alias: string, extent: number, assetId?: string) {
  const content = source.content ?? source.economy.content;
  const art = assetId && content?.managers.get(assetId)?.art;
  const station = assetId && content?.venue.stations.find(row => row.businessId === assetId);
  const key = art || (station && content ? eventStationIcon(content, station.type) ?? 'evac-' + station.type : alias);
  if (bindings.get(sprite) === key) return;
  bindings.set(sprite, key);
  kit.setIcon(sprite, art ? alias : key, extent);
  sprite.tint = itemTintOnPanel(art ? alias : key);
  if (art) void loadManagerArt().then(({icons}) => {
    if (sprite.destroyed || bindings.get(sprite) !== key) return;
    const face = icons.get(art);
    if (!face) return;
    sprite.texture = face;
    sprite.scale.set(extent / Math.max(face.width, face.height));
  }).catch(() => { /* Keep the manager card art while portraits are unavailable. */ });
}
