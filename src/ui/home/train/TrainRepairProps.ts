import { Container, Sprite } from 'pixi.js';
import type { HudKit } from '../../HudKit';
import { storySprite } from './TrainStoryArt';

const clamp = (value: number) => Math.max(0, Math.min(1, value));
const ease = (value: number) => { const n = clamp(value); return n * n * (3 - 2 * n); };

/** The broken shell, replacement panel and fasteners remain separate physical pieces. */
export class TrainEngineRepair {
  readonly root = new Container({ label: 'Repairable locomotive', eventMode: 'none' });
  private readonly fixed: Sprite;
  private readonly lit: Sprite;
  private readonly broken: Sprite;
  private readonly panel: Sprite;
  private readonly bolts: Container[] = [];
  private readonly boltTargets = [[17, -93], [57, -107], [59, -88], [17, -71]] as const;
  phase = 'broken';

  constructor(kit: HudKit) {
    this.root.position.set(257, 220);
    this.fixed = storySprite(this.root, kit, 'train-engine', 160);
    this.lit = storySprite(this.root, kit, 'train-engine-lit', 160);
    this.broken = storySprite(this.root, kit, 'train-engine-broken', 160);
    this.panel = storySprite(this.root, kit, 'train-engine-panel', 54, 37, -90, .5);
    for (let i = 0; i < this.boltTargets.length; i++) {
      const bolt = this.root.addChild(new Container({ eventMode: 'none' }));
      const head = storySprite(bolt, kit, 'city-map-stop', 4.6, 0, 0, .5);
      head.tint = 0xb5b3a9;
      const slot = storySprite(bolt, kit, 'line', 2.6, 0, 0, .5);
      slot.height = .9; slot.tint = 0x665f54;
      this.bolts.push(bolt);
    }
  }

  update(completed: number, quest: number, time: number) {
    const repairing = quest === 1;
    const restored = completed >= 1 || repairing && time >= 5.6;
    const reveal = completed >= 1 ? 1 : repairing ? ease((time - 5.2) / .4) : 0;
    const lights = completed >= 1 ? 1 : repairing ? ease((time - 5.8) / .75) : 0;
    this.fixed.alpha = reveal; this.broken.alpha = 1 - reveal;
    this.lit.alpha = lights; this.lit.visible = lights > 0;
    this.fixed.visible = reveal > 0 && lights < 1; this.broken.visible = reveal < 1;
    this.panel.visible = repairing && time >= 1.1 && time < 5.8;
    const fit = ease((time - 1.1) / 1.9);
    this.panel.position.set(100 - fit * 63, 2 - fit * 92 - Math.sin(fit * Math.PI) * 20);
    this.panel.rotation = -.3 * (1 - fit);
    this.panel.alpha = 1 - ease((time - 5.5) / .3);
    for (let i = 0; i < this.bolts.length; i++) {
      const bolt = this.bolts[i], target = this.boltTargets[i];
      const start = 3.05 + i * .45, arrive = ease((time - start) / .45);
      const tighten = ease((time - start - .45) / .35);
      bolt.visible = repairing && time >= start && time < 5.8;
      bolt.position.set(target[0] + (1 - arrive) * 40, target[1] + (1 - arrive) * 35);
      bolt.scale.set(1 + (1 - arrive) * .7);
      bolt.rotation = tighten * Math.PI * 4;
      bolt.alpha = 1 - ease((time - 5.5) / .3);
    }
    const ignition = repairing ? ease((time - 5.5) / .4) * (1 - ease((time - 6.8) / .8)) : 0;
    this.root.rotation = Math.sin(time * 31) * .0035 * ignition;
    this.phase = restored ? 'running' : !repairing ? 'broken' : time < 1.1 ? 'inspection'
      : time < 3.05 ? 'fitting-panel' : time < 5.2 ? 'tightening-bolts' : 'ignition';
  }
}

/** A mounted receiver with a real hinged aerial, tuning dial and travelling signal waves. */
export class TrainRadioRepair {
  readonly root = new Container({ label: 'Working train radio', eventMode: 'none' });
  private readonly box: Sprite;
  private readonly aerial = new Container({ eventMode: 'none' });
  private readonly tip: Sprite;
  private readonly innerRod: Sprite;
  private readonly dial = new Container({ eventMode: 'none' });
  private readonly lamps: Sprite[] = [];
  private readonly waves: Sprite[][] = [];
  phase = 'offline';

  constructor(kit: HudKit) {
    this.root.position.set(229, 112);
    this.box = storySprite(this.root, kit, 'train-radio-module', 38);
    this.root.addChild(this.aerial);
    this.aerial.position.set(-9, -18);
    const outer = storySprite(this.aerial, kit, 'line', 2.8);
    outer.height = 14; outer.tint = 0xa4a5a0;
    this.innerRod = storySprite(this.aerial, kit, 'line', 1.7, 0, -12);
    this.innerRod.tint = 0xd8dad3;
    this.tip = storySprite(this.aerial, kit, 'city-map-stop', 3.5, 0, -26, .5);
    this.tip.tint = 0xffa21d;
    this.root.addChild(this.dial);
    this.dial.position.set(2.3, -10.7);
    const knob = storySprite(this.dial, kit, 'city-map-stop', 7.6, 0, 0, .5);
    knob.tint = 0xf2e4cf;
    const needle = storySprite(this.dial, kit, 'line', 1.3, 0, -1.2, .5);
    needle.height = 3; needle.tint = 0x7a654b;
    const meter = storySprite(this.root, kit, 'line', 12.8, .6, -17, .5);
    meter.height = 3.7; meter.rotation = .09; meter.tint = 0x353b38;
    for (let i = 0; i < 7; i++) {
      const lamp = storySprite(this.root, kit, 'line', .9, -3.3 + i * 1.28, -16.3 + i * .1);
      lamp.height = 1 + i * .24; this.lamps.push(lamp);
    }
    for (let wave = 0; wave < 3; wave++) {
      const segments: Sprite[] = [];
      for (let i = 0; i < 18; i++) {
        const segment = storySprite(this.root, kit, 'line', 2, 0, 0, .5);
        segment.tint = 0xf2a42d; segments.push(segment);
      }
      this.waves.push(segments);
    }
  }

  update(clock: number, completed: number, quest: number, time: number) {
    const repairing = quest === 2, ready = completed >= 2 || repairing && time >= 5.5;
    const raised = completed >= 2 ? 1 : repairing ? ease((time - .7) / 2) : 0;
    this.box.tint = ready ? 0xffffff : 0xc5b29d;
    this.aerial.rotation = -1.12 * (1 - raised) + .07 * raised;
    const extension = completed >= 2 ? 1 : repairing ? ease((time - 1.6) / 1.4) : 0;
    this.innerRod.height = 3 + 11 * extension;
    this.tip.y = -15 - 11 * extension;
    const tuning = repairing ? clamp((time - 2.8) / 2.7) : ready ? 1 : 0;
    this.dial.rotation = ready ? .35 : -.9 + Math.sin(tuning * Math.PI * 4) * (1 - tuning) * 2.1;
    for (let i = 0; i < this.lamps.length; i++) {
      const lit = ready || repairing && time > 3 && i <= Math.floor((Math.sin(time * 6) + 1) * 2.5);
      this.lamps[i].tint = lit ? 0xf6c75a : 0x4d4b42;
      this.lamps[i].alpha = lit ? 1 : .7;
    }
    for (let wave = 0; wave < this.waves.length; wave++) {
      const age = ((ready ? clock : 0) * .5 + wave / 3) % 1;
      const radius = 8 + age * 38;
      for (let i = 0; i < this.waves[wave].length; i++) {
        const segment = this.waves[wave][i], angle = Math.PI * 1.12 + i / 17 * Math.PI * .76;
        segment.position.set(-7 + Math.cos(angle) * radius, -45 + Math.sin(angle) * radius * .65);
        segment.rotation = Math.atan2(.65 * Math.cos(angle), -Math.sin(angle));
        segment.width = radius * .15; segment.height = 1.3;
        segment.alpha = ready ? (1 - age) * .45 : 0;
      }
    }
    this.phase = ready ? 'signal-locked' : !repairing ? 'offline' : time < 2.8 ? 'raising-aerial' : 'tuning';
  }
}
