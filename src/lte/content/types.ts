import type { LegacyOutbreakSettings } from './legacyOutbreak';
import type { SkinHeading } from './skinCopy';
import type { EventClassFactory } from '../eventClass/EventClass';
import type { RewardItem } from '../../game/rewards/RewardItem';
export type { RewardItem } from '../../game/rewards/RewardItem';
import type { ContentRef } from '../contract/calendar';
import type { SceneSettings } from '../../game/settings';
import type { LteBalance } from '../../../vendor/lte-runner/src/runtime/types';

export type ContentKind = 'skin' | 'balance' | 'reward-pack';

export interface EventContentRefs {
  skin: ContentRef;
  balance: ContentRef;
  rewardPack: ContentRef;
}

export interface PublishedFile {
  file: string;
  sha256: string;
  bytes: number;
}

export interface PublishedEntry extends PublishedFile {
  kind: ContentKind;
  id: string;
  version: number;
  publishedAt: string;
  /** Skins repeat the stamp of each declared image or model. */
  assets?: Record<string, PublishedFile> & { header: PublishedFile; icon: PublishedFile };
}

export interface SkinAsset {
  file: string;
  sha256: string;
  bytes: number;
}

export interface SkinVenue {
  presentation?: { id: string; layout: import('../../game/stations/StationLayout').Layout };
  stations: number;
  /** A key of src/game/data/station-layouts.json that has exactly `stations` stations. */
  layoutId: string;
  /** The layout's station keys, indexed by the event station's visualSlot. A permutation of all of them. */
  stationIds: string[];
}

export interface CastMember {
  sourceArt?: string;
  art: string;
  name: string;
}

export interface SkinDoc {
  translations?: import('./skinCopy').SkinTranslations;
  format: 'get-them-out.lte-skin';
  schemaVersion: 1;
  id: string;
  version: number;
  /** The lowest client catalog that contains everything this skin refers to (section 4.4). */
  requiresCatalog: number;
  /** Event name on the HUD button, briefing and results. 1 to 32 characters. */
  name: string;
  /** One short paragraph for the briefing. 1 to 240 characters. */
  description: string;
  assets: Record<string, SkinAsset> & { header: SkinAsset; icon: SkinAsset };
  /** Colors override the saved scene. Resting spacing is the minimum distance between waiting passengers in world units. */
  scene: Partial<Pick<SceneSettings, 'wallColor' | 'floorColor' | 'doorColor' | 'humanColor' | 'sleepingHumanColor'>> & { restingSpacing?: number };
  venues: SkinVenue[];
  cast: {
    /** The first manager of a station, keyed by the station's art type (`subway`, `bus`, …). */
    leads: Record<string, CastMember>;
    /** Every further manager bound to a station, handed out in order. */
    support: CastMember[];
    globals: CastMember[];
    collectors: CastMember[];
  };
  /** Authoring ID of the packaged factory, or "none" for a data-only skin. */
  eventClass: string;
  /** JSON settings interpreted and validated by this skin's downloadable behavior. */
  behaviorConfig?: Record<string, unknown>;
  /** Read compatibility for previously published Zombie skins. */
  outbreak?: LegacyOutbreakSettings;
}

export interface RewardPackDoc {
  format: 'get-them-out.lte-reward-pack';
  schemaVersion: 1;
  id: string;
  version: number;
  requiresCatalog: number;
  /** Each row corresponds to the same indexed score threshold. Catalog 13 permits an empty list for a stage without a prize. */
  stages: { items: RewardItem[] }[];
  /** Final places in a bucket, both ends inclusive. Together the bands cover every place exactly once. */
  ranks: { from: number; to: number; items: RewardItem[] }[];
}

export interface ClientCatalog {
  version: number;
  layouts: Record<
    string,
    {
      /** Station key → art type, from station-layouts.json. */
      stations: Record<string, string>;
      /** IDs of the campaign levels whose `layoutId` is this layout, from src/game/data/levels/. */
      levelIds: string[];
    }
  >;
  /** IDs that have a portrait, a field figure and a detail model. 26 today. */
  managerArt: string[];
  /** Behavior capabilities. Catalog 2 adds the downloadable package-v1 ABI. */
  eventClasses: string[];
  /** Main-game roster IDs, from managers.json. */
  managers: string[];
  /** Catalog 8+ maps event-exclusive prize managers to the only event skin that can award them. */
  eventExclusives?: Record<string, string>;
  /** Box kinds the reveal can show: `["small", "big"]`. */
  boxes: string[];
  /** Quest requirement types that have card copy: `questCopyTypes` from spec 3's src/lte/questCopy.ts. 21 today. */
  questTypes: string[];
  /** Crate art keys: `crateArtKeys` from spec 3's src/lte/crateArt.ts. 9 today. */
  crateDisplayTypes: string[];
}

export interface EventStationBinding {
  slot: number;
  /** The balance's business ID. */
  businessId: string;
  /** The layout station key. */
  stationId: string;
  /** The art type, a key of `stationArt` in StationLayout.ts. */
  type: string;
}

export interface EventManagerBinding extends CastMember {
  /** The balance's character ID. */
  characterId: string;
  role: 'lead' | 'support' | 'global' | 'collector';
  /** For `lead` and `support`. */
  stationSlot?: number;
}

export interface EventContent {
  installed?: { factory?: EventClassFactory; assets: ReadonlyMap<string, Uint8Array> };
  refs: EventContentRefs;
  skin: SkinDoc;
  balance: LteBalance;
  rewardPack: RewardPackDoc;
  venue: { layoutId: string; sceneLayoutId?: string; sceneLayout?: import('../../game/stations/StationLayout').Layout; stations: EventStationBinding[] };
  /** Keyed by the balance's character ID. */
  managers: ReadonlyMap<string, EventManagerBinding>;
  /** One per stage threshold. `threshold` is canonical: digits only, as `canonicalThreshold` returns. */
  stages: { stage: number; threshold: string; items: readonly RewardItem[] }[];
}

export interface EventContentSummary extends SkinHeading {
  /** The skin's stamped header: base file name, hash and size. The admin builds the asset URL from it. */
  header: SkinAsset;
  stations: number;
  stages: { stage: number; threshold: string; items: readonly RewardItem[] }[];
  ranks: { from: number; to: number; items: readonly RewardItem[] }[];
}

export type CatalogLookup = (version: number) => ClientCatalog | undefined;

export interface ContentIssue {
  /** Rule ID from the tables below, for example "C2". */
  rule: string;
  part: ContentKind;
  /** JSON path inside that document, for example "cast.support". */
  path: string;
  message: string;
}

export function contentRefs({ skin, balance, rewardPack }: EventContentRefs): EventContentRefs {
  return { skin, balance, rewardPack };
}
