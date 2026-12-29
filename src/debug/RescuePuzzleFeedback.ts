import { rescueLayout } from '../game/minigame/RescueLayout';
import { playerSaveKey } from '../storage/playerSaveScope';

export type RescueRating = 'easy' | 'right' | 'hard';
const ratings = new Set<RescueRating>(['easy', 'right', 'hard']);
const retainedGeneratedIds: Readonly<Record<number, number>> = { 1: 1, 4: 2, 91: 3 };

/** Device-local playtest feedback. The ordinary reset clears this player-scoped record. */
export class RescuePuzzleFeedback {
  private readonly key = playerSaveKey('rescue-puzzle-feedback');
  private readonly values: Record<string, RescueRating> = {};
  constructor(private readonly storage: Pick<Storage, 'getItem' | 'setItem'>) {
    const text = storage.getItem(this.key);
    if (!text) return;
    const saved = JSON.parse(text);
    if (![1, 2, 3, 4].includes(saved.version) || !saved.ratings || typeof saved.ratings !== 'object' || Array.isArray(saved.ratings))
      throw Error('Invalid puzzle feedback');
    for (const [oldId, rating] of Object.entries(saved.ratings)) {
      const previous = Number(oldId) - (saved.version === 1 ? 3 : 0);
      if (!/^\d+$/.test(oldId) || !ratings.has(rating as RescueRating) || previous < 1
        || saved.version < 3 && previous > 100) throw Error('Invalid puzzle rating');
      const id = saved.version < 3 ? retainedGeneratedIds[previous] : previous;
      if (id === undefined) continue; // Removed boards must not lend their ratings to reused IDs.
      if (saved.version === 3 && (id === 17 || id === 18)) continue;
      rescueLayout(id);
      this.values[id] = rating as RescueRating;
    }
  }
  get(id: number) { return this.values[id]; }
  set(id: number, rating: RescueRating) {
    rescueLayout(id);
    if (!ratings.has(rating)) throw Error('Invalid puzzle rating');
    const next = { ...this.values, [id]: rating };
    this.storage.setItem(this.key, JSON.stringify({ version: 4, ratings: next }));
    this.values[id] = rating;
  }
  export() {
    return Object.entries(this.values).map(([id, rating]) => {
      const layout = rescueLayout(Number(id));
      return { id: layout.id, rating };
    });
  }
}
