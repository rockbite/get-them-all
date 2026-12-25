import { isDeepStrictEqual } from 'node:util';
import { firstCadenceVisit } from '../../../../src/game/economy/CampaignQuestPayouts';
import { venueEntry } from '../../../../src/game/economy/VenueEntry';
import { AdminError } from '../../admin/occurrences';
import { startingCampaign } from '../accountOperations';
import { readSave, type Campaign, type Save } from './save';
import type { Change } from './undo';

export function resetSave(current: Save, player: string, at: number) {
  // venueEntry builds the same first station and door as LevelRun.snapshot().
  const entry = venueEntry(0, 0, at);
  const campaign = {
    ...entry, managers: {}, ...startingCampaign(current.campaign, entry.run, at),
    // PlayerSave loads a Start over snapshot without queued passengers.
    stationCredit: entry.run.stations.map(() => 0),
    levelPeakRings: entry.levelPeakRings.toSaveString(), levelSpentRings: entry.levelSpentRings.toSaveString(),
    cash: '0', stationCreditUnit: 'passengers', tutorials: { revealed: [], dismissed: [] },
    revealedDoorSlots: [], questCashFirst: false, questPayouts: { fromVisit: firstCadenceVisit, position: 0 },
  };
  return readSave({ ...current, campaign }, player);
}

// A campaign replacement owns more than the ordinary editor's individual fields.
// Keep only comparison values in changed_fields, inside the expiring backup.
function grants(c: Campaign) {
  return {
    purchases: c.gemPurchaseReceipts ?? [], awards: c.lteAwardsApplied ?? [], consumables: c.consumableReceipts ?? [],
    puzzleRewards: c.puzzleRewards ?? {},
    puzzlesAccepted: c.puzzlesAccepted ?? [],
    classic: c.starterPackReceipt, premium: c.premiumStarterReceipt, profit: c.permanentProfitReceipt,
    boxes: c.managerGiftBoxes ?? [], managers: c.managers, upgrades: c.run.mutationUpgrades ?? [],
    managerEvent: c.lastManagerEvent ?? 0, eventCards: c.managerEventCards ?? 0, eventManager: c.managerEventId,
    daily: c.dailyCash, rerolls: c.dailyQuests?.rerollReceipts ?? [], bonus: c.dailyQuests?.bonusClaimed ?? false,
    dailyClaims: c.dailyQuests?.quests.flatMap(q => q.claimedAt === undefined ? [] : [q.claimedAt]) ?? [],
    claims: c.questsClaimed, cash: c.cash, location: c.location, venue: c.levelIndex,
  };
}
export function campaignScope(next: Save) {
  return { campaign: ['cash'], replacement: grants(next.campaign) };
}

export function restoreCampaign(current: Save, prior: Save, expected: unknown, player: string, at: number) {
  const live = current.campaign;
  // Compare as persisted (undefined keys are absent in JSONB). A normal autosave
  // can advance rings and the clock without spending or granting inventory.
  if (!isDeepStrictEqual(JSON.parse(JSON.stringify(grants(live))), expected))
    throw new AdminError('Campaign claims, purchases, venue or inventory changed. Restore could replay or erase a grant.', 409);
  const campaign = { ...prior.campaign, savedAt: at };
  for (const key of ['gems', 'adTickets', 'puzzleRewards', 'puzzlesAccepted', 'gemPurchaseReceipts', 'lteAwardsApplied', 'consumableReceipts',
    'consumableStock', 'consumableUntil', 'goldenDoorEnabled', 'lastTicketGrant', 'lastLegacyTicketGrant',
    'lastAdGrant', 'lastBalloonOfferAd', 'bannerExempt'] as const) {
    if (Object.hasOwn(live, key)) Object.assign(campaign, { [key]: live[key] });
  }
  return readSave({ ...current, campaign }, player);
}

function benefits(c: Campaign) {
  return [
    c.starterPackReceipt && 'Classic starter',
    c.premiumStarterReceipt && 'Premium starter · golden door ' + (c.goldenDoorEnabled === false ? 'off' : 'on'),
    c.permanentProfitReceipt && 'Double profit',
    c.bannerExempt && 'Banner exemption',
  ].filter(Boolean).join(', ') || 'None';
}

export function campaignPreview(before: Save, after: Save): Change[] {
  const row = (field: string, show: (c: Campaign) => string) =>
    ({ field, before: show(before.campaign), after: show(after.campaign) });
  const rows = [
    row('Campaign', c => 'City ' + (c.location + 1) + ', Venue ' + (c.levelIndex + 1)),
    row('Station levels', c => c.run.stations.join(' · ')),
    row('Door ranks', c => Object.entries(c.run.door).map(([id, rank]) => id + ' ' + rank).join(', ')),
    row('Upgrades / claimed quests', c => c.run.upgrades.length + ' / ' + c.questsClaimed.length),
    row('Rings', c => c.rings), row('Cash', c => c.cash), row('Gems', c => c.gems), row('Ad tickets', c => c.adTickets),
    row('Paid benefits', benefits),
    row('Purchase ad protection', c => {
      const until = (c.adBreaks as { purchaseProtectedUntil?: number })?.purchaseProtectedUntil;
      return until && Number.isSafeInteger(until) && until <= 8640000000000000 && until > 0
        ? new Date(until).toISOString() : 'None';
    }),
    row('Consumable stock', c => Object.entries(c.consumableStock ?? {}).map(([id, amount]) => id + ' ' + amount).join(', ') || 'None'),
    row('Active boost timers', c => Object.keys(c.consumableUntil ?? {}).join(', ') || 'None'),
    row('Managers', c => Object.entries(c.managers).map(([id,m]) => id + ' L' + m.level + ' · ' + m.cards + ' cards').join(', ') || 'None'),
    row('Unopened boxes', c => String(Array.isArray(c.managerGiftBoxes) ? c.managerGiftBoxes.length : 0)),
    row('Manager event cards claimed', c => String(c.managerEventCards ?? 0)),
    row('Purchase / consumable / award receipts', c =>
      [c.gemPurchaseReceipts, c.consumableReceipts, c.lteAwardsApplied].map(a => a?.length ?? 0).join(' / ')),
  ];
  for (const e of before.events) {
    const detail = e.lifecycle === 'settled' ? 'Settled · score ' + e.final.acceptedScore :
      e.lifecycle + ' · rings ' + e.economy.runner.cash + ' · blue cash ' + e.economy.runner.softCurrency +
      ' · hard currency ' + e.economy.runner.hardCurrency + ' · score ' + e.score.accepted +
      ' · ' + e.economy.runner.businesses.length + ' businesses · ' + e.economy.runner.characters.length + ' characters';
    rows.push({ field: 'Event · ' + e.occurrenceId, before: detail, after: detail });
  }
  return rows;
}
