import type { startLteGame } from '../lte/LteGame';
import type { EventGoto } from '../ui/lte/EventUiTypes';
import type { EventHud } from '../ui/lte/EventHud';
import type { CheatCommandRegistry } from './CheatCommandRegistry';
import { eventRankCheat, rankCheatArgs } from './EventRankCheat';
import { previewClock } from './LtePreview';

const destinations = new Set<EventGoto>(['quests','earn-rings','managers','station-cards','shop:boxes','shop:cards',
  'shop:blue-cash','shop:time','shop:gems','trade','leaderboard','stages']);

export function registerLteCommands(registry: CheatCommandRegistry, lte: ReturnType<typeof startLteGame> | undefined,
  setDebugUnlock: (enabled: boolean) => void, closeConsole: () => void) {
  if (!import.meta.env.DEV) return;
  registry.register({
    name: 'rank', args: rankCheatArgs, help: 'Test with 15 temporary opponents. Use rank away 3 to change rank without opening standings.',
    execute(args, context) {
      const mode = lte?.modes.mode;
      if (mode?.kind !== 'event') throw Error('Enter an event to test its leaderboard.');
      const away = args[0] === 'away';
      context.print(eventRankCheat.run(mode.occurrenceId, away ? args.slice(1) : args));
      closeConsole();
      if (!away) (mode.visit.hud as EventHud).goto('leaderboard');
    },
  });
  const usage = 'lte unlock | lock | enter | home | nav <id> | clock <seconds> | end';
  registry.register({
    name:'lte', aliases: ['lt'], args:usage.slice(4), help:'Enter or leave the event, navigate its HUD, or change the preview clock.',
    execute(args, context) {
      const run = async () => {
        const [action,value] = args;
        if (action === 'unlock' || action === 'lock') {
          if (args.length !== 1) throw Error(usage);
          setDebugUnlock(action === 'unlock');
          lte?.presentation.refresh();
          if (action === 'unlock') {
            void lte?.calendar.refresh('enter').catch(() => {});
            context.print('Events unlocked. Tap the event tile. When no event is available, it opens the local preview.');
          } else context.print('Campaign event unlock restored.');
          return;
        }
        if (!lte) throw Error('Event service unavailable. Use lt unlock to preview the event tile.');
        switch (action) {
          case 'enter': {
            if (args.length !== 1) throw Error(usage);
            if (lte.modes.mode.kind === 'event') throw Error('Already in the event.');
            const active = (await lte.calendar.refresh('enter')).active;
            if (!active) throw Error('There is no active occurrence.');
            lte.flow.enter(active.occurrence.id);
            break;
          }
          case 'home':
            if (args.length !== 1) throw Error(usage);
            lte.flow.goHome();
            if (lte.modes.mode.kind === 'event') throw Error('Close the event dialog first.');
            break;
          case 'nav': {
            if (args.length !== 2 || !(destinations.has(value as EventGoto) || /^(station|manager):[^\s:]+$/.test(value)))
              throw Error('Enter a valid event destination.');
            if (lte.modes.mode.kind !== 'event') throw Error('Enter an event first.');
            (lte.modes.mode.visit.hud as EventHud).goto(value as EventGoto);
            break;
          }
          case 'clock':
          case 'end': {
            const clock = previewClock();
            if (!clock) throw Error('Open the development game with ?ltePreview=entry to change event time.');
            if (action === 'end' && args.length === 1) clock.end();
            else if (action === 'clock' && args.length === 2 && Number.isFinite(Number(value))) clock.shift(Number(value));
            else throw Error(usage);
            await lte.calendar.refresh('boundary');
            context.print('Preview server time ' + new Date(lte.calendar.serverNow()).toISOString());
            break;
          }
          default: throw Error(usage);
        }
      };
      void run().catch(error => context.print(error instanceof Error ? error.message : String(error),'error'));
    },
  });
}
