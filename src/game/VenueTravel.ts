// Seconds from the player's tap on Next. Both venues are fully folded at the handoff.
export const venueSwap = .47;
export const venueTravelDuration = 1.5;

export function beat(time: number, start: number, end: number) {
  const t = Math.max(0, Math.min(1, (time - start) / (end - start)));
  return t * t * (3 - 2 * t);
}

/** A small anticipatory lift on departure, then one overshoot on arrival. */
export function travelScale(time: number, foldAt: number, riseAt: number, duration = .42) {
  if (time < venueSwap) {
    const lift = 1 + .035 * beat(time, foldAt - .075, foldAt);
    return lift * (1 - beat(time, foldAt, venueSwap - .025));
  }
  const rest = 1 - Math.max(0, Math.min(1, (time - riseAt) / duration));
  return (1 - rest) * (1 + rest + 2.55 * rest * rest);
}

export function stationTravelScale(time: number, index: number, count: number) {
  const order = index / Math.max(1, count - 1);
  return travelScale(time, .14 + .065 * (1 - order), .69 + .23 * order, .39);
}
