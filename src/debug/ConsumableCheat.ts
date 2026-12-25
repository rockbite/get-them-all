import type { GameSession } from '../game/GameSession';
import { isConsumableId, maxConsumablesPerReward } from '../game/rewards/RewardItem';
import { uniqueId } from '../platform/UniqueId';
import type { CheatCommandRegistry } from './CheatCommandRegistry';

export function registerConsumableCheat(registry: CheatCommandRegistry, game: GameSession) {
  registry.register({
    name: 'boost', args: '<doubleIncome|fivefoldIncome|superDoor> [store|activate] [count]',
    help: 'Grant a campaign boost charge or start its timer immediately.',
    execute(args, context) {
      const [id, delivery = 'store', rawCount = '1'] = args;
      const count = Number(rawCount);
      if (!isConsumableId(id) || (delivery !== 'store' && delivery !== 'activate') || args.length > 3 ||
          !Number.isSafeInteger(count) || count < 1 || count > maxConsumablesPerReward) {
        context.print('Example: boost superDoor store 2', 'error');
        return;
      }
      game.inventory.grantConsumable('debug:' + uniqueId(), { kind: 'consumable', id, delivery, count });
      context.print(id + ' ×' + count + (delivery === 'store' ? ' stored.' : ' activated.'));
    },
  });
}
