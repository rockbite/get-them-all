import { t } from '../../localization';
import { cashPacks, managerBoxPrices, type CashPack } from '../managers/ManagerEconomy';
import { formatRings } from '../../game-data/formatAmount';
import { managers as balance, bindBalance } from '../../game-data/balance/runtime';

export let boxRules = balance.boxes;
// TODO(events): expose the themed offer when the event system owns its availability and manager.
export const campaignBoxes = ['small', 'big'] as const;
export type CampaignBox = (typeof campaignBoxes)[number];
export const campaignBoxNames = { get small() { return t('Small box'); }, get big() { return t('Big box'); } };

export type ShopOffer = CampaignBox | CashPack;
export function isBox(id: ShopOffer): id is CampaignBox {
  return id === 'small' || id === 'big';
}
export function offerPrice(id: ShopOffer) {
  return isBox(id) ? managerBoxPrices[id] : cashPacks[id].gems;
}
export function offerTitle(id: ShopOffer) {
  return isBox(id) ? campaignBoxNames[id] : t('{amount} cash', { amount: formatRings(cashPacks[id].cash) });
}

bindBalance(() => { boxRules = balance.boxes; });
