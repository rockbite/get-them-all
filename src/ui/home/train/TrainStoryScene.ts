import { Container, Sprite } from 'pixi.js';
import { playSound } from '../../../audio/GameSound';
import type { HudKit } from '../../HudKit';
import { TrainRailBed, TrainStoryScenery, storySprite } from './TrainStoryArt';
import { TrainStoryCrowd } from './TrainStoryCrowd';
import { TrainStoryCamera } from './TrainStoryCamera';
import { TrainEngineRepair, TrainRadioRepair } from './TrainRepairProps';
import { TrainStoryEffects } from './TrainStoryEffects';

interface StoryAnimation { id: number; elapsed: number; duration: number; onDone: () => void; }
const durations = [0, 8.4, 8.2, 9.2, 6, 4, 6.8, 6, 4.2] as const;
const impactBeats: readonly (readonly number[])[] = [[], [3, 3.85, 4.3, 4.75, 5.2], [2.7, 3.5, 4.3], [2.8]];
const reactionBeats = [0, 0, 0, 2.8, 1.6, 2.6, 2.35, 1.6] as const;
const clamp = (x: number) => Math.max(0, Math.min(1, x));
const smooth = (x: number) => { const n = clamp(x); return n * n * (3 - 2 * n); };
const stopFor = (completed: number) => completed < 4 ? 0 : completed < 6 ? 1 : completed < 7 ? 2 : 3;

/** One persistent, articulated train and scrolling surroundings. Rescue never enters this scene. */
export class TrainStoryScene {
  readonly root = new Container({ label: 'Animated train story' });
  private readonly stage = this.root.addChild(new Container({ label: 'Train diorama' }));
  private readonly rails: TrainRailBed;
  private readonly scenery: TrainStoryScenery;
  private readonly train = new Container({ label: 'Persistent rescue train', eventMode: 'none' });
  private readonly engine: TrainEngineRepair;
  private readonly coach: Sprite;
  private readonly crane: Sprite;
  private readonly radio: TrainRadioRepair;
  private readonly crowd: TrainStoryCrowd;
  private readonly effects: TrainStoryEffects;
  private readonly camera = new TrainStoryCamera(this.stage);
  private readonly sound = new AbortController();
  private animation?: StoryAnimation;
  private completed = 0;
  private pending: number | null = null;
  private clock = 0;
  private distance = 0;
  private travelSpeed = 0;
  private width = 390;
  private height = 390;
  private destroyed = false;
  private readonly crowdState = { clock: 0, route: 0, completed: 0, questId: 0, questTime: 0, coachProgress: 0, celebration: 0 };

  constructor(kit: HudKit) {
    this.rails = new TrainRailBed(kit);
    this.scenery = new TrainStoryScenery(kit);
    this.stage.addChild(this.rails.root, this.scenery.root, this.train);
    this.crane = storySprite(this.train, kit, 'train-crane', 150, 10, 397);
    this.coach = storySprite(this.train, kit, 'train-coach-empty', 147, 135, 319);
    this.crowd = new TrainStoryCrowd(kit);
    this.train.addChild(this.crowd.seatedRoot);
    this.engine = new TrainEngineRepair(kit);
    this.radio = new TrainRadioRepair(kit);
    this.train.addChild(this.engine.root, this.radio.root);
    this.effects = new TrainStoryEffects(kit);
    this.stage.addChild(this.crowd.root, this.effects.root);
    this.layout(390, 390);
    this.paint();
  }

  get busy() { return !!this.animation; }

  layout(width: number, height: number) {
    this.width = width; this.height = height;
    this.camera.layout(width, height);
    this.paint();
  }

  setProgress(completed: number, pending: number | null) {
    if (completed === this.completed && pending === this.pending) return;
    this.completed = completed; this.pending = pending;
    this.paint();
  }

  /** Save ownership remains outside the scene. A completed transaction starts this presentation. */
  animateQuest(id: number, onDone: () => void) {
    if (this.destroyed || this.animation) return false;
    if (!Number.isInteger(id) || id < 1 || id > 8) throw Error('Invalid train quest animation');
    this.animation = { id, elapsed: 0, duration: durations[id], onDone };
    this.paint();
    return true;
  }

  update(dt: number) {
    if (this.destroyed || dt <= 0) return;
    this.clock += dt;
    const animation = this.animation;
    if (animation) {
      const previous = animation.elapsed;
      animation.elapsed = Math.min(animation.duration, animation.elapsed + dt);
      this.playBeats(animation.id, previous, animation.elapsed);
      if (animation.elapsed >= animation.duration) {
        this.completed = Math.max(this.completed, animation.id);
        if (this.pending === animation.id) this.pending = null;
        this.animation = undefined;
        this.paint(dt);
        animation.onDone();
        return;
      }
    }
    this.distance += this.travelSpeed * dt;
    this.paint(dt);
  }

  private playBeats(id: number, previous: number, elapsed: number) {
    const impactTimes = impactBeats[id] ?? impactBeats[0];
    for (const at of impactTimes) if (previous < at && elapsed >= at) playSound('boxSettle', this.sound.signal, id === 2 ? 7 : -3);
    if (id === 2 && previous < 5.5 && elapsed >= 5.5) playSound('slotReady', this.sound.signal);
  }

  private paint(dt = 0) {
    const animation = this.animation, id = animation?.id ?? 0, time = animation?.elapsed ?? 0;
    const before = animation ? id - 1 : this.completed;
    const powered = before >= 1 ? 1 : id === 1 ? smooth((time - 5.6) / 1.1) : 0;
    const coach = before >= 3 ? 1 : id === 3 ? smooth((time - .8) / 2.2) : 0;
    const crane = before >= 5 ? 1 : id === 5 ? smooth(time / 2.6) : 0;
    const bridge = before >= 6 ? 1 : id === 6 ? smooth(time / 2.35) : 0;
    const searchlight = before >= 7 ? 1 : id === 7 ? smooth(time / 1.6) : 0;
    const station = before >= 8 ? 1 : id === 8 ? smooth((time - .35) / 2.3) : 0;
    const switchOpen = before >= 4 ? 1 : id === 4 ? smooth(time / 1.6) : 0;
    let route = stopFor(before), moving = 0;
    if (id === 4 || id === 6 || id === 7) {
      const progress = smooth((time - 2.1) / ((animation?.duration ?? 6) - 2.5));
      route += progress;
      moving = Math.sin(progress * Math.PI);
    }
    this.camera.update(dt, id || this.pending || 0, route, crane, time);
    this.travelSpeed = moving * 70;
    this.rails.update(this.distance);
    this.scenery.place(route, bridge, station, switchOpen, before >= 3);
    this.train.y = powered * Math.sin(this.clock * (moving > .01 ? 18 : 4)) * (.25 + moving * .7);
    this.engine.update(before, id, time);
    this.radio.update(this.clock, before, id, time);
    this.coach.position.set(127 + coach * 8, 327 - coach * 8);
    this.coach.rotation = -.025 * (1 - coach);
    this.coach.tint = coach >= .9 ? 0xffffff : 0xb8aa9c;
    this.coach.alpha = 1;
    this.crane.visible = crane > 0;
    this.crane.position.set(-15 + crane * 25, 418 - crane * 21 - Math.sin(crane * Math.PI) * 21);
    this.crane.alpha = Math.min(1, crane * 2);
    this.crane.rotation = id === 5 ? Math.sin(crane * Math.PI) * -.05 : 0;
    const celebration = id >= 3 && id <= 7 ? Math.sin(clamp((time - reactionBeats[id]) / .8) * Math.PI)
      : id === 8 ? smooth((time - .5) / .7) * (1 - smooth((time - 2.2) / 1.3)) : 0;
    this.crowd.setCoachPose(this.coach.x, this.coach.y);
    this.crowd.seatedRoot.rotation = this.coach.rotation;
    const crowdState = this.crowdState;
    crowdState.clock = this.clock; crowdState.route = route; crowdState.completed = before;
    crowdState.questId = id; crowdState.questTime = time; crowdState.coachProgress = coach; crowdState.celebration = celebration;
    this.crowd.update(crowdState);
    this.effects.update(dt, powered, searchlight, route > 2.6 ? station : 0, moving);
  }

  inspect() {
    return {
      completed: this.completed, pending: this.pending, activeAnimation: this.animation?.id ?? null,
      animationTime: this.animation?.elapsed ?? 0, busy: this.busy,
      stop: stopFor(this.animation ? this.animation.id - 1 : this.completed),
      travelDistance: this.rails.distance, width: this.width, height: this.height,
      enginePhase: this.engine.phase, radioPhase: this.radio.phase,
      action: null,
    };
  }

  destroy() {
    this.destroyed = true;
    this.animation = undefined;
    this.sound.abort();
    this.root.destroy({ children: true });
  }
}
