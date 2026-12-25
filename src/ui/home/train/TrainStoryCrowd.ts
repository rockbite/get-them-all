import { Container, Mesh, MeshGeometry, Rectangle, Sprite, Texture } from 'pixi.js';
import type { HudKit } from '../../HudKit';

export interface TrainCrowdState {
  clock: number;
  route: number;
  completed: number;
  questId: number;
  questTime: number;
  coachProgress: number;
  celebration?: number;
}

const clamp = (value: number) => Math.max(0, Math.min(1, value));
const smooth = (value: number) => { const n = clamp(value); return n * n * (3 - 2 * n); };
const coachWidth = 147;
const figureWidth = 20;
const boardingDuration = 1.8;
const waitingX = [158, 184, 209, 285] as const;
const waitingY = [351, 337, 316, 239] as const;
// The same three passengers occupy the back, middle and front benches, in that order.
const seatU = [.67, .425, .23] as const;
const seatV = [.247, .438, .57] as const;

interface FigureParts { upper: Texture; leftLeg: Texture; rightLeg: Texture; sourceHeight: number; sourceWidth: number; }

/** A retained cutout rig: each stride swings and lifts both feet independently. */
class WalkingFigure {
  readonly root = new Container({ eventMode: 'none' });
  private readonly body = this.root.addChild(new Container({ eventMode: 'none' }));
  private readonly upper: Sprite;
  private readonly leftLeg: Sprite;
  private readonly rightLeg: Sprite;
  private readonly hipY: number;
  private readonly upperY: number;

  constructor(parts: FigureParts) {
    const scale = figureWidth / parts.sourceWidth;
    const height = parts.sourceHeight * scale;
    this.hipY = -.235 * height;
    this.upperY = -.205 * height;
    this.leftLeg = this.body.addChild(new Sprite({ texture: parts.leftLeg, eventMode: 'none' }));
    this.rightLeg = this.body.addChild(new Sprite({ texture: parts.rightLeg, eventMode: 'none' }));
    this.upper = this.body.addChild(new Sprite({ texture: parts.upper, eventMode: 'none' }));
    this.leftLeg.anchor.set(.5, 0); this.rightLeg.anchor.set(.5, 0); this.upper.anchor.set(.5, 1);
    this.leftLeg.scale.set(scale); this.rightLeg.scale.set(scale); this.upper.scale.set(scale);
    this.leftLeg.x = (.1 + .41 / 2 - .5) * figureWidth;
    this.rightLeg.x = (.48 + .42 / 2 - .5) * figureWidth;
    this.pose(0, 0, 1, 0, 0);
  }

  pose(phase: number, walking: number, facing: number, anticipation: number, hop: number) {
    const swing = Math.sin(phase) * walking;
    const lift = Math.abs(Math.sin(phase)) * walking;
    this.body.scale.set(facing * (1 + anticipation * .06), 1 - anticipation * .075);
    this.body.y = -lift * .9 - hop;
    this.leftLeg.rotation = swing * .2;
    this.rightLeg.rotation = -swing * .2;
    this.leftLeg.y = this.hipY - Math.max(0, swing) * 1.8;
    this.rightLeg.y = this.hipY - Math.max(0, -swing) * 1.8;
    this.upper.y = this.upperY;
    this.upper.x = Math.sin(phase * .5) * walking * .35;
    this.upper.rotation = swing * .025 - anticipation * .08;
  }
}

/** Story extras are independent of rescued counts, rewards and quest requirements. */
export class TrainStoryCrowd {
  readonly root = new Container({ label: 'Walking train characters', eventMode: 'none' });
  readonly seatedRoot = new Container({ label: 'Carriage passengers', eventMode: 'none' });
  private readonly ground: WalkingFigure[] = [];
  private readonly boarding: WalkingFigure[] = [];
  private readonly seated: Sprite[] = [];
  private readonly startX = [0, 0, 0];
  private readonly startY = [0, 0, 0];
  private readonly seatX: number[] = [];
  private readonly seatY: number[] = [];
  private readonly coachHeight: number;
  private coachX = 135;
  private coachY = 319;
  private coachScaleX = 1;
  private coachScaleY = 1;
  private lastQuest = 0;

  constructor(kit: HudKit) {
    const person = kit.texture('train-person');
    const upper = this.crop(person, 0, 0, 1, .795);
    const leftLeg = this.crop(person, .1, .765, .41, .235);
    const rightLeg = this.crop(person, .48, .765, .42, .235);
    const parts = { upper, leftLeg, rightLeg, sourceHeight: person.height, sourceWidth: person.width };
    const coach = kit.texture('train-coach-empty');
    this.coachHeight = coachWidth * coach.height / coach.width;
    const sitting = kit.texture('train-person-seated');
    for (let index = 0; index < 4; index++) {
      const figure = new WalkingFigure(parts);
      figure.root.position.set(waitingX[index], waitingY[index]);
      this.root.addChild(figure.root); this.ground.push(figure);
      if (index === 3) continue;
      this.startX[index] = waitingX[index]; this.startY[index] = waitingY[index];
      this.seatX.push((seatU[index] - .5) * coachWidth);
      this.seatY.push((seatV[index] - 1) * this.coachHeight);
      const climbing = new WalkingFigure(parts);
      this.seatedRoot.addChild(climbing.root); this.boarding.push(climbing);
      const passenger = this.seatedRoot.addChild(new Sprite({ texture: sitting, eventMode: 'none' }));
      passenger.anchor.set(.5, .69);
      passenger.scale.set(18 / sitting.width);
      this.seated.push(passenger);
    }
    this.seatedRoot.addChild(this.frontWall(coach));
    // These are frame views of the shared atlas, never separately owned GPU sources.
    this.root.once('destroyed', () => { upper.destroy(false); leftLeg.destroy(false); rightLeg.destroy(false); });
  }

  setCoachPose(x: number, y: number, scaleX = 1, scaleY = 1) {
    this.coachX = x; this.coachY = y;
    this.coachScaleX = scaleX; this.coachScaleY = scaleY;
    this.seatedRoot.position.set(x, y);
    this.seatedRoot.scale.set(scaleX, scaleY);
  }

  update(state: TrainCrowdState) {
    const isBoarding = state.questId === 3;
    if (isBoarding && this.lastQuest !== 3) {
      for (let index = 0; index < 3; index++) {
        this.startX[index] = this.ground[index].root.x;
        this.startY[index] = this.ground[index].root.y;
      }
    }
    this.lastQuest = state.questId;
    // The foreground copy is needed only once someone enters the coach. Keeping it hidden
    // during restoration also preserves the base coach's temporary tint and rotation.
    this.seatedRoot.visible = state.coachProgress > .05 &&
      (state.completed >= 3 || isBoarding && state.questTime >= 4.15);
    for (let index = 0; index < 3; index++) {
      if (isBoarding) this.boardPassenger(index, state.questTime - 3 - index * 1.3, state.clock, state.celebration ?? 0);
      else if (state.completed >= 3) this.setSeated(index, state.clock, state.celebration ?? 0);
      else this.waitForTrain(index, state);
    }
    this.updateMechanic(state);
  }

  private waitForTrain(index: number, state: TrainCrowdState) {
    this.boarding[index].root.visible = false;
    this.seated[index].visible = false;
    const figure = this.ground[index];
    figure.root.visible = true;
    figure.root.alpha = 1;
    const cycle = (state.clock + index * 1.35) % 8;
    const outward = cycle < 4;
    const progress = clamp((cycle % 4) / 2.5);
    const walking = progress < 1 ? 6 * progress * (1 - progress) : 0;
    const distance = (outward ? smooth(progress) : 1 - smooth(progress)) * 14;
    figure.root.position.set(waitingX[index] + distance, waitingY[index] - distance * .32);
    const cue = state.questId === 1 ? 5.65 : state.questId === 2 ? 5.45 : -100;
    const reaction = clamp((state.questTime - cue - index * .1) / .7);
    const hop = Math.sin(reaction * Math.PI) * 4;
    figure.pose(state.clock * 11 + index * 1.4, walking, outward ? 1 : -1, hop / 6, hop);
  }

  private boardPassenger(index: number, elapsed: number, clock: number, celebration = 0) {
    if (elapsed >= boardingDuration) { this.setSeated(index, clock, celebration); return; }
    const outside = this.ground[index], inside = this.boarding[index], passenger = this.seated[index];
    const walk = smooth((elapsed - .15) / .7);
    const climb = smooth((elapsed - .85) / .3);
    const stepX = this.coachX - 43 * this.coachScaleX;
    const stepY = this.coachY - 12 * this.coachScaleY;
    const doorX = this.coachX - 40 * this.coachScaleX;
    const doorY = this.coachY - 49 * this.coachScaleY;
    outside.root.visible = elapsed < 1.15;
    outside.root.alpha = 1;
    outside.root.position.set(this.startX[index] + (stepX - this.startX[index]) * walk + (doorX - stepX) * climb,
      this.startY[index] + (stepY - this.startY[index]) * walk + (doorY - stepY) * climb);
    const moving = elapsed >= .15 && elapsed < 1.15 ? 1 : 0;
    const preparation = elapsed >= 0 && elapsed < .15 ? Math.sin(elapsed / .15 * Math.PI) : 0;
    const cheer = elapsed < .15 ? Math.max(0, Math.sin(clock * 8 + index * 1.4)) * celebration : 0;
    outside.pose(elapsed * 13, moving, -1, preparation + cheer * .5, Math.sin(climb * Math.PI) * 3 + cheer * 4);
    inside.root.visible = elapsed >= 1.15;
    const cross = smooth((elapsed - 1.15) / .45);
    const settle = smooth((elapsed - 1.6) / .2);
    inside.root.alpha = 1 - settle;
    inside.root.position.set(-40 + (this.seatX[index] + 40) * cross,
      -49 + (this.seatY[index] + 12 + 49) * cross);
    inside.pose(elapsed * 14, 1 - settle, 1, settle, 0);
    passenger.visible = elapsed >= 1.6;
    passenger.alpha = settle;
    passenger.position.set(this.seatX[index], this.seatY[index] + Math.sin(settle * Math.PI) * 1.4);
    passenger.rotation = (1 - settle) * -.04;
  }

  private setSeated(index: number, clock: number, celebration: number) {
    this.ground[index].root.visible = false;
    this.boarding[index].root.visible = false;
    const passenger = this.seated[index];
    passenger.visible = true; passenger.alpha = 1;
    const cheer = Math.max(0, Math.sin(clock * 7 + index * 1.4)) * celebration;
    passenger.position.set(this.seatX[index], this.seatY[index] + Math.sin(clock * 1.8 + index) * .22 - cheer * 1.5);
    passenger.rotation = cheer * (index % 2 ? -.045 : .045);
  }

  private updateMechanic(state: TrainCrowdState) {
    const figure = this.ground[3];
    const stop = state.route < 1.5 ? 0 : 3;
    const offset = stop - state.route;
    figure.root.alpha = clamp(1 - Math.abs(offset) * 1.35);
    figure.root.visible = figure.root.alpha > 0;
    const cycle = (state.clock + 2) % 9;
    const outward = cycle < 4.5;
    const progress = clamp((cycle % 4.5) / 3);
    const walk = progress < 1 ? 6 * progress * (1 - progress) : 0;
    const distance = (outward ? smooth(progress) : 1 - smooth(progress)) * 19;
    // At the destination, walk beside the foot of the station stairs instead of
    // reusing the locomotive's higher working position over the station roof.
    const baseX = stop === 3 ? 268 : waitingX[3];
    const baseY = stop === 3 ? 354 : waitingY[3];
    figure.root.position.set(baseX + distance + offset * 171,
      baseY - distance * .45 - offset * 108);
    const celebration = state.celebration ?? 0;
    const cue = state.questId === 1 ? 5.65 : state.questId === 2 ? 5.45 : -100;
    const reaction = Math.sin(clamp((state.questTime - cue) / .8) * Math.PI);
    const hop = Math.max(0, Math.sin(state.clock * 8)) * celebration * 4 + reaction * 4;
    figure.pose(state.clock * 11, walk, outward ? 1 : -1, celebration * .5 + reaction * .5, hop);
  }

  private crop(texture: Texture, x: number, y: number, width: number, height: number) {
    return new Texture({ source: texture.source, frame: new Rectangle(texture.frame.x + texture.width * x,
      texture.frame.y + texture.height * y, texture.width * width, texture.height * height) });
  }

  /**
   * Nine static vertices repaint the coach's near wall over passengers using its own atlas.
   * This batchable mesh gives correct seating depth without a mask, filter or render target.
   */
  private frontWall(texture: Texture) {
    const polygon = [.04, .572, .12, .662, .31, .714, .384, .712, .91, .252, 1, .252, 1, 1, 0, 1, 0, .572];
    const positions = new Float32Array(polygon.length);
    for (let index = 0; index < polygon.length; index += 2) {
      positions[index] = (polygon[index] - .5) * coachWidth;
      positions[index + 1] = (polygon[index + 1] - 1) * this.coachHeight;
    }
    // Ear-clipped once for this concave wall silhouette; all UVs address the same coach frame.
    const indices = new Uint32Array([7, 8, 0, 7, 0, 1, 7, 1, 2, 7, 2, 3, 7, 3, 6, 3, 4, 5, 3, 5, 6]);
    const geometry = new MeshGeometry({ positions, uvs: new Float32Array(polygon), indices });
    const wall = new Mesh({ geometry, texture });
    wall.eventMode = 'none';
    this.seatedRoot.once('destroyed', () => geometry.destroy(true));
    return wall;
  }
}
