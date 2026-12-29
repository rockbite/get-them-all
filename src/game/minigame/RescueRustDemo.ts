import type { SceneArt } from '../batch/SceneArt';
import type { SceneSettings } from '../settings';
import { RescueTurnDemo, turnDemoStage, type TurnBeats } from './RescueTurnDemo';

const turnTime = .8;
/** Three quarter turns, each saving a pair, and then a pull that no longer moves the door. */
export const rustBeats: TurnBeats & { readonly tug: number } = { turns: [1.3, 3.1, 4.9], turnTime, walkTime: .8, cheer: 9, tug: 7.2, end: 10,
  stills: [{ from: 0, show: 0 }, { from: 1.3, show: 2.2 }, { from: 3.1, show: 4 }, { from: 4.9, show: 6.6 }, { from: 7.2, show: 10 }] };
const tugTime = 1;

/** One rusty door turns three times and jams where it stops. */
export class RescueRustDemo extends RescueTurnDemo {
  constructor() { super(rustBeats); }

  /** Turns left, counted once a turn is past halfway, as in the game. */
  get remaining() { return rustBeats.turns.filter(at => this.moment < at + turnTime / 2).length; }
  get jammed() { return this.moment >= rustBeats.turns.at(-1)! + turnTime; }

  protected override pose(reduced = false) {
    super.pose(reduced);
    this.press(rustBeats.tug, tugTime);
    const pull = this.moment - rustBeats.tug;
    if (pull > 0 && pull < tugTime) this.angle += .045 * Math.sin(pull * 38) * Math.sin(Math.PI * pull / tugTime);
  }
}

export const rustDemoStage = (art: SceneArt, settings: SceneSettings, demo: RescueRustDemo) => turnDemoStage(art, settings, demo, {
  turns: rustBeats.turns.length,
  pose: wheel => wheel.rust(demo.jammed ? 1 : .55 * (1 - demo.remaining / rustBeats.turns.length)),
});
