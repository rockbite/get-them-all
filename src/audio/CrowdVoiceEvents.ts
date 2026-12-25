import type { DoorTraffic } from '../game/crowd/DoorTraffic';
import { Visitor } from '#rules/arrivals/Visitors';
import { beginCrowdFlight, landCrowdFlight } from './GameSound';

/** Designed voices at takeoff, then grunts at the matching first floor impact. Walking exits are silent. */
export function attachCrowdVoiceEvents(traffic: DoorTraffic, project: (point: { x: number; z: number }) => number | undefined,
  signal?: AbortSignal, allowed: () => boolean = () => true) {
  const previousExit = traffic.onExit, previousLanding = traffic.onLanding;
  let flights = new WeakSet<object>();
  const panAt = (position: { x: number; z: number }, kind: Visitor) =>
    kind !== Visitor.Robot && allowed() ? project(position) : undefined;
  const exit: NonNullable<DoorTraffic['onExit']> = (position, kind, flung) => {
    previousExit?.(position, kind, flung);
    flights.delete(position);
    if (!flung) return;
    const pan = panAt(position, kind);
    if (pan !== undefined && beginCrowdFlight(pan)) flights.add(position);
  };
  const landing: NonNullable<DoorTraffic['onLanding']> = person => {
    previousLanding?.(person);
    if (!flights.delete(person)) return;
    const pan = panAt(person, person.kind);
    if (pan !== undefined) landCrowdFlight(pan);
  };
  traffic.onExit = exit; traffic.onLanding = landing;
  const stop = () => {
    if (traffic.onExit === exit) traffic.onExit = previousExit;
    if (traffic.onLanding === landing) traffic.onLanding = previousLanding;
    flights = new WeakSet();
  };
  signal?.addEventListener('abort', stop, { once: true });
  return stop;
}
