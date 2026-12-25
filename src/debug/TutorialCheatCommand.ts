import { tutorialFeatures } from '../tutorial/FirstVisitTutorial';
import type { TutorialManager } from '../tutorial/TutorialManager';
import type { CheatCommand, CheatCommandContext } from './CheatCommand';

export class TutorialCheatCommand implements CheatCommand {
  readonly name = 'tutorial';
  readonly args = '[reveal <feature> | reset]';
  readonly help = 'List tutorial features and their state, reveal one, or hide them all to replay the flow.';

  constructor(private readonly tutorial: TutorialManager) {}

  execute(args: readonly string[], context: CheatCommandContext) {
    const feature = tutorialFeatures.find(id => id === args[1]);
    if (args.length === 1 && args[0] === 'reset') this.tutorial.reset();
    else if (args.length === 2 && args[0] === 'reveal' && feature) this.tutorial.reveal(feature);
    else if (args.length) {
      context.print('Usage: tutorial [reset | reveal ' + tutorialFeatures.join('|') + ']', 'error');
      return;
    }
    for (const id of tutorialFeatures) {
      context.print(id + (this.tutorial.isShowing(id) ? ' showing' : this.tutorial.isRevealed(id) ? ' dismissed' : ' hidden'));
    }
  }
}
