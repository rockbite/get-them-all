import type { GameSession } from '../../game/GameSession';
import type { CheatCommandRegistry } from '../../debug/CheatCommandRegistry';

export function registerEarlyGameCheat(registry: CheatCommandRegistry, game: GameSession) {
  registry.register({
    name: 'earlygame', args: '[on|off]', help: 'Inspect or set the saved combined Hayk and early wheel treatment, then reload.',
    execute(args, context) {
      if (!args.length) {
        context.print(`Combined early game ${game.data.earlyGameEnabled ? 'on' : 'off'}.`);
        return;
      }
      const [mode] = args;
      if (args.length !== 1 || (mode !== 'on' && mode !== 'off')) {
        context.print('Use earlygame on or earlygame off.', 'error');
        return;
      }
      if (game.suspended) { context.print('Go Home first.', 'error'); return; }
      const previous = game.data.earlyGameEnabled;
      game.data.earlyGameEnabled = mode === 'on';
      try { game.savePlayerData(); }
      catch (error) { game.data.earlyGameEnabled = previous; throw error; }
      window.location.reload();
    },
  });
}
