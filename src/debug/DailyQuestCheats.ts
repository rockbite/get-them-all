import type { GameSession } from '../game/GameSession';
import { dailyQuestsFlag, remoteConfig } from '../remote-config/RemoteConfig';
import { saveDailyQuests } from '../game/daily-quests/DailyQuestData';
import type { CheatCommandRegistry } from './CheatCommandRegistry';

export function registerDailyQuestCheats(registry: CheatCommandRegistry, game: GameSession) {
  registry.register({ name: 'dailyquests', args: '[enable|reset|complete <slot|all>|reroll]',
    help: 'Turn daily quests on for this session, inspect them, start a new day, complete objectives, or restore the reroll.',
    execute(args, context) {
      const daily = game.dailyQuests;
      const enable = args.length === 1 && args[0] === 'enable';
      if (enable) remoteConfig.setUnassignedFlag(dailyQuestsFlag, true);
      if (!remoteConfig.flag(dailyQuestsFlag, false)) {
        context.print(enable ? 'Daily quests are disabled by your experiment group.' : 'Daily quests are off. Run dailyquests enable to turn them on for this session.', 'error');
        return;
      }
      if (!daily.active) { context.print('Daily quests unlock at campaign level 5. Return to the campaign first.', 'error'); return; }
      if (args.length === 1 && args[0] === 'reset') daily.refresh(Date.now(), true);
      else if (args.length === 1 && args[0] === 'reroll') daily.restoreReroll();
      else if (args.length === 2 && args[0] === 'complete' && (args[1] === 'all' || /^[1-5]$/.test(args[1])))
        daily.complete(args[1] === 'all' ? undefined : Number(args[1]));
      else if (args.length && !enable) { context.print('Use dailyquests [enable|reset|complete <1-5|all>|reroll].', 'error'); return; }
      daily.refresh();
      context.print(JSON.stringify(saveDailyQuests(daily.state), null, 2));
    },
  });
}
