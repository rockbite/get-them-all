import { Container, Ellipse, Point, type EventBoundary, type FederatedPointerEvent } from 'pixi.js';
import { onInputInterrupted } from '#rules/GameActivity';
import { playWheelTick } from '../../audio/GameSound';
import { pulseWheel } from '../../platform/native/GameHaptics';
import { WheelDetents } from '../../engine/WheelDetents';
import type { RescuePuzzle } from '../../game/minigame/RescuePuzzle';
import type { RescueScene } from '../../game/minigame/RescueScene';
import { t } from '../../localization';

/** Retained Pixi door surfaces; angular dragging follows the campaign crank's grip and hub behavior. */
export class RescueDoorDrag {
  readonly root = new Container({ eventMode: 'passive' });
  private readonly point = new Point();
  private readonly teeth = new WheelDetents((speed, accent) => {
    playWheelTick(speed, accent);
    pulseWheel(speed, accent);
  });
  private readonly nodes: Container[] = [];
  private readonly areas: Ellipse[] = [];
  private boundary?: EventBoundary;
  private events?: AbortController;
  private pointer?: number;
  private canvas?: HTMLCanvasElement;
  private wheel = -1;
  private angle?: number;
  private time = 0;

  constructor(private readonly scene: RescueScene, private readonly puzzle: () => RescuePuzzle,
    private readonly enabled: () => boolean) {
    for (let i = 0; i < scene.wheels.length; i++) {
      const area = new Ellipse();
      const node = this.root.addChild(new Container({ label: `Rescue door ${i}`, eventMode: 'static', hitArea: area, cursor: 'grab' }));
      node.on('pointerdown', (event: FederatedPointerEvent) => this.start(i, event));
      node.on('pointerup', this.release).on('pointerupoutside', this.release);
      node.on('pointercancel', this.cancel);
      this.nodes.push(node); this.areas.push(area);
    }
  }

  layout() {
    this.cancel();
    for (let i = 0; i < this.nodes.length; i++) {
      const region = this.scene.regions[i], area = this.areas[i];
      this.nodes[i].position.set(region.x, region.y);
      area.halfWidth = region.rx; area.halfHeight = region.ry;
    }
    this.refreshCopy();
  }

  refreshCopy() {
    const layout = this.puzzle().layout;
    for (let wheel = 0; wheel < this.nodes.length; wheel++) {
      const node = this.nodes[wheel];
      const driven = layout.delayedDrives?.find(link => link.follower === wheel);
      node.cursor = driven ? 'default' : this.pointer !== undefined && this.wheel === wheel ? 'grabbing' : 'grab';
      node.accessibleTitle = driven
        ? t('{wheel} is driven by {driver} with a {seconds}s delay.', {
          wheel: String.fromCharCode(65 + wheel), driver: String.fromCharCode(65 + driven.driver), seconds: driven.delay })
        : layout.wheels[0].outlets
          ? t('Drag the doors. People and zombies follow the arrows.')
          : t('Drag a door to turn it. Guide people to the blue rescue area.');
    }
  }

  private pointerAngle(event: FederatedPointerEvent) {
    this.root.toLocal(event.global, undefined, this.point);
    return this.scene.pointerAngle(this.wheel, this.point.x, this.point.y);
  }

  private start(wheel: number, event: FederatedPointerEvent) {
    if (event.button !== 0 || !event.isPrimary || this.pointer !== undefined || !this.enabled()
      || !this.puzzle().beginDrag(wheel)) return;
    this.pointer = event.pointerId; this.wheel = wheel;
    this.angle = this.pointerAngle(event); this.time = event.timeStamp;
    this.teeth.begin(this.time);
    this.scene.wheels[wheel].press(true); this.nodes[wheel].cursor = 'grabbing';
    this.scene.selectDoor(wheel);
    this.boundary = event.manager;
    this.boundary.dispatch.on('pointermove', this.move);
    const events = this.events = new AbortController();
    const interrupt = (e: PointerEvent) => { if (e.pointerId === this.pointer) this.cancel(); };
    window.addEventListener('pointercancel', interrupt, { signal: events.signal, capture: true });
    window.addEventListener('lostpointercapture', interrupt, { signal: events.signal, capture: true });
    onInputInterrupted(this.cancel, events.signal);
    const target = event.nativeEvent.target;
    if (target instanceof HTMLCanvasElement) {
      this.canvas = target;
      target.setPointerCapture(event.pointerId);
    }
  }

  private readonly move = (event: FederatedPointerEvent) => {
    if (event.pointerId !== this.pointer) return;
    if (!this.enabled()) { this.cancel(); return; }
    const angle = this.pointerAngle(event);
    if (angle !== undefined && this.angle !== undefined) {
      const delta = angle - this.angle;
      const travel = Math.atan2(Math.sin(delta), Math.cos(delta));
      this.puzzle().drag(travel, (event.timeStamp - this.time) / 1000);
      this.teeth.advance(Math.abs(travel), event.timeStamp);
    }
    // Crossing the hub releases and reacquires grip without jumping across half a turn.
    this.angle = angle; this.time = event.timeStamp;
  };

  private readonly release = (event: FederatedPointerEvent) => {
    if (event.pointerId !== this.pointer) return;
    this.move(event);
    if (this.pointer !== undefined) this.end();
  };

  readonly cancel = () => { if (this.pointer !== undefined) this.end(); };

  private end() {
    this.boundary?.dispatch.off('pointermove', this.move); this.boundary = undefined;
    this.events?.abort(); this.events = undefined;
    const pointer = this.pointer!;
    this.pointer = undefined;
    if (this.canvas?.hasPointerCapture(pointer)) this.canvas.releasePointerCapture(pointer);
    this.canvas = undefined;
    this.scene.wheels[this.wheel].press(false); this.nodes[this.wheel].cursor = 'grab';
    this.scene.selectDoor(-1);
    this.puzzle().endDrag();
  }

  update(playing: boolean) {
    if (!playing || !this.enabled()) this.cancel();
    this.root.visible = playing;
  }

  destroy() { this.cancel(); this.root.destroy({ children: true }); }
}
