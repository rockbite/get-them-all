import { Container } from 'pixi.js';
import { Vector3, type Camera } from 'three/webgpu';
import type { HudKit } from '../HudKit';
import type { GameLabel } from '../GameLabel';

/** Brief, world-anchored distress calls share the HUD's bitmap font batch. */
export class FloodSignals {
  readonly root = new Container({eventMode:'none'});
  private readonly signals: { label: GameLabel; x: number; z: number; age: number }[] = [];
  private readonly point = new Vector3();
  constructor(private kit: HudKit, private camera: Camera) {}

  show(x: number, z: number, text: string) {
    let signal = this.signals.find(s => !s.label.visible);
    if (!signal) {
      signal = {label:this.kit.label(this.root,text,0,0,14,0xfff3d5,'shadow',.5),x,z,age:0};
      this.signals.push(signal);
    }
    signal.x = x; signal.z = z; signal.age = 0;
    signal.label.text = text;
    signal.label.visible = true;
  }

  update(dt: number, height: number) {
    for (const s of this.signals) {
      if (!s.label.visible) continue;
      s.age += dt;
      if (s.age >= 1.2) { s.label.visible = false; continue; }
      const p = this.point.set(s.x,.65,s.z).project(this.camera);
      s.label.position.set((1+p.x)*195, (1-p.y)*height/2-10+18*s.age*s.age);
      s.label.alpha = Math.min(1,(1.2-s.age)/.45);
    }
  }
}
