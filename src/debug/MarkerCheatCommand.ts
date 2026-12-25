import type { GameMarkerManager } from '../game-markers/GameMarkerManager';
import type { CheatCommand, CheatCommandContext } from './CheatCommand';

export class MarkerCheatCommand implements CheatCommand {
  readonly name = 'markers';
  readonly args = 'list | inspect <id> | refresh | flag <id> on|off';
  readonly help = 'Inspect upgrade markers and their bound widgets, refresh them, or change a marker flag.';

  constructor(private readonly markers: GameMarkerManager) {}

  execute(args: readonly string[], context: CheatCommandContext) {
    const [command = 'list', id, value] = args;
    if (command === 'refresh') {
      this.markers.requestRefresh();
    } else if (command === 'flag' && id && (value === 'on' || value === 'off')) {
      this.markers.setFlag(id, value === 'on');
    } else if (command === 'list' || (command === 'inspect' && id)) {
      for (const row of this.markers.inspect(command === 'list' ? undefined : id)) {
        context.print(row.id + '  count=' + row.count + '  self=' + row.selfCount + '  widgets=' + row.registrations
          + (row.children.length ? '  children=' + row.children.join(', ') : ''));
      }
    } else context.print('Usage: markers ' + this.args, 'error');
  }
}
