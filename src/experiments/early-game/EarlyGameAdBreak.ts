import type { GameSession } from '../../game/GameSession';
import { levels } from '../../game/economy/Balance';
import { offerBalloonPresent } from '../../game/OfferBalloon';
import { AdBreakPolicy, reachedAdBreakMilestone } from '../../platform/ads/AdBreakPolicy';

const fallbackStart = { campaignVenue: 3, stationProgressPercent: 20 };
type Campaign = Pick<GameSession, 'data' | 'run' | 'level' | 'world' | 'interstitialConfig'
  | 'flush' | 'suspended' | 'levelFinished'>;

export function campaignAdBreakPolicy(game: Campaign) {
  return new AdBreakPolicy(game.data.adBreaks, game.flush, () => campaignAdBreakMilestone(game),
    campaignAdBreakConfig(game), !!game.data.earlyGameEnabled);
}

export function campaignAdBreakConfig(game: Pick<Campaign, 'data' | 'interstitialConfig'>) {
  return game.data.earlyGameEnabled
    ? { ...game.interstitialConfig, showImmediatelyAfterPlayWithAds: true }
    : game.interstitialConfig;
}

/** Resolve the unlock independently of ad cooldowns, and retain it across venue changes. */
export function campaignAdBreakMilestone(game: Campaign, now = Date.now()): boolean {
  const { data, run, level } = game;
  const venue = data.location * levels.length + data.levelIndex + 1;
  if (!data.earlyGameEnabled) return reachedAdBreakMilestone(venue,
    run.stationLevels, level.maxStationLevel, game.interstitialConfig.start);
  if (game.suspended || venue < 2) return false;
  if (data.adBreaks.earlyGameUnlocked || data.adBreaks.choiceShown) return true;
  // During the completion screen the save points to the next venue but the run is still the old one.
  if (game.levelFinished) return false;
  const arrival = data.haykBalloonArrival;
  const scavengerGone = venue === 2 && arrival?.location === 0 && arrival.levelIndex === 1 && arrival.shown
    && (!data.balloonOffer || data.balloonOffer.until <= now) && !offerBalloonPresent(game.world.gate);
  if (!scavengerGone && !reachedAdBreakMilestone(venue, run.stationLevels, level.maxStationLevel, fallbackStart)) return false;
  data.adBreaks.earlyGameUnlocked = true;
  try { game.flush(); }
  catch (error) { delete data.adBreaks.earlyGameUnlocked; throw error; }
  return true;
}
