import { BigNumber } from '../game-data/BigNumber';
import type { StandingEntry, StandingsResponse } from '../lte/contract/competition';
import { defaultProfile } from '../lte/contract/publicProfile';

const rosterSize = 16;
const middlePlace = 8;
export const rankCheatArgs = '[away] (on | up [places] | down [places] | <1-16> | off)';

/** An in-memory standings fixture for one event. Slot IDs and opponent scores stay stable between moves. */
export class EventRankCheat {
  private eventId?: string;
  private place = middlePlace;
  private lastSeen?: number;

  run(id: string, args: readonly string[]) {
    const [action, count] = args;
    const current = this.eventId === id ? this.place : middlePlace;
    let next: number;
    if (action === 'off' && args.length === 1) {
      this.eventId = undefined;
      this.lastSeen = undefined;
      return 'Live standings restored.';
    } else if (action === 'on' && args.length === 1) {
      next = current;
    } else if ((action === 'up' || action === 'down') && args.length <= 2 && /^([1-9]\d*)$/.test(count ?? '1')) {
      const distance = Math.min(rosterSize, Number(count ?? 1));
      next = Math.min(rosterSize, Math.max(1, current + (action === 'up' ? -distance : distance)));
    } else if (args.length === 1 && /^\d+$/.test(action) && Number(action) >= 1 && Number(action) <= rosterSize) {
      next = Number(action);
    } else throw Error('Usage: rank ' + rankCheatArgs);

    if (this.eventId !== id) this.lastSeen = undefined;
    this.eventId = id;
    this.place = next;
    return 'Test standings: #' + next + ' of ' + rosterSize + '.';
  }

  active(id: string) { return id === this.eventId; }

  placeFor(id: string) { return this.active(id) ? this.place : undefined; }

  remember(place: number) {
    const previous = this.lastSeen ?? place;
    this.lastSeen = place;
    return previous;
  }

  standings(live: StandingsResponse): StandingsResponse {
    const entries: StandingEntry[] = [];
    for (let place = 1; place <= rosterSize; place++) {
      const isSelf = place === this.place;
      const slot = place < this.place ? place : place - 1;
      const profile = defaultProfile('event-test-player-' + slot);
      const score = new BigNumber('1000000').mul(new BigNumber(String(rosterSize - slot)));
      if (isSelf) score.sub(new BigNumber('500000'));
      entries.push(isSelf
        ? { ...live.self, slot: rosterSize, place, score: score.toIntegerString(), self: true }
        : { slot, place, displayName: profile.name, avatar: profile.avatar, avatarSeed: slot, score: score.toIntegerString(), self: false });
    }
    return { ...live, bucketId: live.bucketId + '/rank-test', bucketSize: rosterSize,
      self: { ...live.self, ...entries[this.place - 1] }, entries };
  }
}

export const eventRankCheat = /* @__PURE__ */ new EventRankCheat();
