import { Container, Sprite } from 'pixi.js';
import type { HudKit } from '../../HudKit';
import { storySprite } from './TrainStoryArt';

const puffBirths = [0, .13, .31, .54, .83, 1.05, 1.39, 1.64, 2.01, 2.35, 2.78, 3.2] as const;
const puffSizes = [1.05, .77, 1.28, .91, 1.13, .82, 1.22, .96, 1.32, .86, 1.07, .93] as const;

/** Retained, bounded atlas particles; all animation uses the game's existing update loop. */
export class TrainStoryEffects {
  readonly root = new Container({ label: 'Train atmosphere', eventMode: 'none' });
  readonly headlight: Sprite;
  private readonly steam: Sprite[] = [];
  private readonly lamps: Sprite[] = [];
  private steamTime = 0;

  constructor(kit: HudKit) {
    this.headlight = storySprite(this.root, kit, 'glow-soft', 108, 328, 143, .5);
    this.headlight.tint = 0xffd86d;
    this.headlight.scale.y *= .42;
    this.headlight.rotation = -.7;
    for (let i = 0; i < 12; i++) {
      const particle = storySprite(this.root, kit, 'train-steam', 16, 0, 0, .5);
      this.steam.push(particle);
    }
    for (let i = 0; i < 4; i++) {
      const lamp = storySprite(this.root, kit, 'glow-soft', 30, 255 + i * 20, 284 - i * 7, .5);
      lamp.tint = 0xffd073;
      this.lamps.push(lamp);
    }
  }

  update(dt: number, powered: number, searchlight: number, station: number, moving: number) {
    this.steamTime = powered > .01 ? this.steamTime + dt : 0;
    this.headlight.alpha = powered * (.3 + searchlight * .4);
    this.headlight.scale.x = (.6 + searchlight * .9) * 108 / this.headlight.texture.width;
    for (let i = 0; i < this.steam.length; i++) {
      const particle = this.steam[i], size = puffSizes[i], birth = puffBirths[i];
      const age = ((this.steamTime - birth) % 3.7) / (2.5 + size * .4);
      particle.visible = powered > .01 && this.steamTime >= birth && age < 1;
      if (!particle.visible) continue;
      const sway = Math.sin(age * 3.2 + i * 1.71) * age * 9;
      particle.position.set(292 - age * (12 + i % 4 * 2 + moving * 23) + sway,
        62 - age * (33 + i % 3 * 6 + moving * 10) - age * age * 12);
      const scale = (6 + age * 32 + Math.sin(age * Math.PI) * 6) * size / particle.texture.width;
      particle.scale.set(scale * (1.06 + i % 3 * .09), scale * (.91 + i % 4 * .04));
      particle.rotation = Math.sin(age * 2.4 + i * 1.3) * .32;
      particle.alpha = powered * Math.pow(1 - age, 1.5) * .5 * (.7 + size * .2);
    }
    for (let i = 0; i < this.lamps.length; i++) {
      this.lamps[i].alpha = Math.max(0, Math.min(1, station * 4 - i)) * .57;
    }
  }
}
