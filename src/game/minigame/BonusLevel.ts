import { activeBalance } from '../../game-data/balance/runtime';
import catalog from '../data/minigames.json';
import type { CampaignInventory } from '../session/CampaignInventory';

/** Declining leaves the next unaccepted puzzle available after every eligible campaign finish. */
export function bonusPuzzleAfterLevel(completedLevel: number, accepted: readonly number[]): number | undefined {
  if (!activeBalance().puzzle.enabled || !Number.isSafeInteger(completedLevel) || completedLevel < catalog.bonusStartLevel) return;
  // The final puzzle ends invitations, including older saves with gaps in their played history.
  if (accepted.includes(catalog.rescue[catalog.rescue.length - 1].id)) return;
  return catalog.rescue.find(puzzle => !accepted.includes(puzzle.id))?.id;
}

export class BonusPuzzles {
  constructor(private readonly inventory: CampaignInventory) {}

  afterLevel(completedLevel: number) {
    return bonusPuzzleAfterLevel(completedLevel, this.inventory.data.puzzlesAccepted);
  }

  /** Commit before opening the board or its intro, including zero-reward and interrupted visits. */
  accept(id: number, completedLevel: number) {
    if (id !== this.afterLevel(completedLevel)) return false;
    this.inventory.commitPermanent(data => { data.puzzlesAccepted = [...data.puzzlesAccepted, id]; });
    return true;
  }
}
