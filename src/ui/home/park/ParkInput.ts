import { Rectangle, type Container, type FederatedPointerEvent } from 'pixi.js';
import { WheelDetents } from '../../../engine/WheelDetents';
import { playWheelTick } from '../../../audio/GameSound';
import { pulse, pulseWheel } from '../../../platform/native/GameHaptics';
import { HudModal } from '../../HudModal';
import type { HomeFrame } from '../HomeLayout';
import type { ParkWorld } from './ParkWorld';

interface Callbacks {
  active(): boolean;
  rotate(delta: number, seconds: number): boolean;
  attraction(id: number): void;
}
const touch = () => ({ id: -1, x: 0, y: 0, startX: 0, startY: 0, moved: false, gate: false,
  angle: undefined as number | undefined, time: 0, blockedTravel: 0, atStop: false });

/** Only the backmost Pixi surface starts world gestures; HUD taps never move the camera. */
export class ParkInput {
  private readonly events = new AbortController();
  private readonly area = new Rectangle();
  private readonly fingers = [touch(), touch()];
  private readonly detents = new WheelDetents((speed, accent) => {
    playWheelTick(speed, accent); pulseWheel(speed, accent);
  });
  private pinch = 0;
  get touched() { return this.fingers[0].id >= 0; }

  constructor(private readonly host: HTMLElement, private readonly surface: Container,
    private readonly world: ParkWorld, private readonly callbacks: Callbacks) {
    surface.eventMode = 'static'; surface.hitArea = this.area; surface.cursor = 'grab';
    surface.on('pointerdown', this.down);
    const { signal } = this.events;
    window.addEventListener('pointermove', this.move, { signal });
    window.addEventListener('pointerup', this.up, { signal });
    window.addEventListener('pointercancel', this.cancel, { signal });
    window.addEventListener('blur', this.cancel, { signal });
    host.addEventListener('lostpointercapture', this.cancel, { signal });
    host.addEventListener('wheel', this.wheel, { signal, passive: false });
  }

  layout(frame: HomeFrame) {
    this.area.x = 0; this.area.y = frame.contentTop;
    this.area.width = 390; this.area.height = frame.contentHeight;
  }

  private enabled() { return this.callbacks.active() && !HudModal.active && !document.hidden; }

  private readonly down = (event: FederatedPointerEvent) => {
    if (!this.enabled() || event.button !== 0) return;
    const slot = this.fingers[0].id < 0 ? this.fingers[0] : this.fingers[1].id < 0 ? this.fingers[1] : null;
    if (!slot) return;
    const rect = this.host.getBoundingClientRect(), scale = rect.width / 390;
    slot.x = slot.startX = (event.clientX - rect.left) / scale;
    slot.y = slot.startY = (event.clientY - rect.top) / scale;
    slot.id = event.pointerId; slot.moved = false;
    this.host.setPointerCapture(event.pointerId);
    const hit = this.world.hit(slot.x, slot.y);
    slot.gate = hit?.kind === 'gate';
    slot.angle = this.world.gatePointerAngle(slot.x, slot.y);
    slot.time = event.timeStamp;
    slot.blockedTravel = 0; slot.atStop = false;
    if (slot.gate) this.detents.begin(slot.time);
    if (this.fingers[0].id >= 0 && this.fingers[1].id >= 0) {
      this.pinch = Math.hypot(this.fingers[0].x - this.fingers[1].x, this.fingers[0].y - this.fingers[1].y);
      this.fingers[0].moved = this.fingers[1].moved = true;
      this.fingers[0].gate = this.fingers[1].gate = false;
    }
    event.stopPropagation();
  };

  private readonly move = (event: PointerEvent) => {
    if (!this.enabled()) { this.cancel(); return; }
    const finger = this.fingers[0].id === event.pointerId ? this.fingers[0]
      : this.fingers[1].id === event.pointerId ? this.fingers[1] : null;
    if (!finger) return;
    const rect = this.host.getBoundingClientRect(), scale = rect.width / 390;
    const x = (event.clientX - rect.left) / scale, y = (event.clientY - rect.top) / scale;
    const dx = x - finger.x, dy = y - finger.y;
    finger.x = x; finger.y = y;
    if (Math.hypot(x - finger.startX, y - finger.startY) > 5) finger.moved = true;
    if (this.fingers[0].id >= 0 && this.fingers[1].id >= 0) {
      const a = this.fingers[0], b = this.fingers[1];
      const distance = Math.hypot(a.x - b.x, a.y - b.y);
      if (this.pinch > 8 && distance > 8) this.world.zoom(distance / this.pinch, (a.x + b.x) / 2, (a.y + b.y) / 2);
      this.pinch = distance;
    } else if (finger.gate) {
      const angle = this.world.gatePointerAngle(x, y);
      if (angle !== undefined && finger.angle !== undefined) {
        const delta = angle - finger.angle;
        const travel = Math.atan2(Math.sin(delta), Math.cos(delta));
        // The original one-way crank gives one touch stop pulse, then releases the stop as
        // forward travel takes up the slack. Passing across the hub reacquires a fresh grip.
        const wasAtStop = finger.atStop;
        if (travel < 0) {
          finger.blockedTravel = Math.min(Math.PI / 4, finger.blockedTravel - travel);
          if (finger.blockedTravel >= Math.PI / 30) finger.atStop = true;
        } else {
          finger.blockedTravel = Math.max(0, finger.blockedTravel - travel * 3);
          if (!finger.blockedTravel) finger.atStop = false;
        }
        if (!wasAtStop && finger.atStop && event.pointerType === 'touch') pulse('crisp', .45);
        if (this.callbacks.rotate(travel, Math.max(0, (event.timeStamp - finger.time) / 1000)))
          this.detents.advance(travel, event.timeStamp);
      } else { finger.blockedTravel = 0; finger.atStop = false; }
      finger.angle = angle; finger.time = event.timeStamp;
    } else if (finger.moved) this.world.pan(dx, dy);
  };

  private readonly up = (event: PointerEvent) => {
    const finger = this.fingers[0].id === event.pointerId ? this.fingers[0]
      : this.fingers[1].id === event.pointerId ? this.fingers[1] : null;
    if (!finger) return;
    if (!finger.moved && this.enabled()) {
      const hit = this.world.hit(finger.x, finger.y);
      if (hit?.kind === 'attraction' && hit.id !== undefined) this.callbacks.attraction(hit.id);
    }
    finger.id = -1; this.pinch = 0;
    if (this.host.hasPointerCapture(event.pointerId)) this.host.releasePointerCapture(event.pointerId);
  };

  private readonly wheel = (event: WheelEvent) => {
    if (!this.enabled()) return;
    const rect = this.host.getBoundingClientRect(), scale = rect.width / 390;
    const x = (event.clientX - rect.left) / scale, y = (event.clientY - rect.top) / scale;
    if (!this.area.contains(x, y)) return;
    event.preventDefault();
    if (event.ctrlKey || event.metaKey) this.world.zoom(Math.exp(-event.deltaY * .006), x, y);
    else this.world.pan(-event.deltaX / scale, -event.deltaY / scale);
  };

  readonly cancel = () => {
    for (const finger of this.fingers) {
      const id = finger.id; finger.id = -1;
      if (id >= 0 && this.host.hasPointerCapture(id)) this.host.releasePointerCapture(id);
    }
    this.pinch = 0;
  };

  destroy() { this.events.abort(); this.surface.off('pointerdown', this.down); }
}
