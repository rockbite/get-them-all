import type { GameSession } from '../../game/GameSession';
import type { CheatCommandRegistry } from '../../debug/CheatCommandRegistry';
import { haykBalloonEnabled } from './HaykBalloonExperiment';

export function registerHaykBalloonCheat(registry: CheatCommandRegistry, game: GameSession) {
  registry.register({
    name: 'haykballoon', args: '[on|off|auto]', help: 'Select the Hayk balloon treatment or baseline, then reload. Auto uses remote config.',
    execute(args, context) {
      if (!args.length) {
        if (game.data.earlyGameEnabled) { context.print('Hayk balloon on (combined early game).'); return; }
        context.print(`Hayk balloon ${haykBalloonEnabled(game.data) ? 'on' : 'off'} (${game.data.haykBalloonTestMode ?? 'auto'}).`);
        return;
      }
      const [mode] = args;
      if (args.length !== 1 || (mode !== 'on' && mode !== 'off' && mode !== 'auto')) {
        context.print('Use haykballoon on, haykballoon off, or haykballoon auto.', 'error');
        return;
      }
      if (game.suspended) { context.print('Go Home first.', 'error'); return; }
      if (game.data.earlyGameEnabled) {
        context.print('Use earlygame off before overriding the standalone Hayk balloon.', 'error');
        return;
      }
      const previous = game.data.haykBalloonTestMode;
      game.data.haykBalloonTestMode = mode === 'auto' ? undefined : mode;
      try { game.savePlayerData(); }
      catch (error) { game.data.haykBalloonTestMode = previous; throw error; }
      window.location.reload();
    },
  });
}
