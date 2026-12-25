import type { CompleteLteRuntimeSnapshot } from '../../../vendor/lte-runner/src/runtime';
import type { DoorLevels } from '../../game/economy/types';
import type { GemWallet } from '../../game/session/GemJournal';
import type { BigNumber } from '../../game-data/BigNumber';
import type { EventContent } from '../content/types';
import type { PackageProgress } from '../eventClass/EventGameplay';
import type { BalloonClaims, EventBalloonSave } from './EventBalloon';
import type { EventOffersSave } from './EventOffers';
import type { EventMiniOfferSave } from './EventMiniOffers';
import type { EventVideoSave } from './EventVideoRewards';
import type { TransitSave } from './TransitLedger';

export interface EventEconomySave extends EventVideoSave {
  version: 1;
  doorPassages?: string;
  offers?: EventOffersSave;
  miniOffers?: EventMiniOfferSave;
  packageProgress?: PackageProgress;
  balloon?: EventBalloonSave;
  wheel?: DoorLevels;
  /** One completed manual load per station. Its fare stays in the transit pot until wake. */
  restingLoads?: number[];
  fullManualLoads?: true;
  runner: CompleteLteRuntimeSnapshot;
  transit: TransitSave;
}
export interface EventEconomyDeps {
  content: EventContent;
  otherBalloonClaims?: BalloonClaims;
  saved?: EventEconomySave;
  gems: GemWallet;
  commit(change?: { gems: BigNumber }, payment?: 'ad-ticket' | 'manager-upgrade'): void;
  managerAccountCurrent?(): boolean;
  random?: () => number;
  onTimeForward?(): void;
  canAct?(): boolean;
  testOfferPurchases?: boolean;
  profitMultiplier?(): number;
  nowMs?(): number;
  endsAtMs?(): number;
}
