import type { AdFormat } from './AdsNativePort';

export type PlacementLists = Readonly<Record<AdFormat, readonly string[]>>;

const FORMATS: readonly AdFormat[] = ['rewarded', 'interstitial', 'banner'];
const PLACEMENT_ID = /^[a-z][a-z0-9_]{0,63}$/;

/**
 * Every ad placement the game may show, from balance/ads.json. The id is also MAX's placement name,
 * so dashboards and analytics agree. Showing an unregistered placement is a wiring bug and throws.
 */
export class AdPlacements {
  private readonly ids: ReadonlyMap<AdFormat, ReadonlySet<string>>;

  constructor(lists: PlacementLists) {
    const ids = new Map<AdFormat, ReadonlySet<string>>();
    for (const format of FORMATS) {
      const entries = lists?.[format];
      if (!Array.isArray(entries)) throw new Error(`ads.json placements.${format} must be a list.`);
      const set = new Set<string>();
      for (const id of entries) {
        if (typeof id !== 'string' || !PLACEMENT_ID.test(id)) throw new Error(`Invalid ${format} placement id "${String(id)}"; use snake_case.`);
        if (set.has(id)) throw new Error(`Duplicate ${format} placement "${id}".`);
        set.add(id);
      }
      ids.set(format, set);
    }
    this.ids = ids;
  }

  has(format: AdFormat, placement: string): boolean { return this.ids.get(format)!.has(placement); }

  require(format: AdFormat, placement: string): void {
    if (!this.has(format, placement))
      throw new Error(`Unknown ${format} ad placement "${placement}". Register it in balance/ads.json.`);
  }
}
