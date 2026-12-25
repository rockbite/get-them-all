import { campaignPosition, levels } from '../../../../src/game/economy/Balance';
import { doorHardCaps, doorUpgradeIds } from '../../../../src/game/economy/types';
import progression from '../../../../src/game/data/progression.json';
import { stationRoles } from '../../../../src/lte/content/bindRoles';
import type { SkinDoc } from '../../../../src/lte/content/types';
import { eventVenueSeats, validateRestingLoad } from '../../../../src/lte/economy/WalkerDispatch';
import { TransitLedger } from '../../../../src/lte/economy/TransitLedger';
import { evacuationTuning } from '../../../../src/lte/content/evacuationTuning';
import type { PoolClient } from 'pg';
import { loadLteBalance, LteRuntime, type LteRuntimeSnapshot } from '../../../../vendor/lte-runner/src/runtime';
import type { EventSave } from '../../../../src/lte/save/EventSave';
import type { ContentRef } from '../../../../src/lte/contract/calendar';
import { AdminError } from '../../admin/occurrences';
import type { ServiceContext } from '../../module';
import { meetsMinimumVersion } from '../../platform/clientVersion';
import type { Save } from './save';

type RecordV1 = Save['events'][number];
type Active = Exclude<RecordV1, { lifecycle: 'settled' }> & EventSave;
function conflict(id: string, detail: string): never {
  throw new AdminError('Event ' + id + ' · ' + detail, 409);
}
function checkPending(e: RecordV1) {
  if (e.lifecycle === 'settled') return;
  const { offers, balloon, packageProgress } = (e as Active).economy;
  for (const activation of Object.values(offers?.activations ?? {})) {
    if (!activation || (activation.checkout && !activation.checkout.transactionId))
      conflict(e.occurrenceId, 'Store checkout awaiting fulfillment. Sync after recovery.');
  }
  if (Object.keys(balloon?.checkouts ?? {}).length || packageProgress?.pendingRings !== undefined)
    conflict(e.occurrenceId, 'Pending balloon or package reward. Finish it and sync.');
}

function matches(a: ContentRef, b: ContentRef) {
  return a.id === b.id && a.version === b.version && a.sha256 === b.sha256;
}

function rebuild(source: Active, owner: Active | undefined, player: string, score: EventSave['score'], at: number) {
  const s = source.economy, d = owner?.economy;
  // The released client submits lifetimeCashEarned as its next score. Never seed
  // that counter from another player, even when copying all spendable balances.
  const r = s.runner;
  const runner: typeof r = {
    version: r.version, balanceId: r.balanceId, cash: r.cash, softCurrency: r.softCurrency, hardCurrency: '0',
    lifetimeCashEarned: d?.runner.lifetimeCashEarned ?? score.accepted, adBoostEnabled: r.adBoostEnabled,
    timeScale: r.timeScale, paused: r.paused, savedAtMs: at, businesses: r.businesses, characters: r.characters,
    goals: structuredClone(r.goals), crates: r.crates, cardInventory: r.cardInventory,
    cardShop: r.cardShop, trades: r.trades, collectors: r.collectors,
  };
  // A completed lane has already paid out. Moving its cursor back would
  // make those goals claimable again, including after an undo.
  for (const lane of ['easy', 'medium', 'hard'] as const) {
    const paid = d?.runner.goals?.lanes?.[lane];
    if (paid && paid.completed > runner.goals?.lanes?.[lane]?.completed) runner.goals.lanes[lane] = paid;
  }
  const result: EventSave = {
    version: 1, occurrenceId: source.occurrenceId, playerId: player, lifecycle: 'joined',
    content: source.content, playableSkinPinned: source.playableSkinPinned,
    endsAtMs: source.endsAtMs, paidThroughMs: at, score,
    lastGemTransferId: owner?.lastGemTransferId, resultsSeen: owner?.resultsSeen,
    economy: {
      version: 1, runner, transit: s.transit, wheel: s.wheel, doorPassages: s.doorPassages,
      restingLoads: s.restingLoads, fullManualLoads: s.fullManualLoads, miniOffers: s.miniOffers,
      packageProgress: s.packageProgress, adBoostSecondsLeft: s.adBoostSecondsLeft,
      blueCashAdSecondsLeft: d?.blueCashAdSecondsLeft ?? 0,
      offers: d?.offers, balloon: d?.balloon, lastAdBoostGrant: d?.lastAdBoostGrant,
      lastBlueCashAdGrant: d?.lastBlueCashAdGrant, earlierAdGrants: d?.earlierAdGrants,
    },
  };
  return result as Active;
}

export async function mapEvents(ctx: ServiceContext, tx: PoolClient, source: Save | null, current: Save | null,
  player: string, version: string, at: number, undo: boolean) {
  const records = new Map(current?.events.map(e => [e.occurrenceId, e]));
  const incoming = new Map(source?.events.map(e => [e.occurrenceId, e]));
  const evidence: unknown[] = [], notes: string[] = [], warnings: string[] = [];
  let deadline = Infinity;
  // Moderation takes the same player lock as preview and confirmation. Include
  // eligibility in the digest even if skipping a run leaves its save unchanged.
  const ids = [...new Set([...records.keys(), ...incoming.keys()])].sort();
  const skipped = new Set<string>();
  if (ids.length) {
    const { rows } = await tx.query(
      `SELECT occurrence_id,ban_id FROM support_disqualifications
       WHERE player_id=$1 AND occurrence_id=ANY($2::text[]) ORDER BY occurrence_id FOR SHARE`, [player, ids]);
    evidence.push(rows);
    for (const row of rows) skipped.add(row.occurrence_id);
  }
  for (const id of ids) {
    const from = incoming.get(id), to = records.get(id);
    if (skipped.has(id) && (from?.lifecycle === 'joined' || to?.lifecycle === 'joined')) {
      const event = await ctx.calendar.checkWindow(tx, id);
      if (event.open) {
        const o = event.occurrence;
        const skin = await ctx.content.load('skin', o.skin.id, o.skin.version, tx);
        deadline = Math.min(deadline, +o.endsAt);
        evidence.push(o.revision);
        warnings.push((skin.json as SkinDoc).name + ' (' + id + ') · Progress will be skipped. ' +
          'The destination is disqualified and cannot participate for the rest of this occurrence.');
      } else notes.push(id + ' · disqualified. Destination history preserved.');
      continue;
    }
    if (from) checkPending(from);
    if (to) checkPending(to);
    if (from?.lifecycle !== 'joined' && to?.lifecycle !== 'joined') {
      notes.push(id + ' · ended or settled history stays with its owner.');
      continue;
    }
    const window = await ctx.calendar.checkWindow(tx, id);
    if (!window.open) {
      if (window.code !== 'occurrence_closed') conflict(id, window.code);
      notes.push(id + ' · closed. Destination history preserved.');
      continue;
    }
    const o = window.occurrence;
    deadline = Math.min(deadline, +o.endsAt);
    if (to && to.lifecycle !== 'joined') {
      if (!undo) conflict(id, 'Destination has already ended or settled this run.');
      notes.push(id + ' · destination settlement retained.');
      continue;
    }
    if (!from || from.lifecycle !== 'joined') {
      if (!undo) conflict(id, 'Destination has an active run without matching source progress.');
      const d = (to as Active).economy;
      if (Object.values(d.offers?.activations ?? {}).some(a => a.checkout || a.bought) ||
          d.balloon?.claims || d.lastAdBoostGrant || d.lastBlueCashAdGrant ||
          d.earlierAdGrants?.length || (to as Active).lastGemTransferId)
        conflict(id, 'Removing this run would erase destination purchase or reward history.');
      records.delete(id);
      continue;
    }
    const s = from as Active, d = to as Active | undefined;
    if (!meetsMinimumVersion(version, o.minClientVersion)) conflict(id, 'Destination client below minimum version.');
    if (!source || campaignPosition(source.campaign.location, source.campaign.levelIndex).absoluteLevel <
        progression.lteUnlockAbsoluteLevel) conflict(id, 'Copied campaign has not unlocked events.');
    const members = await tx.query(
      `SELECT m.player_id,m.score,m.score_accepted_at,m.played_skin_version,m.final_place,b.finalized_at
       FROM bucket_members m JOIN buckets b ON b.id=m.bucket_id
       WHERE m.occurrence_id=$1 AND m.player_id=ANY($2::text[]) ORDER BY m.player_id FOR SHARE OF b,m`,
      [id, [player, s.playerId]]);
    evidence.push(o.revision, members.rows);
    const member = members.rows.find(m => m.player_id === player);
    for (const e of [s, d]) {
      if (!e) continue;
      const m = members.rows.find(r => r.player_id === e.playerId);
      if (!m || m.finalized_at || m.final_place) conflict(id, 'Missing or finalized membership for ' + e.playerId);
      if (e.endsAtMs !== +o.endsAt || e.paidThroughMs >= +o.endsAt || e.paidThroughMs < +o.startsAt)
        conflict(id, 'Save deadline or paid time disagrees with the current occurrence.');
      if (!matches(e.content.balance, o.balance) || !matches(e.content.rewardPack, o.rewardPack) ||
          !matches(e.content.skin, s.content.skin)) conflict(id, 'Pinned balance, reward pack or skin differs.');
    }
    let skin = o.skin;
    if (!matches(s.content.skin, o.skin)) {
      const pin = s.content.skin;
      const variant = await tx.query(
        `SELECT c.id,c.version,c.sha256,c.bytes FROM occurrence_playable_skins v JOIN content_versions c
          ON (c.kind,c.id,c.version)=(v.kind,v.skin_id,v.skin_version)
         WHERE v.occurrence_id=$1 AND c.id=$2 AND c.version=$3 AND c.sha256=$4 FOR SHARE OF v`,
        [id, pin.id, pin.version, pin.sha256]);
      if (!variant.rowCount || members.rows.some(m => m.played_skin_version !== pin.version) || !member)
        conflict(id, 'Both players must already have the same playable package pinned.');
      skin = variant.rows[0];
    } else if (member?.played_skin_version) conflict(id, 'Destination uses an alternate event package.');
    // A new destination has no membership. Released ScoreReporter clients
    // join under their own identity on not_joined. Never allocate a rank here.
    const score = { accepted: member?.score ?? '0', acceptedAtMs: Number(member?.score_accepted_at ?? 0) };
    const next = rebuild(s, d, player, score, at);
    next.content = { balance: o.balance, skin, rewardPack: o.rewardPack };
    if (skin !== o.skin) next.playableSkinPinned = true;
    const content = await ctx.content.load('balance', o.balance.id, o.balance.version, tx);
    const skinDoc = (await ctx.content.load('skin', skin.id, skin.version, tx)).json as SkinDoc;
    try {
      const balance = loadLteBalance(content.json), tuning = evacuationTuning(balance);
      const runtime = new LteRuntime(balance);
      const economy = next.economy;
      runtime.restore(economy.runner as LteRuntimeSnapshot, at);
      const count = stationRoles(balance).stations.length;
      const layout = skinDoc.venues.find(v => v.stations === count);
      const venue = levels.find(level => level.layoutId === layout?.layoutId);
      if (!venue?.campaign || venue.stations.length !== count)
        conflict(id, 'The pinned venue does not match the event stations.');
      const seats = tuning.walkers.seats ?? eventVenueSeats(venue);
      if (seats.length !== count) conflict(id, 'Seat capacity does not match the pinned venue.');
      let ledger: TransitLedger;
      try {
        if (!economy.transit) throw Error();
        ledger = new TransitLedger(count, () => {}, economy.transit, tuning.policy?.distributeWholeRings);
      } catch {
        conflict(id, 'Invalid event transit balances or passenger batches. Sync a valid save.');
      }
      const loads = economy.restingLoads;
      if (loads !== undefined && (!Array.isArray(loads) || loads.length !== count))
        conflict(id, 'Resting passenger loads do not match the event stations.');
      for (let i = 0; i < count; i++) {
        try {
          validateRestingLoad(loads ? loads[i] : 0, seats[i], ledger.potIsEmpty(i));
        } catch {
          conflict(id, 'Station ' + (i + 1) + ' has an invalid resting passenger count. ' +
            'Waiting passengers need a positive transit balance and cannot exceed seat capacity.');
        }
      }
      const wheel = economy.wheel ?? tuning.wheel.start;
      for (const key of doorUpgradeIds) {
        if (!Number.isInteger(wheel[key]) || wheel[key] < tuning.wheel.start[key] || wheel[key] > doorHardCaps[key])
          conflict(id, 'Invalid event wheel for this balance.');
      }
    } catch (error) {
      if (error instanceof AdminError) throw error;
      conflict(id, 'Saved economy cannot resume on the pinned balance.');
    }
    records.set(id, next);
    notes.push(id + ' · gameplay replaced. Score, milestone counter, offers and claims stay with destination.');
  }
  return { events: [...records.values()], evidence, notes, warnings, deadline };
}
