import { access } from '../permissions';
import type { FastifyInstance } from 'fastify';
import { readFile } from 'node:fs/promises';
import { BigNumber } from '../../../../src/game-data/BigNumber';
import type { RewardItem } from '../../../../src/game/rewards/RewardItem';
import roster from '../../../../src/game/data/managers.json';
import portraits from '../../../../src/ui/managers/portraits.json';
import { html } from './html';

const consumableArt = { doubleIncome: 'shop-doubleIncome.png', fivefoldIncome: 'shop-fivefoldIncome.png', superDoor: 'boost-super-door.png' };
const consumableNames = { doubleIncome: '×2 ring income', fivefoldIncome: '×5 ring income', superDoor: 'Super Door' };
const assets = { ...consumableArt, gems: 'gem.png', cash: 'cash.png', small: 'box-small-mini.png', big: 'box-big-mini.png' };
export function registerRewardArt(admin: FastifyInstance) {
  const files = [
    ...Object.values(assets).map(name => [name, 'assets/raw/hud/' + name, 'image/png']),
    ['portraits.webp', 'src/ui/managers/portraits.webp', 'image/webp'],
  ];
  for (const [name, path, mime] of files) {
    admin.get('/admin/assets/' + name, access('public'), async (_request, reply) =>
      reply.type(mime).header('Cache-Control', 'private, max-age=3600')
        .send(await readFile(new URL('../../../../' + path, import.meta.url))));
  }
}

export function managerPortrait(id: string, width: number) {
  const index = portraits.ids.indexOf(id);
  const { size, columns } = portraits;
  return index < 0 ? '' : html`<svg aria-hidden="true" width="${width}" height="${width}"
    viewBox="${index % columns * size} ${Math.floor(index / columns) * size} ${size} ${size}">
    <image href="/admin/assets/portraits.webp?v=${portraits.ids.length}" width="${columns * size}" height="${Math.ceil(portraits.ids.length / columns) * size}"/></svg>`;
}

const whole = new Intl.NumberFormat('en', { maximumFractionDigits: 0 });
const order = { 'event-manager-level': -1, 'manager-cards': 0, cash: 1, gems: 2, box: 3, consumable: 4 };
export function rewardWidgets(items: readonly RewardItem[]) {
  const totals = new Map<string, { item: RewardItem; quantity: BigNumber }>();
  for (const item of items) {
    const key = 'managerId' in item ? item.managerId : item.kind === 'consumable' ? item.id + '/' + item.delivery : item.kind === 'box' ? item.box : item.kind;
    const quantity = new BigNumber('amount' in item ? item.amount : 'count' in item ? String(item.count) : '1');
    const previous = totals.get(item.kind + '/' + key);
    if (previous) previous.quantity.add(quantity);
    else totals.set(item.kind + '/' + key, { item, quantity });
  }
  return html`<ul class="prizes">${[...totals.values()].sort((a, b) => order[a.item.kind] - order[b.item.kind]).map(({ item, quantity }) => {
    const amount = whole.format(quantity.toSaveString() as Intl.StringNumericLiteral);
    if ('managerId' in item) {
      const manager = roster.roster.find(m => m.id === item.managerId);
      const portrait = managerPortrait(item.managerId, 30);
      const label = item.kind === 'event-manager-level' ? 'Unlock or gain one level' : manager?.rarity + ' cards';
      return html`<li class="prize manager ${manager?.rarity}">${portrait}<span><b>${amount} × ${manager?.name ?? item.managerId}</b><small>${label}</small></span></li>`;
    }
    if (item.kind === 'consumable') {
      const delivery = item.delivery === 'store' ? 'Stored charges' : 'Starts on collection';
      return html`<li class="prize"><img alt="" width="24" height="24" src="/admin/assets/${assets[item.id]}"><span><b>${amount} × ${consumableNames[item.id]}</b><small>${delivery}</small></span></li>`;
    }
    const key = item.kind === 'box' ? item.box : item.kind;
    const label = item.kind === 'box' ? item.box + (amount === '1' ? ' box' : ' boxes') : item.kind;
    return html`<li class="prize"><img alt="" width="24" height="24" src="/admin/assets/${assets[key]}"><span>${amount} ${label}</span></li>`;
  })}</ul>`;
}
