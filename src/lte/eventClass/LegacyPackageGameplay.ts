import type { EventEconomy } from '../economy/EventEconomy';
import type { PackageAction, PackageGameplay } from './PackageGameplay';

type LegacyAction = PackageAction & { rewardedRound?: number; cureCount?: () => number };

/** Catalogs 14–17 published these names and options in immutable behavior modules. */
export function withLegacyPackageGameplay(gameplay: PackageGameplay, economy: EventEconomy): PackageGameplay {
  const skin = economy.content.skin;
  if (skin?.eventClass === 'godzilla-evacuation' && skin.requiresCatalog < 18) {
    // These immutable strike offers predate package-authored reward and video labels.
    return { ...gameplay, offer(action) {
      gameplay.offer(action && { bonusLabel: 'Strike bonus', videoDismissed: 'Finish the video to call it in.', ...action });
    } };
  }
  if (!skin?.outbreak) return gameplay;
  const passengers = gameplay.passengers;
  passengers.setEffects({ contactColor: 0xffff8b, contactMix: .55, contactSeconds: .26,
    releaseColor: 0xd6fff0, releaseSeconds: .72 });
  const state = gameplay.state;
  if (state.active && !economy.packageProgress.granted) state.infected = passengers.restore(state.infected);
  const legacy = {
    ...gameplay,
    infection: {
      onArrival: passengers.onArrival, spread: passengers.divertNearby, clear: passengers.release,
      seed: passengers.divertOne, restoreNext: passengers.restoreNext,
      get count() { return passengers.count; },
      get savedWalkers() { return passengers.available; },
    },
    offer(action?: LegacyAction) {
      if (!action || action.rewardedRound === undefined) return gameplay.offer(action);
      gameplay.offer({
        ...action, instance: action.rewardedRound, header: 'event', hitTestScreen: passengers.hits,
        count: action.cureCount && { value: action.cureCount, singular: 'Cure {count} infected survivor.',
          other: 'Cure {count} infected survivors.', color: 0x25743a, bold: true },
      });
    },
    takeAction() {
      if (!gameplay.takeAction()) return false;
      if (economy.packageAction?.instance !== undefined) passengers.highlightRelease();
      return true;
    },
  };
  return legacy;
}
