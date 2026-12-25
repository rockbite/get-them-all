// The warning, three pickup windows and last rider's ascent fit one pass.
export const passSeconds = 3.6;
export const approachSeconds = .8;
export const liftSeconds = 1.42;
export const departureSeconds = .94;
export const beamRadius = 1.14;

// Signed progress along the flight path, from the left edge to the target to the right edge.
export function flightOffset(s: Record<string, number>) {
  if (s.lock > 0) return Math.min(0, (passSeconds - s.lock) / approachSeconds - 1);
  return 1 - s.depart / departureSeconds;
}
