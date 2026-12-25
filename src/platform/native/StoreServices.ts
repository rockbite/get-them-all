import { registerPlugin } from '@capacitor/core';
import { nativePlatform } from './NativePlatform';

type GameProvider = 'play_games' | 'game_center';
const games = registerPlugin<{
  status(): Promise<{ provider: GameProvider; available: boolean; authenticated: boolean }>;
  proof(options: { interactive: true }): Promise<{ provider: GameProvider; proof: unknown }>;
}>('RockbitePlayerIdentity');
const review = registerPlugin<{ requestReview(): Promise<void> }>('RockbiteStoreReview');

/** Account and review UI can invoke these after a player action. */
export const nativeStoreServices = {
  async gameIdentity() { return nativePlatform.isNative ? games.status() : null; },
  async signIn() {
    if (!(await this.gameIdentity())?.available) throw Error('Game account unavailable.');
    return games.proof({ interactive: true });
  },
  /** Opens the store's review sheet. Ask players through the Rate Us dialog (`RateUsDialog`, wired by `GameHud.attachRateUs`), not by calling this directly. */
  async requestReview() { if (nativePlatform.isNative) await review.requestReview(); },
};
