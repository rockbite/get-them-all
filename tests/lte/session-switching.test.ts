import test from 'node:test';
import assert from 'node:assert/strict';
import { bindEventAdRewards, type RewardedAds, eventRvOffer } from '../../src/app/RewardedAds';
import type { LegacyTicketWallet } from '../../src/app/LegacyTicketWallet';
import { miniRules } from '../../src/game/offers/MiniOfferPolicy';
import { remoteConfig } from '../../src/remote-config/RemoteConfig';
import { consumables } from '../../src/game/rewards/Consumables';
import { eventGameplay } from '../../src/lte/eventClass/EventGameplay';
import type { World } from '../../src/game/World';
import { watchPackageAction } from '../../src/ui/lte/watchPackageAction';
import { fulfillEventReward } from '../../src/platform/GameAds';
import { ticketedRewardedAds } from '../../src/app/TicketedRewardedAds';
import { eventAwayCardSource } from '../../src/lte/eventAwayCardSource';
import { rvFunnelFixture } from '../platform/rvFunnelFixture';
import { BigNumber } from '../../src/game-data/BigNumber';
import { GemJournal, recoverGemTransfer } from '../../src/game/session/GemJournal';
import { EventClock } from '../../src/lte/time/EventClock';
import { settleEventAway, recordAway } from '../../src/lte/time/settleEventAway';
import { EventEntryFlow } from '../../src/lte/EventEntryFlow';
import type { EventSave } from '../../src/lte/save/EventSave';
import type { PlayerData, PlayerSave } from '../../src/storage/PlayerSave';
import type { EventSaveStore } from '../../src/lte/save/EventSaveStore';

test('an interval pays once, caps at the end and extends an undismissed report', () => {
  const save = {paidThroughMs:1000, endsAtMs:201000} as EventSave;
  const economy = {creditAway(seconds:number) { return {seconds, rings:new BigNumber().set(seconds).mul(2)}; }};
  let now = 181000;
  const clock = new EventClock({serverNow:() => now}, () => save.endsAtMs);
  recordAway(save,settleEventAway(economy,save,clock.serverNow()));
  const id = save.report?.id;
  assert.equal(save.report?.seconds,180);
  now = 0;
  assert.equal(settleEventAway(economy,save,clock.serverNow()),undefined);
  now = 500000;
  assert.equal(clock.nowMs(),201000);
  recordAway(save,settleEventAway(economy,save,clock.serverNow()));
  assert.equal(save.report?.id,id);
  assert.equal(save.report?.seconds,200);
  assert.equal(save.report?.ended,true);
  assert.equal(BigNumber.fromSaveString(save.report!.rings).toIntegerString(),'400');
  assert.equal(settleEventAway(economy,save,clock.serverNow()),undefined);
});

test('gem journal recovers a crash at each of its three writes', () => {
  for (const landed of [1,2,3]) {
    const data = {gems:new BigNumber("100")} as PlayerData;
    let durable = { ...data }, writes = 0, receipt: string | undefined;
    const journal = new GemJournal(data,() => {
      if (++writes === 1 || landed === 3) durable = {...data};
    });
    journal.transfer('occ',new BigNumber("81"),id => { if (landed >= 2) receipt=id; });
    const player = {load:() => ({...durable,gems:new BigNumber().set(durable.gems)}), write:(d:PlayerData) => { durable = {...d}; }} as PlayerSave;
    const store = {load:() => ({lifecycle:'joined',lastGemTransferId:receipt})} as EventSaveStore;
    recoverGemTransfer(player,store,'p');
    recoverGemTransfer(player,store,'p');
    assert.equal(durable.gems.toIntegerString(),landed === 1 ? '100' : '81');
    assert.equal(durable.lteGemTransfer,undefined);
  }
});

test('an interrupted event ticket is charged only when the original player and occurrence have its saved reward', () => {
  for (const eventCommitted of [false, true]) {
    const data = {gems: new BigNumber('20'), adTickets: new BigNumber('3')} as PlayerData;
    let durable = {...data}, receipt: string | undefined;
    const journal = new GemJournal(data, () => {
      // Cut power after the campaign reservation or the event save, before receipt cleanup.
      if (data.lteGemTransfer) durable = {...data};
    });
    journal.spendTicket('buyer', 'occ', id => { if (eventCommitted) receipt = id; });
    const player = {load: () => ({...durable, adTickets: new BigNumber().set(durable.adTickets)}),
      write: (restored: PlayerData) => { durable = restored; }} as PlayerSave;
    const store = {load: (owner: string, occurrence: string) => {
      assert.deepEqual([owner, occurrence], ['buyer', 'occ']);
      return {lifecycle:'joined', lastGemTransferId:receipt};
    }} as EventSaveStore;
    recoverGemTransfer(player, store, '');
    recoverGemTransfer(player, store, '');
    assert.equal(durable.adTickets.toIntegerString(), eventCommitted ? '2' : '3');
    assert.equal(durable.gems.toIntegerString(), '20');
  }
});

test('cancelled download never joins or switches', async () => {
  let finish!: () => void;
  const gate = new Promise<void>(resolve => {finish=resolve;});
  const snapshot = {active:{occurrence:{id:'occ',endsAt:new Date(999999).toISOString()},eligibility:{eligible:true}}};
  let enters=0, joins=0;
  const flow = new EventEntryFlow({
    calendar:{snapshot,serverNow:() => 0, refresh:async () => snapshot},
    modes:{joined:new Set(),enter:() => {enters++;},goHome() {}},
    loadContent:async () => {await gate; return {};},
    join:async () => {joins++;},
  } as ConstructorParameters<typeof EventEntryFlow>[0]);
  flow.enter('occ');
  await Promise.resolve();
  flow.cancel();
  finish();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(flow.phase.kind,'idle');
  assert.equal(enters,0);
  assert.equal(joins,0);
});

test('a reward discovered while downloading prevents join and scene entry', async () => {
  const snapshot = {active:{occurrence:{id:'occ',endsAt:new Date(999999).toISOString()},eligibility:{eligible:true}}};
  let pending = false, joins = 0, enters = 0;
  const flow = new EventEntryFlow({
    calendar:{snapshot,serverNow:() => 0, refresh:async () => snapshot},
    modes:{joined:new Set(),enter:() => {enters++;},goHome() {}},
    rewardsBeforeEntry: () => pending,
    loadContent:async () => { pending = true; return {}; },
    join:async () => {joins++;},
  } as ConstructorParameters<typeof EventEntryFlow>[0]);
  flow.enter('occ');
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(joins,0);
  assert.equal(enters,0);
});

test('variant entry acknowledges the installed package on a switch and reuses membership on resume', async () => {
  const classic = {id:'flood', version:1, bytes:1, sha256:'a'.repeat(64)};
  const harbor = {...classic, version:2, sha256:'b'.repeat(64)};
  const run = {id:'occ-0032', revision:2, endsAt:new Date(100000).toISOString(), skin:classic, playableSkin:harbor};
  const snapshot = {active:{occurrence:run,eligibility:{eligible:true}}};
  let savedSkin = classic, selected = harbor;
  const joins: unknown[] = [];
  const flow = new EventEntryFlow({
    calendar:{snapshot, serverNow:()=>0, refresh:async()=>snapshot},
    modes:{joined:new Set([run.id]), record:()=>({lifecycle:'joined',content:{skin:savedSkin}}),
      enter:(_occ:unknown, content:{refs:{skin:typeof classic}})=>{ savedSkin=content.refs.skin; }, goHome() {}},
    loadContent:async()=>({refs:{skin:selected}}),
    join:async(id:string, skin:typeof classic)=>{ joins.push([id,skin]); },
  } as unknown as ConstructorParameters<typeof EventEntryFlow>[0]);
  const enter = async () => {
    flow.enter(run.id);
    await new Promise(resolve=>setImmediate(resolve));
    assert.equal(flow.phase.kind,'idle');
  };
  selected = classic;
  await enter();
  assert.deepEqual(joins, []);
  selected = harbor;
  await enter();
  await enter();
  assert.deepEqual(joins, [[run.id,harbor]]);
  assert.equal(savedSkin, harbor);
});

test('event entry, Home, re-entry, end and retention use the occurrence record', async t => {
  const { ModeController } = await import('../../src/lte/ModeController');
  const { EventSaveStore } = await import('../../src/lte/save/EventSaveStore');
  const { loadLteBalance } = await import('../../vendor/lte-runner/src/runtime');
  const { default: source } = await import('../../backend/lte/balances/tpb-b2/1/balance.json');
  const balance = loadLteBalance(source);
  const stations = balance.businesses.filter(b => balance.season.activeBusinessIds.includes(b.active.id))
    .sort((a,b) => a.visualSlot-b.visualSlot).map((b,slot) => ({businessId:b.id,slot,type:'',stationId:''}));
  const content = {balance,venue:{layoutId:'ferry-terminal',stations},managers:new Map(),
    stages:balance.settings.milestoneThresholds.map((threshold,i) => ({threshold,stage:i+1,items:[]}))};
  const keys = new Map<string,string>();
  const store = new EventSaveStore({get length() {return keys.size;},key:i=>Array.from(keys.keys())[i],
    getItem:k=>keys.get(k) ?? null,setItem:(k,v)=>{keys.set(k,v);},removeItem:k=>{keys.delete(k);}} as Storage);
  const ref = {id:'tpb-b2',version:1,sha256:'a'.repeat(64),bytes:1};
  const occ = {id:'occ-0001',endsAt:new Date(900000).toISOString(),skin:ref,balance:ref,rewardPack:ref};
  const calendar = {snapshot:{active:{occurrence:occ},previous:null,next:null},serverNow:() => now,
    refresh:async () => calendar.snapshot,onChange:() => () => {},status:'fresh'};
  const data = {gems:new BigNumber('100'), adTickets:new BigNumber('3')} as PlayerData;
  const game = {data,ringShop:{permanentMultiplier:1},gemJournal:new GemJournal(data,()=>{}),suspended:false,away:{},suspend(){this.suspended=true;},resume(){this.suspended=false;}};
  const hud = {root:{visible:true},busy:false,update(){},over(){},destroy(){}};
  const windowTarget = new EventTarget();
  Object.defineProperty(globalThis,'window',{configurable:true,value:windowTarget});
  Object.defineProperty(globalThis,'document',{configurable:true,value:Object.assign(new EventTarget(),{hidden:false})});
  let now=1000;
  const modes = new ModeController({store,game,homeHud:hud,playerId:()=>'ani',calendar,notify(){},canSettle:()=>true,
    loadContent:async()=>content,mount:()=>({session:{},hud,dispose(){}})} as unknown as ConstructorParameters<typeof ModeController>[0]);
  const enter = () => modes.enter(occ as never,content as never);
  try {
    await t.test('an update opens a second package on the same saved occurrence and binds pump receipts to it', async () => {
      const run = {...occ, id:'occ-0088'};
      modes.enter(run as never, content as never);
      const original = modes.mode.visit.economy;
      original.buyStation(stations[0].businessId, 1);
      const before = original.save(now).runner;
      modes.onAccepted('123', now, run.id);
      modes.goHome();

      const playableSkin = {...ref, version:2, sha256:'b'.repeat(64)};
      const selected = {...run, playableSkin};
      const alternate = {...content, refs:{skin:playableSkin, balance:ref, rewardPack:ref}};
      modes.enter(selected as never, alternate as never);
      const visit = modes.mode.visit;
      const {record} = visit.persistence;
      assert.deepEqual(visit.economy.save(now).runner.businesses, before.businesses);
      assert.equal(visit.economy.save(now).runner.cash, before.cash);
      assert.equal(record.score.accepted, '123');
      assert.deepEqual(record.content, alternate.refs);
      assert.equal(record.playableSkinPinned, true);
      visit.economy.packageProgress.rewardedRound = 1;
      modes.goHome();
      const placement = 'event-package-action';
      const quote = {skinHash:playableSkin.sha256, instance:1};
      assert.equal(await modes.applyAdReward(run.id, placement, 'classic', 1), false);
      assert.equal(await modes.applyAdReward(run.id, placement, 'other', {...quote,skinHash:ref.sha256}), false);
      assert.ok(await modes.applyAdReward(run.id, placement, 'pump', quote));
      assert.ok(await modes.applyAdReward(run.id, placement, 'pump', quote));
      modes.enter(selected as never, alternate as never);
      const gameplay = eventGameplay({gate:{},plaza:{dense:{}}} as World, modes.mode.visit.economy);
      assert.ok(gameplay.takeAction());
      assert.equal(gameplay.takeAction(), false);
      modes.goHome();
    });
    enter();
    assert.equal(game.suspended,true);
    if (modes.mode.kind !== 'event') throw Error('enter failed');
    const economy = modes.mode.visit.economy;
    assert.equal(economy.balloon.finalizeOnDisplay, false);
    economy.buyStation(stations[0].businessId,1); economy.advanceLive(4);
    economy.sendManualTrip(0);
    modes.goHome();
    assert.equal(game.suspended,false);
    now += 240000;
    assert.equal(await modes.applyAdReward(occ.id,'event-income-boost','receipt'),true);
    const postAd = store.load('ani',occ.id);
    if (!postAd || postAd.lifecycle === 'settled') throw Error('missing event save');
    const boost = postAd.economy.adBoostSecondsLeft;
    assert.ok(boost > 0);
    assert.equal(await modes.applyAdReward(occ.id,'event-income-boost','receipt'),true);
    data.haykBalloonTestMode = 'on';
    enter();
    assert.equal(modes.mode.visit.economy.balloon.finalizeOnDisplay, true);
    assert.equal(modes.mode.visit.economy.boostLeft,boost);
    assert.equal(modes.redeemAdTicket('other','event-income-boost','wrong-occurrence'),false);
    assert.ok(modes.redeemAdTicket(occ.id,'event-income-boost','ticket-one'));
    assert.ok(modes.redeemAdTicket(occ.id,'event-income-boost','ticket-one'));
    assert.ok(modes.redeemAdTicket(occ.id,'event-blue-cash','ticket-two'));
    assert.equal(modes.redeemAdTicket(occ.id,'event-blue-cash','unavailable'),false);
    modes.mode.visit.economy.packageProgress.price = '1';
    assert.ok(modes.redeemAdTicket(occ.id,'event-package-action','ticket-three'));
    assert.equal(data.adTickets.toIntegerString(),'0');
    assert.ok(modes.redeemAdTicket(occ.id, 'event-income-boost', 'server-reservation', true));
    const reserved = store.load('ani', occ.id);
    assert.ok(reserved && reserved.lifecycle !== 'settled');
    assert.equal(reserved.economy.lastAdBoostGrant, 'server-reservation');
    assert.equal(data.adTickets.toIntegerString(), '0');
    assert.equal(data.gems.toIntegerString(),'100');
    assert.equal(modes.mode.visit.economy.transit.unpaid(0),economy.walkers(0));
    assert.equal(modes.mode.visit.timekeeper.report,undefined);
    assert.equal(modes.mode.visit.timekeeper.simulationPaused,false);
    modes.onAccepted('3',now,occ.id);
    now = 900000;
    calendar.snapshot = {...calendar.snapshot, active:null, previous:{occurrence:occ,finalized:true}} as never;
    modes.update(0);
    await new Promise(resolve => setImmediate(resolve));
    const final = modes.record(occ.id);
    assert.equal(final?.lifecycle,'ended');
    assert.equal(final?.final?.localScore,'30');
    assert.equal(final?.final?.acceptedScore,'3');
    modes.goHome();
    modes.markResultsSeen(occ.id);
    await new Promise(resolve => setImmediate(resolve));
    const settled = store.load('ani', occ.id);
    assert.ok(settled?.lifecycle === 'settled');

    // A previous run used five claims on this UTC day. A video from the next run
    // finishes after returning Home and uses exactly the remaining claim.
    store.write({ ...settled, balloonClaims: { day: 0, count: 5 } });
    const next = { ...occ, id: 'occ-0002', endsAt: new Date(now + 900000).toISOString() };
    calendar.snapshot = { ...calendar.snapshot, active: { occurrence: next }, previous: null };
    data.haykBalloonTestMode = 'off';
    modes.enter(next as never, content as never);
    const nextEconomy = modes.mode.visit.economy;
    assert.equal(nextEconomy.balloon.finalizeOnDisplay, false);
    nextEconomy.runtime.setBusinessLevel(stations[0].businessId, 4);
    nextEconomy.runtime.setHostAutomation(stations[0].businessId, true);
    nextEconomy.balloon.tick(120, () => true);
    const until = nextEconomy.balloon.until;
    assert.ok(nextEconomy.reserveBalloon(until));
    modes.goHome();
    assert.equal(await modes.applyAdReward(next.id, 'event-balloon', 'wrong-visit', until + 1), false);
    assert.ok(await modes.applyAdReward(next.id, 'event-balloon', 'delayed-video', until));
    assert.ok(await modes.applyAdReward(next.id, 'event-balloon', 'delayed-video', until));
    modes.enter(next as never, content as never);
    const resumed = modes.mode.visit.economy;
    assert.equal(resumed.balloon.state.claims?.count, 1);
    resumed.balloon.tick(120, () => true);
    assert.equal(resumed.balloon.rings, undefined);

    await t.test('a repeatable package action spends the displayed tender once on its selected instance', async () => {
      const placement = 'event-package-action', visit = modes.mode.visit, economy = visit.economy;
      const previousRings = economy.runtime.cash;
      const gameplay = eventGameplay({ gate: {}, plaza: { dense: {} } } as unknown as World, economy);
      const offer = (round: number, gemPrice?: string) =>
        gameplay.offer({ title: '', description: '', icon: [], instance: round, gemPrice });
      offer(1, '19');
      data.gems.set(18);
      game.gemJournal.announce();
      assert.equal(economy.grantPackageAction(undefined, undefined, 1), false);
      data.gems.set(100);
      game.gemJournal.announce();
      assert.equal(economy.grantPackageAction(undefined, undefined, 2), false);
      assert.ok(economy.grantPackageAction(undefined, undefined, 1));
      assert.equal(economy.grantPackageAction(undefined, undefined, 1), false);
      assert.equal(data.gems.toIntegerString(), '81');
      assert.ok(gameplay.takeAction());

      const legacyBalance = new BigNumber('1');
      const wallet = { data, get adTicketBalance() { return new BigNumber().set(data.adTickets).add(legacyBalance); } };
      let afterReservation = () => {};
      const legacy = { async redeem(id, deliver) {
        assert.equal(id, next.id);
        afterReservation();
        const accepted = deliver('reserved-cure');
        if (accepted) legacyBalance.sub(1);
        return accepted;
      } } as Pick<LegacyTicketWallet, 'redeem'>;
      let video: RewardedAds | undefined;
      const ads = ticketedRewardedAds(wallet as never, () => video, legacy as LegacyTicketWallet);
      const receipts: string[] = [];
      const unbind = bindEventAdRewards((...args) => modes.applyAdReward(...args), (id, slot, receipt, reserved, target) => {
        receipts.push(receipt);
        return modes.redeemAdTicket(id, slot, receipt, reserved, target);
      });
      try {
        const cure = (round: number) => watchPackageAction(ads, next.id, round, n => economy.reservePackageAction(n), true);
        offer(2, '19');
        data.adTickets.set(2);
        assert.equal(await cure(1), 'unavailable');
        assert.equal(data.adTickets.toIntegerString(), '2');
        assert.equal(await cure(2), 'granted');
        assert.equal(data.adTickets.toIntegerString(), '1');
        assert.ok(gameplay.takeAction());
        offer(3, '19');
        assert.ok(modes.redeemAdTicket(next.id, placement, receipts[0], false, 2));
        assert.equal(economy.packageProgress.granted, undefined);
        assert.equal(data.adTickets.toIntegerString(), '1');

        data.adTickets.reset();
        afterReservation = () => offer(4, '19');
        assert.equal(await cure(3), 'unavailable');
        assert.equal(legacyBalance.toIntegerString(), '1');
        afterReservation = () => {};
        assert.equal(await cure(4), 'granted');
        assert.equal(legacyBalance.toIntegerString(), '0');
        assert.equal(data.adTickets.toIntegerString(), '0');
        assert.ok(gameplay.takeAction());

        offer(5, '19');
        assert.equal(await cure(5), 'unavailable');
        video = { isReady: () => true, async show(...request) {
          assert.deepEqual(request, [placement, next.id, 5]);
          return 'dismissed';
        } };
        assert.equal(await cure(5), 'dismissed');
        assert.equal(economy.packageProgress.granted, undefined);
        video.show = async () => 'rewarded';
        assert.equal(await cure(5), 'granted');
        assert.ok(gameplay.takeAction());
        offer(6);
        assert.equal(modes.redeemAdTicket(next.id, placement, 'old-skin-ticket', true, 6), false);
        const nativeRecord = (id: string, payload: object) => ({
          transactionId: id, placement: 'event_package_action',
          payload: JSON.stringify({ createdAt: data.createdAt, instanceId: next.id, ...payload }),
        });
        const legacyRecord = nativeRecord('legacy-video', { outbreakRound: 6 });
        assert.equal(await fulfillEventReward(data.createdAt + 1, placement, legacyRecord), false);
        assert.equal(await fulfillEventReward(data.createdAt, placement, legacyRecord), true);
        assert.ok(gameplay.takeAction());
        offer(7);
        assert.equal(await fulfillEventReward(data.createdAt, placement, legacyRecord), true);
        assert.equal(economy.packageProgress.granted, undefined);
        assert.equal(await fulfillEventReward(data.createdAt, placement, nativeRecord('wrong-instance', { actionInstance: 6 })), false);
        assert.equal(await fulfillEventReward(data.createdAt, placement, nativeRecord('current-instance', { actionInstance: 7 })), true);
        assert.ok(gameplay.takeAction());
        gameplay.offer();
        assert.equal(economy.finishPackageIncome(), undefined);
        assert.ok(economy.runtime.cash.eq(previousRings));
        assert.equal(data.gems.toIntegerString(), '81');
      } finally { unbind(); }
    });

    await t.test('event return offers double the displayed base once through a ticket or delayed video', async () => {
      modes.goHome();
      now += 181000;
      modes.enter(next as never, content as never);
      const visit = modes.mode.visit;
      const report = visit.timekeeper.report;
      assert.ok(report && visit.timekeeper.simulationPaused);
      const quote = { reportId: report.id, rings: report.rings };
      const before = visit.economy.runtime.cash;
      const scoreBefore = visit.economy.runtime.lifetimeCashEarned;
      data.adTickets.set(1);
      const placement = 'event-away-earnings';
      assert.equal(modes.redeemAdTicket(next.id, placement, 'wrong-report', false, { ...quote, reportId: 'old' }), false);
      assert.equal(data.adTickets.toIntegerString(), '1');
      const unbind = bindEventAdRewards((...args) => modes.applyAdReward(...args), (...args) => modes.redeemAdTicket(...args));
      t.after(unbind);
      const ads = ticketedRewardedAds({ data, get adTicketBalance() { return data.adTickets; } } as never, () => undefined);
      const card = eventAwayCardSource({ occurrence: next as never, away: () => visit.timekeeper.report,
        dismissAway: id => visit.timekeeper.dismissReport(id) }, { rewarded: ads, ticketStore: undefined });
      assert.equal(card.multiplier, 2);
      assert.equal(card.ads(), ads);
      const displayed = card.report()!;
      assert.equal(await card.reward({ isReady: () => true, show: async () => 'dismissed' }, displayed), 'dismissed');
      assert.equal(card.report(), displayed);
      const failedWrite = t.mock.method(store, 'write', () => { throw Error('quota'); });
      await assert.rejects(card.reward(ads, displayed), /quota/);
      failedWrite.mock.restore();
      assert.equal(data.adTickets.toIntegerString(), '1');
      assert.ok(visit.economy.runtime.cash.eq(before));
      assert.equal(card.report(), displayed);
      assert.equal(await card.reward(ads, displayed), 'granted');
      assert.equal(data.adTickets.toIntegerString(), '0');
      assert.ok(visit.economy.runtime.cash.minus(before).eq(quote.rings));
      assert.ok(visit.economy.runtime.lifetimeCashEarned.minus(scoreBefore).eq(quote.rings));
      assert.equal(visit.timekeeper.report, undefined);
      assert.equal(await modes.applyAdReward(next.id, placement, 'second-claim', quote), false);
      assert.equal(card.report(), undefined);

      modes.goHome();
      now += 181000;
      modes.enter(next as never, content as never);
      const second = modes.mode.visit.timekeeper.report;
      assert.ok(second);
      const videoQuote = { reportId: second.id, rings: second.rings };
      const videoBase = modes.mode.visit.economy.runtime.cash;
      modes.goHome();
      assert.ok(await modes.applyAdReward(next.id, placement, 'away-video', videoQuote));
      assert.ok(await modes.applyAdReward(next.id, placement, 'away-video', videoQuote));
      modes.enter(next as never, content as never);
      assert.ok(modes.mode.visit.economy.runtime.cash.minus(videoBase).eq(videoQuote.rings));
      assert.equal(modes.mode.visit.timekeeper.report, undefined);
    });

    await t.test('Super Door uses foreground time and tickets or recovered ads activate it only in the issuing event', async () => {
      modes.goHome();
      now += .5; // Calendar sync estimates the server time at the request midpoint.
      const doorEvent = { ...occ, id: 'door-event', endsAt: new Date(now + 900000).toISOString() };
      calendar.snapshot = { ...calendar.snapshot, active: { occurrence: doorEvent }, previous: null };
      data.location = 0;
      data.levelIndex = 1;
      modes.enter(doorEvent as never, content as never);
      const locked = modes.mode.visit.economy.miniOffers;
      locked.tick(miniRules.firstWait, true, true);
      assert.equal(locked.state.play, 0);
      assert.equal(locked.active, undefined);
      modes.goHome();
      data.levelIndex = 2;
      modes.enter(doorEvent as never, content as never);
      const offers = modes.mode.visit.economy.miniOffers;
      offers.tick(60, false, true);
      assert.equal(offers.state.play, 0);
      offers.tick(miniRules.firstWait, true, false);
      assert.equal(offers.active, undefined);
      offers.tick(.1, true, true);
      assert.equal(offers.active?.quote.kind, 'superDoor');
      offers.tick(miniRules.visibleSeconds, true, true);
      assert.equal(offers.active, undefined);
      offers.tick(miniRules.repeatLock - miniRules.visibleSeconds, true, true);
      const quote = offers.active!.quote;
      data.adTickets.set(1);
      const placement = 'event-mini-offer';
      assert.equal(modes.redeemAdTicket(doorEvent.id, placement, 'stale', false, { ...quote, id: 'old' }), false);
      const failedWrite = t.mock.method(store, 'write', () => { throw Error('quota'); });
      assert.throws(() => modes.redeemAdTicket(doorEvent.id, placement, 'ticket-door', false, quote), /quota/);
      failedWrite.mock.restore();
      assert.equal(data.adTickets.toIntegerString(), '1');
      assert.equal(offers.boost, undefined);
      assert.equal(offers.active?.quote.id, quote.id);
      assert.ok(modes.redeemAdTicket(doorEvent.id, placement, 'ticket-door', false, quote));
      assert.equal(data.adTickets.toIntegerString(), '0');
      assert.equal(offers.boost, consumables.superDoor);
      assert.equal(offers.state.consumableUntil?.superDoor, Math.floor(now) + miniRules.doorSeconds * 1000);
      offers.tick(miniRules.doorSeconds, true, true);
      assert.equal(offers.active, undefined);
      now += miniRules.doorSeconds * 1000;
      assert.equal(offers.boost, undefined);
      offers.tick(1, true, true);
      const later = offers.active!.quote;
      modes.goHome();
      const unbind = bindEventAdRewards((...args) => modes.applyAdReward(...args));
      remoteConfig.activate({ entries: [{ key: 'lte_super_door_mini_offer_enabled', kind: 'flag', value: false, test: 0, groups: [] }] }, 'ani');
      try {
        const record = { transactionId: 'door-video', payload: JSON.stringify({ createdAt: 1, instanceId: doorEvent.id, quote: later }) } as Parameters<typeof fulfillEventReward>[2];
        const bad = { ...record, payload: JSON.stringify({ createdAt: 1, instanceId: doorEvent.id, quote: { ...later, kind: 'doubleIncome' } }) };
        assert.equal(await fulfillEventReward(1, placement, bad), false);
        assert.ok(await fulfillEventReward(1, placement, record));
        assert.ok(await fulfillEventReward(1, placement, record));
        assert.equal(data.consumableUntil, undefined);
        assert.equal(data.consumableStock, undefined);
        modes.enter(doorEvent as never, content as never);
        const restored = modes.mode.visit.economy.miniOffers;
        assert.equal(restored.boost, consumables.superDoor);
        assert.equal(restored.state.consumableUntil?.superDoor, Math.floor(now) + later.seconds * 1000);
        now += later.seconds * 1000;
        restored.tick(999, true, true);
        assert.equal(restored.active, undefined);
      } finally {
        unbind();
        remoteConfig.activate({ entries: [] }, '');
      }
    });

    await t.test('an LTE ticket emits skipped only for the Super Door window actually redeemed', async t => {
      modes.goHome();
      const occurrence = { ...occ, id: 'ticket-funnel', endsAt: new Date(now + 900000).toISOString() };
      calendar.snapshot = { ...calendar.snapshot, active: { occurrence }, previous: null };
      data.levelIndex = 2;
      data.adTickets.set(2);
      modes.enter(occurrence as never, content as never);
      const offers = modes.mode.visit.economy.miniOffers;
      offers.tick(miniRules.firstWait, true, true);
      const expired = offers.active!.quote;
      const placement = 'event-mini-offer';
      const h = rvFunnelFixture(t), funnel = h.reload();
      const wallet = { data, get adTicketBalance() { return data.adTickets; } };
      const ads = ticketedRewardedAds(wallet as never, () => undefined, undefined, () => funnel);
      const unbind = bindEventAdRewards((...args) => modes.applyAdReward(...args), (...args) => modes.redeemAdTicket(...args));
      t.after(unbind);
      ads.observe!('available', eventRvOffer([placement, occurrence.id, expired]));
      offers.tick(miniRules.visibleSeconds, true, true);
      assert.equal(await ads.show(placement, occurrence.id, expired), 'unavailable');
      assert.equal(data.adTickets.toIntegerString(), '2');

      offers.tick(miniRules.repeatLock, true, true);
      const quote = offers.active!.quote;
      const opportunity = eventRvOffer([placement, occurrence.id, quote]);
      ads.observe!('available', opportunity);
      ads.observe!('opened', opportunity);
      assert.equal(await ads.show(placement, occurrence.id, quote), 'granted');
      assert.equal(await ads.show(placement, occurrence.id, quote), 'granted', 'previously fulfilled quote acknowledges replay');
      assert.ok(await modes.applyAdReward(occurrence.id, placement, 'late-native-receipt', expired));
      assert.equal(await ads.show(placement, occurrence.id, expired), 'granted', 'a previous video grant acknowledges replay without a ticket debit');
      assert.equal(data.adTickets.toIntegerString(), '1');
      assert.equal(offers.boost, consumables.superDoor);
      await h.analytics.flush();
      assert.deepEqual(h.rows.map(r => [r.name, r.params.action, r.params.opportunity_number]), [
        ['rv_funnel', 'available', 1], ['rv_funnel', 'available', 2],
        ['rv_funnel', 'opened', 2], ['rv_funnel', 'skipped', 2],
      ]);
      assert.ok(h.rows.every(r => r.params.goal === 'event_mini_offer' && r.params.type === 'superDoor' && r.params.attempt_number === 0));
    });
  } finally {
    modes.destroy();
    Reflect.deleteProperty(globalThis,'window');
    Reflect.deleteProperty(globalThis,'document');
  }
});
