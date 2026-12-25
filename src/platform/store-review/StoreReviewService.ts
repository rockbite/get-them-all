const cooldownMs = 24 * 60 * 60 * 1000;
const maxShows = 3;

export interface RateUsHistory {
  shows: number;
  lastPromptAt: number;
  confirmed: boolean;
}

export function readRateUsHistory(value: unknown): RateUsHistory | undefined {
  if (!value || typeof value !== 'object') return;
  const { shows, lastPromptAt, confirmed } = value as Partial<RateUsHistory>;
  if (typeof shows !== 'number' || !Number.isSafeInteger(shows) || shows < 1 ||
      typeof lastPromptAt !== 'number' || !Number.isSafeInteger(lastPromptAt) || lastPromptAt < 0) return;
  return { shows: Math.min(shows, maxShows), lastPromptAt, confirmed: confirmed === true };
}

export class StoreReviewService {
  constructor(private readonly player: { rateUs?: RateUsHistory }, private readonly save: () => void) {}

  /** A station-opening visit just ended. City and venue are one-based campaign positions. */
  take(city: number, venue: number, stationIndex: number, now = Date.now()) {
    if (stationIndex !== 1) return false;
    const milestone = (venue === 3 && (city === 1 || city === 2)) || (venue === 5 && (city === 1 || city === 4));
    const history = this.player.rateUs;
    if (!milestone || (history && (history.confirmed || history.shows >= maxShows || now - history.lastPromptAt < cooldownMs))) return false;
    // Charge the appearance before opening, including when the app quits with the dialog up.
    return this.persist({ shows: (history?.shows ?? 0) + 1, lastPromptAt: now, confirmed: false });
  }

  finish(confirmed: boolean, now = Date.now()) {
    const history = this.player.rateUs;
    return !!history && this.persist({ ...history, lastPromptAt: now, confirmed });
  }

  private persist(next: RateUsHistory) {
    const previous = this.player.rateUs;
    this.player.rateUs = next;
    try { this.save(); return true; }
    catch (error) {
      this.player.rateUs = previous;
      console.warn('Could not save Rate Us history.', error);
      return false;
    }
  }
}
