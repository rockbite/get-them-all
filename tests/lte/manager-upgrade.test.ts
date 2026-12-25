import test from 'node:test';
import assert from 'node:assert/strict';
import { BigNumber } from '../../src/game-data/BigNumber';
import { EventSaveStore } from '../../src/lte/save/EventSaveStore';
import { accountEpochKey } from '../../src/storage/accountEpoch';
import { Decimal } from '../../src/lte/economy/EventAmounts';
import { EventEconomy } from '../../src/lte/economy/EventEconomy';
import { managerOffer } from '../../src/lte/economy/eventManagerUpgrade';
import type { EventContent } from '../../src/lte/content/types';
import { loadLteBalance } from '../../vendor/lte-runner/src/runtime';
import party from '../../backend/lte/balances/tpb-genericparty/1/balance.json';
import b4 from '../../backend/lte/balances/tpb-b4/2/balance.json';
import b1 from '../../backend/lte/balances/tpb-b1/1/balance.json';
import idleOutpost from '../../backend/lte/balances/idle-outpost-b3/2/balance.json';

const tyrone = 'GenericParty-Tyrone', cl4 = 'Collectier-CL4';
function fixture(balance = loadLteBalance(structuredClone(party)), funds = '1000') {
  const stations = balance.businesses.filter(b => balance.season.activeBusinessIds.includes(b.active.id))
    .sort((a,b) => a.visualSlot - b.visualSlot).slice(0,5).map(row => ({businessId: row.id}));
  const content = { balance, venue: {layoutId:'ferry-terminal', stations}, managers:new Map(), stages:[] } as unknown as EventContent;
  const wallet = new BigNumber(funds);
  const storage = new Map<string,string>();
  const store = new EventSaveStore({ getItem:(key:string) => storage.get(key) ?? null } as Storage);
  const state = { now:0, end:1000, commits:0, fail:false };
  const e = new EventEconomy({content, managerAccountCurrent:()=>store.accountCurrent, random:()=>0.25, nowMs:()=>state.now, endsAtMs:()=>state.end,
    gems:{gems:wallet, onChange:()=>()=>{}}, commit(change) {
      if (state.fail) throw new Error('disk full');
      if (change) wallet.set(change.gems);
      state.commits++;
    }});
  const r = e.runtime;
  const stock = (id?:string, count=0) => r.cardShop.restore({version:1, secondsRemaining:90,
    offers:id ? [{assetId:id, numberPurchased:count}] : []});
  const trade = (id:string | null) => r.trades.restore({version:1,currentTradeId:id,secondsUntilNextOffer:0,completedTradeIds:[]});
  const offer = (id:string) => {
    const quoted = e.model.managers.find(row=>row.id === id)?.gemOffer;
    assert.ok(quoted);
    return {...quoted, gems:new BigNumber().set(quoted.gems), missingBlueCash:new BigNumber().set(quoted.missingBlueCash)};
  };
  stock();
  r.softCurrency = new Decimal(0);
  return {e,r,state,stock,trade,offer,wallet,storage};
}

test('temporary manager cards use balance rarity for every role, independent of the campaign portrait', () => {
  const seen = new Set<string>();
  for (const raw of [idleOutpost, party, b1, b4]) {
    const { e } = fixture(loadLteBalance(raw));
    try {
      for (const character of raw.characters) {
        const manager = e.model.managers.find(m => m.id === character.id)!;
        assert.equal(manager.rarity, ['common', 'rare', 'epic', 'legendary'][character.rarity], character.id);
        seen.add(manager.rarity);
      }
    } finally { e.dispose(); }
  }
  assert.equal(seen.size, 4);
});

test('Zombie Outbreak collector banks one blue-cash claim and saves its timer with the payment', () => {
  const {e, r, state} = fixture(loadLteBalance(idleOutpost));
  assert.equal(e.claimManagerCash('global1'), false);
  assert.equal(e.claimManagerCash('currency'), false);
  e.advanceLive(1799);
  assert.equal(e.claimManagerCash('currency'), false);
  e.creditAway(3601);
  assert.equal(r.collectors.getState('currency')?.claimable, true);
  state.fail = true;
  assert.throws(() => e.claimManagerCash('currency'), /disk full/);
  assert.equal(r.softCurrency.toFixed(), '0');
  assert.equal(r.collectors.getState('currency')?.claimable, true);
  state.fail = false;
  assert.equal(e.claimManagerCash('currency'), true);
  assert.equal(e.claimManagerCash('currency'), false);
  assert.equal(r.softCurrency.toFixed(), '20');
  assert.equal(state.commits, 1);

  const restored = new EventEconomy({content:e.content, saved:e.save(0), commit() {},
    gems:{gems:new BigNumber(), onChange:()=>()=>{}}});
  assert.equal(restored.claimManagerCash('currency'), false);
  restored.advanceLive(1800);
  assert.equal(restored.claimManagerCash('currency'), true);
  assert.equal(restored.runtime.softCurrency.toFixed(), '40');
  restored.dispose();
  e.dispose();
});

test('the current Tyrone rotation costs 71 gems from empty or spends 105 spare cash; no shelf costs 125', () => {
  for (const [onShelf, cash, price] of [[true,0,'71'],[true,355,'0'],[false,0,'125']] as const) {
    const {e,r,state,stock,offer,wallet} = fixture();
    r.setCharacter(tyrone,true,1);
    r.softCurrency = new Decimal(cash);
    if (onShelf) stock(tyrone);
    const q = offer(tyrone);
    assert.equal(q.gems.toIntegerString(),price);
    assert.equal(q.additionalOwnedBlueCash.toIntegerString(),cash ? '105':'0');
    assert.equal(q.stockCopies,onShelf ? 5:0);
    assert.ok(e.buyManagerUpgrade(q));
    assert.equal(wallet.toIntegerString(),new Decimal(1000).minus(price).toFixed());
    assert.equal(r.getCharacterProgress(tyrone).level,2);
    assert.equal(r.softCurrency.toFixed(),'0');
    assert.equal(r.getCardCount(tyrone).toFixed(),'0');
    if (onShelf) assert.equal(r.cardShop.getOffers()[0].numberPurchased,5);
    assert.equal(e.buyManagerUpgrade(q),false);
    assert.equal(state.commits,1);
    e.dispose();
  }
});

test('only the visible B4 CL4 exchange can supply its authored quantities, with the direct remainder charged once', () => {
  for (const [suffix,price,surplus] of [[null,'1000',0],[' 4','815',0],[' 2','40',2],['','69',0]] as const) {
    const {e,r,trade,offer,wallet} = fixture(loadLteBalance(b4));
    r.softCurrency = new Decimal(100);
    if (suffix !== null) trade('Collectier- Hash - CL4' + suffix);
    const q = offer(cl4);
    assert.equal(q.stockCopies,0);
    assert.equal(q.gems.toIntegerString(),price);
    assert.equal(q.surplusCards,surplus);
    assert.ok(e.buyManagerUpgrade(q));
    assert.equal(r.getCharacterProgress(cl4).level,2);
    assert.equal(r.getCardCount(cl4).toFixed(),String(surplus));
    assert.equal(r.trades.completedCount,suffix === null ? 0:1);
    assert.equal(wallet.toIntegerString(),new Decimal(1000).minus(price).toFixed());
    e.dispose();
  }
});

test('the planner combines owned collateral, current stock and direct remainder at increasing shelf prices', () => {
  const b = loadLteBalance(structuredClone(party)), collateral = 'GenericParty-Julian';
  b.trades.push({id:'barter',tradeCharacterId:null,removeFromPoolWhenComplete:true,
    takes:{currencyType:-1,assetId:collateral,quantity:'2'},gives:{currencyType:-1,assetId:tyrone,quantity:'2'}});
  const {e,r,stock,trade,offer} = fixture(b);
  r.setCharacter(tyrone,true,1);
  stock(tyrone,19); // 72, 75, 78 blue. The 75-blue copy ties the 15-gem direct fee.
  trade('barter');
  assert.equal(managerOffer(r,tyrone)!.tradeId,null);
  r.grantCards(collateral,2);
  r.softCurrency = new Decimal(321); // 71 spare. First stock copy needs only one additional blue.
  const q = offer(tyrone);
  assert.equal(q.tradeId,'barter');
  assert.deepEqual(q.tradeCardsSpent,{id:collateral,quantity:2});
  assert.ok(q.stockCopies > 0 && q.stockCopies < 3);
  assert.equal(q.gems.toIntegerString(),'31');
  assert.ok(e.buyManagerUpgrade(q));
  assert.equal(r.getCardCount(collateral).toFixed(),'0');
  assert.equal(r.getCardCount(tyrone).toFixed(),'0');
  assert.equal(r.softCurrency.toFixed(),'4');
  assert.equal(r.cardShop.getOffers()[0].numberPurchased,19 + q.stockCopies);
  e.dispose();
});

test('bulk and partial cash denominations grant change, respect older shelves and preserve an empty shelf', () => {
  for (const [shelf,need,price,change] of [
    ['standard','999','180','1'], ['standard','2951','500','49'], ['standard','1','1','4'],
    ['old','1640','150','10'], ['old','4999','400','1'], ['none','251',null,null],
  ] as const) {
    const b = loadLteBalance(structuredClone(party));
    if (shelf === 'old') b.softCurrencyPacks = loadLteBalance(b1).softCurrencyPacks;
    if (shelf === 'none') b.softCurrencyPacks = [];
    const c = b.characters.find(c=>c.id === tyrone)!;
    c.upgradeCosts = c.cardBonuses.slice(1).map(row => ({level:row.level, cards:'1', softCurrency:need}));
    const {e,r,offer} = fixture(b);
    r.setCharacter(tyrone,true,1);
    r.grantCards(tyrone,1);
    if (price === null) assert.equal(managerOffer(r,tyrone),null);
    else {
      const q = offer(tyrone);
      assert.equal(q.gems.toIntegerString(),price);
      assert.equal(q.surplusBlueCash.toIntegerString(),change);
      assert.ok(e.buyManagerUpgrade(q));
      assert.equal(r.softCurrency.toFixed(),change);
    }
    e.dispose();
  }
});

test('stale equal-price stock, expired events and insufficient gems refuse without a save or an inventory change', () => {
  const {e,r,state,stock,offer} = fixture();
  r.setCharacter(tyrone,true,1);
  r.softCurrency = new Decimal(1000);
  stock(tyrone);
  const q = offer(tyrone);
  stock(tyrone,1);
  const rotated = r.snapshot(0);
  assert.equal(managerOffer(r,tyrone)!.gems.toFixed(),'0');
  assert.equal(e.buyManagerUpgrade(q),false);
  assert.deepEqual(r.snapshot(0),rotated);
  stock(tyrone);
  state.now = state.end;
  assert.equal(e.buyManagerUpgrade(q),false);
  assert.equal(e.model.managers.find(row => row.id === tyrone)?.gemOffer,undefined);
  assert.equal(r.getCharacterProgress(tyrone).level,1);
  assert.equal(state.commits,0);
  assert.equal(managerOffer(r,'foreign-event-card'),null);
  r.setCharacter(tyrone,false,1);
  assert.equal(managerOffer(r,tyrone),null);
  r.setCharacter(tyrone,true,r.characterById.get(tyrone)!.cardBonuses.length);
  assert.equal(managerOffer(r,tyrone),null);
  e.dispose();
  const poor = fixture(loadLteBalance(b4),'39');
  poor.trade('Collectier- Hash - CL4 2');
  poor.r.softCurrency = new Decimal(100);
  const needed = poor.offer(cl4);
  assert.equal(needed.affordable,false);
  const before = poor.r.snapshot(0);
  assert.equal(poor.e.buyManagerUpgrade(needed),false);
  assert.deepEqual(poor.r.snapshot(0),before);
  poor.e.dispose();
});

test('a failed save restores the wallet, level, trade, surplus and goals; one retry commits everything', () => {
  const {e,r,state,trade,offer,wallet} = fixture(loadLteBalance(b4));
  trade('Collectier- Hash - CL4 2');
  const q = offer(cl4), before = r.snapshot(0);
  state.fail = true;
  assert.throws(()=>e.buyManagerUpgrade(q),/disk full/);
  assert.deepEqual(r.snapshot(0),before);
  assert.equal(wallet.toIntegerString(),'1000');
  state.fail = false;
  assert.ok(e.buyManagerUpgrade(q));
  assert.equal(wallet.toIntegerString(),'940');
  assert.equal(r.getCardCount(cl4).toFixed(),'2');
  assert.equal(state.commits,1);
  e.dispose();
});

test('an account replacement rejects both paid and fully cash-funded routes before changing either wallet or the runner', () => {
  for (const cash of [0,355]) {
    const {e,r,state,stock,offer,storage,wallet} = fixture();
    r.setCharacter(tyrone,true,1);
    r.softCurrency = new Decimal(cash);
    stock(tyrone);
    const q = offer(tyrone), before = r.snapshot(0);
    assert.equal(q.gems.toIntegerString(),cash ? '0':'71');
    storage.set(accountEpochKey,'replaced');
    assert.equal(e.buyManagerUpgrade(q),false);
    assert.deepEqual(r.snapshot(0),before);
    assert.equal(wallet.toIntegerString(),'1000');
    assert.equal(state.commits,0);
    e.dispose();
  }
});
