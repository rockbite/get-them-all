import type { ClientCatalog, RewardPackDoc } from './types';

export function rewardPackIssues(pack: RewardPackDoc, catalog: ClientCatalog, skin?: string) {
  const issues = new Set<string>();
  const exclusives = new Set<string>();
  for (const row of [...pack.stages, ...pack.ranks]) {
    for (const item of row.items) {
      if (!('managerId' in item)) continue;
      if (!catalog.managers.includes(item.managerId)) issues.add('Unknown manager ' + item.managerId);
      const event = catalog.eventExclusives?.[item.managerId];
      if (item.kind === 'event-manager-level') {
        exclusives.add(item.managerId);
        if (!event || pack.requiresCatalog < 8) issues.add('Unknown event-exclusive prize ' + item.managerId);
        if (skin && event !== skin) issues.add('Prize belongs to a different event: ' + item.managerId);
      } else if (event) issues.add('Exclusive manager requires a funded level award: ' + item.managerId);
    }
  }
  for (const managerId of exclusives) {
    const containsPrize = (row: RewardPackDoc['stages'][number]) =>
      row.items.some(item => item.kind === 'event-manager-level' && item.managerId === managerId);
    if (!pack.stages.every((row, i) => containsPrize(row) === (i === pack.stages.length - 1)))
      issues.add('Exclusive must appear only at the final milestone: ' + managerId);
    if (!pack.ranks.every(row => containsPrize(row) ? row.to <= 3 : row.from > 3))
      issues.add('Exclusive must cover exactly the top three places: ' + managerId);
  }
  return [...issues];
}
export function stageReward(pack: RewardPackDoc, stage: number) {
  const row = pack.stages[stage - 1];
  if (!row) throw new RangeError('Invalid stage ' + stage);
  return row.items;
}
export function rankReward(pack: RewardPackDoc, place: number) {
  if (!Number.isSafeInteger(place)) throw new RangeError('Invalid place ' + place);
  // Overflow members keep their actual place and qualify for the final authored tier.
  const rewardPlace = Math.min(place, pack.ranks.at(-1)?.to ?? 0);
  const row = pack.ranks.find((r) => rewardPlace >= r.from && rewardPlace <= r.to);
  if (!row) throw new RangeError('Invalid place ' + place);
  return row.items;
}
