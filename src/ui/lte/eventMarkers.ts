import type { GameMarkerProvider } from '../../game-markers/GameMarkerManager';
import type { EventReadModel } from '../../lte/economy/EventReadModel';

export function eventMarkers(model: () => EventReadModel, readyStages: () => number): GameMarkerProvider[] {
  const providers: GameMarkerProvider[] = [];
  const managerChildren: string[] = [];
  const stationCardChildren: string[] = [];
  function leaf(id: string, count: () => number) {
    providers.push({ id, evaluate: () => ({ count: count() }) });
    return id;
  }
  for (const { id, slot } of model().stations) {
    leaf('event:station:' + slot, () => Number(!!model().stations[slot]?.next?.affordable));
    stationCardChildren.push(leaf('event:station-card:' + id, () => Number(!!model().stations[slot]?.card?.canUpgrade)));
  }
  for (const [index, { id }] of model().managers.entries())
    managerChildren.push(leaf('event:manager:' + id, () => Number(!!model().managers[index]?.canUpgrade)));
  providers.push({ id: 'event:managers', children: managerChildren, evaluate: () => ({ count: 0 }) });
  providers.push({ id: 'event:station-cards', children: stationCardChildren, evaluate: () => ({ count: 0 }) });
  const timed = (id: string, remaining: () => number | undefined) => {
    providers.push({
      id,
      evaluate: ({ nowMs }) => {
        const seconds = remaining();
        return {
          count: Number(seconds !== undefined && seconds <= 0),
          nextRecheckAtMs: seconds && seconds > 0 ? nowMs + seconds * 1000 : undefined,
        };
      },
    });
    return id;
  };
  const freeBox = timed('event:shop:free-box', () => model().timedBox?.secondsLeft);
  const videoCash = timed('event:shop:video-cash', () => {
    const ad = model().shop.blueCashAd;
    return ad.lock ? undefined : ad.secondsLeft;
  });
  providers.push({ id: 'event:shop', children: [freeBox, videoCash], evaluate: () => ({ count: 0 }) });
  leaf('event:trade', () => Number(!!model().trade.offer?.affordable));
  leaf('event:stages', readyStages);
  return providers;
}
