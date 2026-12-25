import type { CheatCommand, CheatCommandContext } from './CheatCommand';

export class CompleteCheatCommand implements CheatCommand {
  readonly name = 'complete';
  readonly args = '';
  readonly help = 'Preview the completion dialog, jingle and confetti without granting rewards or changing levels.';
  readonly button = { label: 'Complete preview' };
  constructor(private readonly available: () => boolean, private readonly show: () => void) {}

  execute(args: readonly string[], context: CheatCommandContext) {
    if (args.length) { context.print('Use complete.', 'error'); return; }
    if (!this.available()) { context.print('Return to an active campaign level and close its completion dialog first.', 'error'); return; }
    this.show();
  }
}
