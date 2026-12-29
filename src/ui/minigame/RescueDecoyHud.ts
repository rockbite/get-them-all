import { Container } from 'pixi.js';
import type { RescueLayout } from '../../game/minigame/RescueLayout';
import type { RescuePuzzle } from '../../game/minigame/RescuePuzzle';
import type { RescueScene, RescueWheelRegion } from '../../game/minigame/RescueScene';
import { localeRevision, t } from '../../localization';
import type { GameLabel } from '../GameLabel';
import { HudKit, muted } from '../HudKit';

const neutral = 0x8a775e, sounding = 0xb66e32, targetColor = 0x995477;

interface LureMarker {
  root: Container;
  text: GameLabel;
  room: number;
  target: number;
  count: number;
  x: number;
  z: number;
  remaining: number;
  signature: number;
}

/** One retained intent marker per room/target group, never a label over every crowd member. */
export class RescueDecoyHud {
  readonly root = new Container({ label: 'Rescue decoy intent', eventMode: 'none', visible: false });
  private readonly badges = new Container({ eventMode: 'none' });
  private readonly intents = new Container({ eventMode: 'none' });
  private readonly legend = new Container({ eventMode: 'none' });
  private readonly wheelBadges: Container[] = [];
  private readonly plates: ReturnType<HudKit['pill']>[] = [];
  private readonly markers: LureMarker[] = [];
  private readonly markedWheels: boolean[] = [];
  private readonly markerCopy: string[][] = [];
  private readonly countCopy: string[] = [];
  private readonly projected = { x: 0, y: 0 };
  private status?: GameLabel;
  private layout?: RescueLayout;
  private language = -1;
  private count = -1;

  constructor(private readonly kit: HudKit) {
    this.root.addChild(this.badges, this.intents, this.legend);
  }

  configure(puzzle: RescuePuzzle) {
    if (this.layout === puzzle.layout) return;
    this.layout = puzzle.layout;
    for (const parent of [this.badges, this.intents, this.legend])
      for (const child of parent.removeChildren()) child.destroy({ children: true });
    this.wheelBadges.length = this.plates.length = this.markers.length = this.markedWheels.length = 0;
    this.markerCopy.length = this.countCopy.length = 0;
    this.status = undefined;
    this.language = this.count = -1;
    if (!this.layout.crankDecoy) { this.root.visible = false; return; }
    for (let wheel = 0; wheel < this.layout.wheels.length; wheel++) {
      const badge = this.badges.addChild(new Container({ eventMode: 'none' }));
      const plate = this.kit.pill(badge, -12, -12, 24, 24);
      plate.tint = neutral;
      this.kit.label(badge, String.fromCharCode(65 + wheel), 0, 0, 15, 0xffffff, true, .5);
      this.wheelBadges.push(badge); this.plates.push(plate); this.markedWheels.push(false);
    }
    for (let index = 0; index < puzzle.decoyTargets.length; index++) {
      const root = this.intents.addChild(new Container({ eventMode: 'none', visible: false }));
      this.kit.pill(root, -34, -9, 68, 18).tint = targetColor;
      const text = this.kit.label(root, '', 0, -1, 11, 0xffffff, true, .5);
      this.markers.push({ root, text, room: -1, target: -1, count: 0, x: 0, z: 0, remaining: 0, signature: -1 });
    }
    this.status = this.kit.label(this.legend, '', 195, 0, 12, muted, false, .5);
    this.refreshCopy();
  }

  refreshCopy() {
    if (!this.layout?.crankDecoy || this.language === localeRevision()) return;
    this.language = localeRevision();
    this.markerCopy.length = this.countCopy.length = 0;
    const tenths = Math.ceil(this.layout.crankDecoy.commitSeconds * 10);
    for (let wheel = 0; wheel < this.layout.wheels.length; wheel++) {
      const values: string[] = [];
      for (let tenth = 0; tenth <= tenths; tenth++)
        values.push(`→ ${String.fromCharCode(65 + wheel)} · ${t('{seconds}s', { seconds: (tenth / 10).toFixed(1) })}`);
      this.markerCopy.push(values);
    }
    this.countCopy.push(t('No active lure'));
    for (let count = 1; count <= this.markers.length; count++)
      this.countCopy.push(t('Active lures: {count}', { count }));
    this.count = -1;
    for (const marker of this.markers) marker.signature = -1;
  }

  frame(regions: readonly RescueWheelRegion[], legendY: number) {
    this.legend.y = legendY;
    for (let wheel = 0; wheel < this.wheelBadges.length; wheel++)
      this.wheelBadges[wheel].position.set(regions[wheel].x, regions[wheel].y);
  }

  show(playing: boolean) { this.root.visible = playing && !!this.layout?.crankDecoy; }

  pose(puzzle: RescuePuzzle, scene: Pick<RescueScene, 'projectPerson'>) {
    if (!this.root.visible) return;
    let used = 0;
    for (let wheel = 0; wheel < this.markedWheels.length; wheel++) this.markedWheels[wheel] = false;
    for (let index = 0; index < puzzle.decoyTargets.length; index++) {
      const intent = puzzle.decoyTargets[index];
      if (!intent.active) continue;
      const actor = puzzle.actors[intent.actorIndex];
      let group = 0;
      for (; group < used; group++)
        if (this.markers[group].room === intent.room && this.markers[group].target === intent.targetWheel) break;
      const marker = this.markers[group];
      if (group === used) {
        used++;
        marker.room = intent.room; marker.target = intent.targetWheel;
        marker.count = 0; marker.x = marker.z = 0; marker.remaining = intent.remaining;
      }
      marker.count++; marker.x += actor.x; marker.z += actor.z;
      marker.remaining = Math.min(marker.remaining, intent.remaining);
      this.markedWheels[intent.targetWheel] = true;
    }
    for (let group = 0; group < this.markers.length; group++) {
      const marker = this.markers[group];
      marker.root.visible = group < used;
      if (group >= used) continue;
      scene.projectPerson(marker.x / marker.count, marker.z / marker.count, this.projected);
      marker.root.position.set(Math.max(35, Math.min(355, this.projected.x)), this.projected.y - 13);
      const values = this.markerCopy[marker.target];
      const tenth = Math.min(values.length - 1, Math.ceil(marker.remaining * 10));
      const signature = marker.target * values.length + tenth;
      if (signature !== marker.signature) {
        marker.signature = signature; marker.text.text = values[tenth];
        marker.text.scale.set(1);
        marker.text.scale.set(Math.min(1, 62 / Math.max(1, marker.text.width)));
      }
    }
    for (let wheel = 0; wheel < this.wheelBadges.length; wheel++) {
      const turning = Math.abs(puzzle.wheels[wheel].angularSpeed) > .01;
      this.wheelBadges[wheel].scale.set(turning ? 1.12 : 1);
      this.plates[wheel].tint = this.markedWheels[wheel] ? targetColor : turning ? sounding : neutral;
    }
    if (used !== this.count) {
      this.count = used;
      this.status!.text = this.countCopy[used];
      this.status!.scale.set(1);
      this.status!.scale.set(Math.min(1, 330 / Math.max(1, this.status!.width)));
    }
  }

  destroy() { this.root.destroy({ children: true }); }
}
