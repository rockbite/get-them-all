import { Crowd } from '../game/Crowd';
import type { CheatCommand, CheatCommandContext } from './CheatCommand';

export class WalkersCheatCommand implements CheatCommand {
  readonly name = 'walkers';
  readonly args = '[on|off|prep|auto|mesh|sprite]';
  readonly help = 'Compare walker rendering: prep prepares walkers and skips drawing them, off skips both. Use auto, mesh, or sprite to select detail.';

  execute(args: readonly string[], context: CheatCommandContext) {
    const [mode] = args;
    if (args.length === 1 && (mode === 'auto' || mode === 'mesh' || mode === 'sprite')) {
      Crowd.detailOverride = mode === 'mesh' ? 'walker' : mode;
      Crowd.renderingEnabled = true;
      context.print(`Walker detail: ${mode}.`);
      return;
    }
    if (args.length > 1 || (mode !== undefined && mode !== 'on' && mode !== 'off' && mode !== 'prep')) {
      context.print('Use walkers [on|off|prep|auto|mesh|sprite].', 'error');
      return;
    }
    Crowd.renderMode = mode ?? (Crowd.renderMode === 'on' ? 'off' : 'on');
    context.print(Crowd.renderMode === 'prep' ? 'Walker preparation on. World crowd draws skipped.' : `Walker rendering ${Crowd.renderMode}.`);
  }
}
