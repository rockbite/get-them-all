import { rescueLayout, rescueLayouts } from '../game/minigame/RescueLayout';
import { t } from '../localization';
import type { CheatCommandRegistry } from './CheatCommandRegistry';

export function registerRescueCheats(registry: CheatCommandRegistry, open: (id: number) => void,
  browse?: () => void, feedback?: () => unknown) {
  for (const layout of rescueLayouts) registry.register({
    name: layout.id === 1 ? 'mini' : `mini${layout.id}`,
    aliases: layout.id === 1 ? ['mini1', 'playmini', 'minigame'] : undefined,
    args: layout.id === 1 ? '[id]' : '',
    help: `Play rescue puzzle ${layout.id}; each new attempt costs one Rescue ticket.`,
    execute(args, context) {
      if (args.length > (layout.id === 1 ? 1 : 0) || args.length && !/^\d+$/.test(args[0])) {
        context.print(layout.id === 1 ? `Use mini or mini <id>. Available: ${rescueLayouts.map(level => level.id).join(', ')}.`
          : `Use mini${layout.id} on its own.`, 'error'); return;
      }
      const id = args.length ? Number(args[0]) : layout.id;
      try { rescueLayout(id); }
      catch { context.print(`Unknown rescue puzzle: ${id}`, 'error'); return; }
      open(id);
    },
  });
  if (browse) registry.register({
    name: 'puzzles', args: '', help: `Open the ${rescueLayouts.length}-puzzle playtest browser.`,
    button: { label: t('Puzzle lab') },
    execute(args, context) {
      if (args.length) {
        context.print('Use puzzles on its own.', 'error'); return;
      }
      browse();
    },
  });
  if (feedback) registry.register({
    name: 'puzzlefeedback', args: '', help: `Print local ratings for the ${rescueLayouts.length}-puzzle catalog.`,
    execute(args, context) {
      if (args.length) { context.print('Use puzzlefeedback on its own.', 'error'); return; }
      context.print(JSON.stringify(feedback(), null, 2));
    },
  });
}
