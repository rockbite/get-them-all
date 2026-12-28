import type { Container } from 'pixi.js';
import { playSound } from '../audio/GameSound';
import { formatRings } from '../game-data/formatAmount';
import { t } from '../localization';
import type { RescueView } from '../engine/RescueView';
import type { RescueSave } from '../storage/RescueSave';
import type { HudKit } from '../ui/HudKit';
import type { RescueMiniGame } from '../ui/minigame/RescueMiniGame';
import { rescueTimerDelay } from '../game/minigame/RescuePuzzle';
import { rescueLayouts, rescueMaximumReward } from '../game/minigame/RescueLayout';
import { attachRescueConsole } from './attachRescueConsole';
import solutions from '../../tools/puzzles/solutions.json';
import { BigNumber } from '../game-data/BigNumber';

interface DebugOptions {
  host: HTMLElement; stage: Container; kit: HudKit; mini: RescueMiniGame;
  view: RescueView; progress: RescueSave;
  openLevel(id: number): void;
  inspectMap(): unknown;
  inspectBuild(): unknown;
  showBuild(): void;
  parkPopulation(count: number | null): void;
  parkFocus(id: number): void;
  parkStep(seconds: number): void;
  homeTab(): 'build' | 'rescue';
  buildParkPart(): { title: string; part: number; total: number };
  reset(): void;
}

/** Dev-only acceptance playback uses the original real simulation and stored turn sequences. */
export function attachRescueDebug(options: DebugOptions) {
  const { host, stage, kit, mini, view, progress } = options;
  const stats = () => ({ ...view.renderer.info.render, walkers: mini.active ? mini.currentPuzzle.actors.length : 0 });
  const solve = () => {
    if (!mini.active || mini.currentScreen !== 'playing') throw Error('Open a puzzle before playback.');
    const puzzle = mini.currentPuzzle;
    const solution = solutions.find(row => row.id === puzzle.layout.id);
    if (!solution) throw Error('No recorded solution for this puzzle.');
    const dt = 1 / 60;
    const settle = Math.min(6, solution.settleSeconds);
    const wait = (seconds = settle) => { for (let i = 0; i < seconds / dt && !puzzle.lost; i++) puzzle.update(dt); };
    // The timers would start by themselves after this delay.
    wait(Math.min(settle, rescueTimerDelay));
    for (const [wheel, direction] of solution.solution) {
      if (puzzle.finished || puzzle.lost) break;
      const target = puzzle.wheels[wheel].angle + direction * Math.PI / 2;
      if (!puzzle.beginDrag(wheel)) break;
      for (let i = 0; i < 240 && Math.abs(target - puzzle.wheels[wheel].angle) > 1e-8 && !puzzle.lost; i++) {
        const travel = Math.sign(target - puzzle.wheels[wheel].angle) * Math.min(1.2 * dt, Math.abs(target - puzzle.wheels[wheel].angle));
        puzzle.drag(travel * puzzle.crank.gearRatio, dt); puzzle.update(dt);
      }
      puzzle.endDrag(); wait();
    }
    wait(); mini.update(1 / 60);
    return { id: puzzle.layout.id, rescued: puzzle.rescued, lost: puzzle.lost, total: puzzle.survivors.length };
  };
  const debug = attachRescueConsole(host, options.reset, stats, registry => {
    registry.register({ name: 'gems', args: '', help: 'Add 50 gems to the saved balance.',
      button: { label: `${t('Add gems')} +50` }, execute(args, context) {
        if (args.length) throw Error('Use gems without arguments to add 50 gems.');
        progress.addDebugGems();
        playSound('gemCollect');
        context.print(`Added 50 gems. Balance: ${formatRings(progress.gems)} gems.`);
      } });
    registry.register({ name: 'puzzle', args: `<1-${rescueLayouts.length}>`, help: 'Open an unlocked Rescue puzzle.', execute(args) {
      const id = Number(args[0]);
      if (!Number.isInteger(id) || id < 1 || id > rescueLayouts.length) throw Error(`Use puzzle 1 through ${rescueLayouts.length}.`);
      if (progress.status(id) === 'locked') throw Error('Complete the previous puzzle first.');
      debug.close(); options.openLevel(id);
    } });
    registry.register({ name: 'try', args: `<1-${rescueLayouts.length}>`, help: 'Play any Rescue puzzle, locked or not. Saves nothing.', execute(args) {
      const id = Number(args[0]);
      if (args.length !== 1 || !Number.isInteger(id) || id < 1 || id > rescueLayouts.length)
        throw Error(`Use try 1 through ${rescueLayouts.length}.`);
      debug.close(); mini.open(id, undefined, undefined, true);
    } });
    registry.register({ name: 'reset-wooden-door', args: '', help: 'Show the wooden door introduction again. Keeps levels and gems.',
      button: { label: 'Reset wooden door' }, execute(args, context) {
        if (args.length) throw Error('Use reset-wooden-door on its own.');
        progress.resetWoodenDoorIntro();
        context.print('The wooden door introduction plays the next time you open level 11.');
      } });
    registry.register({ name: 'reset-vip', args: '', help: 'Show the VIP introduction again. Keeps levels and gems.',
      button: { label: 'Reset VIP' }, execute(args, context) {
        if (args.length) throw Error('Use reset-vip on its own.');
        progress.resetVipIntro();
        context.print('The VIP introduction plays the next time you open a VIP level, such as level 21.');
      } });
    registry.register({ name: 'win', args: '', help: 'Complete the current stage: the open puzzle, the next puzzle on the Rescue map, or the next attraction part in the park (free).',
      button: { label: 'Win stage' }, execute(args, context) {
        if (args.length) throw Error('Use win without arguments.');
        if (mini.active) {
          const id = mini.currentPuzzle.layout.id;
          mini.debugWin();
          context.print(`Puzzle ${id} won.`);
        } else if (options.homeTab() === 'rescue') {
          const level = rescueLayouts.find(layout => progress.status(layout.id) === 'available');
          if (!level) throw Error('Every puzzle is already complete.');
          progress.settle(level.id, rescueMaximumReward(level), true);
          context.print(`Puzzle ${level.id} won.`);
        } else {
          const built = options.buildParkPart();
          context.print(`${built.title}: part ${built.part} of ${built.total} built.`);
        }
        debug.close();
      } });
    registry.register({ name: 'solve', args: '', help: 'Replay the stored solution through the real puzzle simulation.', execute(_args, context) {
      debug.close(); context.print(JSON.stringify(solve()));
    } });
    registry.register({ name: 'progress', args: '', help: 'Show saved level states and gems.', execute(_args, context) {
      context.print(rescueLayouts.map(level => `${level.id}: ${progress.status(level.id)}`).join('\n'));
      context.print(`Gems: ${progress.gems.toSaveString()}`);
      context.print(`Park: ${progress.parkUnlocked.length}/7 attractions; ${progress.parkPopulation} visitors; ${progress.happiness.toSaveString()} Happiness`);
    } });
    registry.register({ name: 'happiness', args: '[amount]', help: 'Add development Happiness (default 500).',
      button: { label: 'Happiness +500' }, execute(args, context) {
        const value = args[0] ?? '500';
        if (!/^[1-9]\d{0,7}$/.test(value) || args.length > 1) throw Error('Use happiness [positive amount].');
        progress.addDebugHappiness(new BigNumber(value));
        context.print('Happiness: ' + progress.happiness.toSaveString());
      } });
    registry.register({ name: 'park-population', args: '<count|reset>', help: 'Temporary visitors for load testing; reload restores rescued population.',
      execute(args, context) {
        const count = args[0] === 'reset' ? null : Number(args[0]);
        if (args.length !== 1) throw Error('Use park-population <count|reset>.');
        options.parkPopulation(count); context.print('Park population override: ' + (count ?? 'reset'));
      } });
    registry.register({ name: 'park-step', args: '<seconds>', help: 'Advance real park simulation for visual tests; never turns the gate.', execute(args) {
      if (args.length !== 1) throw Error('Use park-step <seconds>.');
      options.parkStep(Number(args[0]));
    } });
    registry.register({ name: 'park-focus', args: '<0-7>', help: 'Move the park camera; 0 returns to the gate.', execute(args) {
      const id = Number(args[0]);
      if (args.length !== 1 || !Number.isInteger(id) || id < 0 || id > 7) throw Error('Use park-focus <0-7>.');
      debug.close(); options.showBuild(); options.parkFocus(id);
    } });
    registry.register({ name: 'build', args: '', help: 'Open the Build park and show its saved state.', execute(_args, context) {
      debug.close(); options.showBuild(); context.print(JSON.stringify(options.inspectBuild()));
    } });
  }, stage, kit);
  const snapshot = () => {
    const labels: string[] = [];
    const visit = (node: Container) => {
      if (!node.visible || node.alpha === 0) return;
      if ('text' in node && typeof node.text === 'string' && node.text) labels.push(node.text);
      for (const child of node.children) visit(child);
    };
    visit(stage);
    const puzzle = mini.currentPuzzle;
    return { active: mini.active, screen: mini.currentScreen, level: puzzle.layout.id,
      rescued: puzzle.rescued, lost: puzzle.lost, total: puzzle.survivors.length,
      moves: puzzle.moveCount, angles: puzzle.wheels.map(wheel => wheel.angle),
      levels: rescueLayouts.map(level => ({ id: level.id, status: progress.status(level.id) })),
      gems: progress.gems.toSaveString(), labels, stats: stats(), map: options.inspectMap(), build: options.inspectBuild(),
      buffer: { width: view.renderer.domElement.width, height: view.renderer.domElement.height },
    };
  };
  const scope = window as Window & { __GET_THEM_OUT__?: { snapshot: typeof snapshot; solve: typeof solve } };
  scope.__GET_THEM_OUT__ = { snapshot, solve };
  return { get open() { return debug.open; }, frame: debug.frame,
    destroy() { delete scope.__GET_THEM_OUT__; debug.destroy(); } };
}
