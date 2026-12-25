import type { GameLabel } from './GameLabel';
import { t } from '../localization';
import { Container, type NineSliceSprite, type Sprite } from 'pixi.js';
import { Vector3 } from 'three/webgpu';
import type { GameSession } from '#rules/GameSession';
import { amount } from '#rules/UpgradeCatalog';
import { RingMesh } from './RingMesh';
import { cream, HudKit } from './HudKit';

import { GatePayouts } from './GatePayouts';

export interface CrankHint {
  readonly sprite: Sprite;
  update(dt: number, eligible: boolean): number | undefined;
}

export class GateFeedback {
  readonly root = new Container();
  private readonly hub = new RingMesh('meter', 2.8);
  private readonly plane = new Container();
  private readonly orbit = new RingMesh('dial', 1.3);
  private readonly arc = new RingMesh('dashes', 1.7);
  private arcSqueeze = 0;
  private readonly handle = new RingMesh('handle', 1.25);
  private speedShare = 0;
  private readonly tag = new Container();
  private readonly gearText: GameLabel;
  private readonly tagPanel: NineSliceSprite;
  /** The gear level the ratio text was written for. */
  private gear = -1;
  private ratio = '';
  private readonly payouts: GatePayouts;
  private readonly point = new Vector3();
  private idle = 8;
  private guideTime = 0;
  private guidePurpose: 'admit' | 'rings' = 'admit';
  private readonly reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  private visibility = 0;
  private lastAngle = 0;
  private lastRadius = 0;
  private height = 844;

  constructor(private readonly game: GameSession, kit: HudKit, private readonly gesture?: CrankHint) {
    this.plane.visible = this.handle.visible = this.tag.visible = false;
    this.root.addChild(this.hub, this.plane, this.tag);
    this.plane.addChild(this.orbit, this.arc);
    this.root.addChild(this.handle);
    if (gesture) this.root.addChild(gesture.sprite);
    this.tagPanel = kit.panel(this.tag, 'action', -46, -11, 92, 22);
    this.gearText = kit.label(this.tag, '', 0, 0, 10, cream, true, .5);
    this.payouts = new GatePayouts(game.world.camera, kit);
    this.root.addChild(this.payouts.root);
    game.onReward = this.payouts.reward;
  }

  clearPayouts() {
    this.payouts.clear();
    this.guideTime = 0;
  }

  suggestWheel(purpose: 'admit' | 'rings') {
    this.guidePurpose = purpose;
    this.guideTime = 3;
  }

  private project(x: number, y: number, z: number) {
    const p = this.point.set(x, y, z).project(this.game.world.camera);
    p.x = (p.x + 1) * 195;
    p.y = (1 - p.y) * this.height / 2;
    return p;
  }

  update(dt: number, height: number, cssScale: number, shopping: boolean, awaitingAdmission = !this.game.data.admitted) {
    this.height = height;
    const world = this.game.world, gate = world.gate, door = this.game.run.door;
    this.hub.visible = gate.coasts || door.motor > 0;
    if (this.hub.visible) {
      const centre = this.project(gate.offsetX, gate.height * 1.15 + .008, gate.offsetZ);
      const x = centre.x, y = centre.y, r = gate.radius * .143;
      const side = this.project(gate.offsetX + r, gate.height * 1.15 + .008, gate.offsetZ);
      const dx = side.x - x, dy = side.y - y;
      const front = this.project(gate.offsetX, gate.height * 1.15 + .008, gate.offsetZ + r);
      this.hub.position.set(x, y);
      const rx = Math.hypot(dx, front.x - x), ry = Math.hypot(dy, front.y - y);
      const phase = Math.atan2(dy / ry, dx / rx) - gate.angle;
      const fill = Math.ceil(gate.handSpeedShare * 8);
      this.hub.setRing(rx, ry, cssScale, phase, fill);
    }
    const dragging = world.crankAngle !== undefined;
    const squeeze = dragging ? .75 * (1 - Math.exp(-5 * world.blockedCrankTravel)) : 0;
    const response = squeeze > this.arcSqueeze ? 34 : 16;
    this.arcSqueeze += (squeeze - this.arcSqueeze) * (this.reducedMotion.matches ? 1 : -Math.expm1(-response * dt));
    if (dragging) {
      this.lastAngle = world.crankAngle!;
      this.lastRadius = world.crankRadius;
      this.idle = 0;
    } else this.idle += dt;
    if (dragging) this.guideTime = 0;
    else this.guideTime = Math.max(0, this.guideTime - dt);
    const guided = this.guideTime > 0;
    const canGuide = !shopping || this.plane.visible;
    const gesturePhase = this.gesture?.update(dt, canGuide && !this.game.data.crankHintDone && !dragging);
    const hint = canGuide && (guided || (this.gesture ? gesturePhase !== undefined : this.idle >= 8 && awaitingAdmission));
    const target = dragging || hint;
    this.visibility += (Number(target) - this.visibility) * (1 - Math.exp(-dt * (target ? 20 : 9)));
    this.plane.visible = this.handle.visible = this.tag.visible = this.visibility > .015;
    if (this.plane.visible) {
      this.tag.alpha = this.handle.alpha = this.plane.alpha = this.visibility;
      const cx = gate.offsetX, cz = gate.offsetZ;
      const top = this.project(cx, gate.height, cz);
      const x = top.x, y = top.y;
      const reach = hint ? gate.radius * .63 : Math.max(.3, Math.min(gate.radius * 2, this.lastRadius));
      const sample = this.project(cx + 1, gate.height, cz);
      const dx = sample.x - x, dy = sample.y - y;
      const axisZ = this.project(cx, gate.height, cz + 1);
      const radiusX = Math.hypot(dx, axisZ.x - x), radiusY = Math.hypot(dy, axisZ.y - y);
      this.plane.position.set(x, y);
      const phase = guided ? (this.reducedMotion.matches ? .7 : (3 - this.guideTime) * 2.1)
        : gesturePhase ?? (hint ? this.idle * 1.4 : this.lastAngle);
      const handle = this.project(cx + Math.sin(phase) * reach, gate.height, cz + Math.cos(phase) * reach);
      const angle = Math.atan2((handle.y - y) / radiusY, (handle.x - x) / radiusX);
      const speed = gate.handSpeedShare;
      this.speedShare += (speed - this.speedShare) * (1 - Math.exp(-dt * 12));
      const dialRadius = Math.max(reach, gate.radius * (.28 + .72 * this.speedShare));
      const rotorAngle = Math.atan2(dy / radiusY, dx / radiusX) - gate.angle;
      this.orbit.setRing(radiusX * dialRadius, radiusY * dialRadius, cssScale, rotorAngle);
      this.arc.dashScale = 1 - this.arcSqueeze;
      this.arc.setRing(radiusX * gate.radius, radiusY * gate.radius, cssScale, angle - Math.PI / 3);
      this.handle.position.set(x + Math.cos(angle) * radiusX * dialRadius, y + Math.sin(angle) * radiusY * dialRadius);
      if (this.gesture?.sprite.visible) this.gesture.sprite.position.copyFrom(this.handle.position);
      this.handle.setRing(6.2 / cssScale, 6.2 / cssScale, cssScale);
      this.tag.position.set(x, y - radiusY * gate.radius - 13);
      if (this.gear !== gate.gearRatio) {
        this.gear = gate.gearRatio;
        this.ratio = amount(gate.gearRatio) + ' : 1';
      }
      const hintText = world.atCrankStop ? t('Turn the other way') : guided && this.guidePurpose === 'rings' ? t('Turn to earn rings') : hint ? t('Turn the wheel') : this.ratio;
      if (this.gearText.text !== hintText) {
        // Longer hints widen the tag before the text shrinks.
        this.gearText.text = hintText;
        this.gearText.scale.set(1);
        const textWidth = Math.max(1, this.gearText.getLocalBounds().width);
        const tagWidth = Math.min(200, Math.max(92, textWidth + 14));
        this.tagPanel.width = tagWidth;
        this.tagPanel.x = -tagWidth / 2;
        this.gearText.scale.set(Math.min(1, (tagWidth - 8) / textWidth));
      }
      if (!shopping && hint && !guided && !world.atCrankStop) this.game.tutorialHintShown?.('turn_wheel');
    }
    this.payouts.update(dt, height);
  }
  destroy() { this.game.onReward = undefined; this.root.destroy({ children: true }); }
}
