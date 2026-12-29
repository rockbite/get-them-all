import { Container, Rectangle, RenderTexture, Sprite, Texture, type Renderer } from 'pixi.js';
import type { GameMarkerManager } from '../../game-markers/GameMarkerManager';
import { registerMarker } from '../../game-markers/GameMarkerWidget';
import { rescueLayouts, rescueSurvivorCount } from '../../game/minigame/RescueLayout';
import { localeRevision, t } from '../../localization';
import { HudInput } from '../HudInput';
import { HudKit, muted } from '../HudKit';
import type { HomeFrame } from './HomeLayout';
import type { HomeModel } from './HomeModel';
import { levelMarker } from './homeMarkers';
import { rescueGateHeight, rescueGateWidth, rescueRoadHeight, rescueRoadStop,
  rescueRoadTileHeight, rescueRoadWidth, rescueScoreHeight } from './RescueRoadLayout';
import { RescueRoadScroll } from './RescueRoadScroll';

/** One cached map sprite per frame. Cropping its texture also clips partially visible gates. */
export class RescueMapScreen {
  readonly root = new Container({ label: 'Rescue level map' });
  private readonly heading = this.root.addChild(new Container({ eventMode: 'none' }));
  private readonly source = new Container({ label: 'Rescue road artwork', eventMode: 'none' });
  // The thirteenth gate takes a 2× cache beyond 4096px. Keep the whole road in
  // one retained texture while bounding its physical dimensions on mobile.
  private readonly cache = RenderTexture.create({ width: rescueRoadWidth, height: rescueRoadHeight,
    resolution: Math.min(2, 4096 / Math.max(rescueRoadWidth, rescueRoadHeight)) });
  private readonly frame = new Rectangle(0, 0, rescueRoadWidth, 1);
  private readonly crop = new Texture({ source: this.cache.source, frame: this.frame, dynamic: true });
  private readonly picture = new Sprite({ texture: this.crop, eventMode: 'none' });
  readonly scroll = new RescueRoadScroll(rescueRoadHeight, () => this.place());
  private readonly input = new HudInput(this.scroll.root);
  private readonly stops = rescueLayouts.map((level, index) => ({ id: level.id, ...rescueRoadStop(index) }));
  private revision = -1;
  private language = -1;
  private completed = -1;
  private laidOut = false;
  private pixelsPerUnit = 1;
  private dirty = true;
  private cacheBuilds = 0;

  constructor(private readonly kit: HudKit, private readonly model: HomeModel,
    private readonly markers: GameMarkerManager, private readonly openLevel: (id: number) => void,
    private readonly renderer: Pick<Renderer, 'render'>) {
    this.root.addChild(this.scroll.root);
    this.scroll.root.addChildAt(this.picture, 0);
    this.refresh();
  }

  refresh() {
    if (this.revision === this.model.revision && this.language === localeRevision()) return;
    this.revision = this.model.revision; this.language = localeRevision();
    const progressed = this.completed !== this.model.completedCount;
    this.completed = this.model.completedCount;
    for (const parent of [this.source, this.heading]) for (const child of parent.removeChildren()) child.destroy({ children: true });
    const { kit } = this;
    const progress = kit.label(this.heading, t('{count}/{total} levels completed', {
      count: this.completed, total: rescueLayouts.length,
    }), 195, 14, 14, muted, true, .5);
    progress.scale.set(Math.min(1, 350 / Math.max(1, progress.width)));
    const cost = kit.label(this.heading, t('Each Rescue attempt costs 1 ticket.'), 195, 34, 12, muted, false, .5);
    cost.scale.set(Math.min(1, 350 / Math.max(1, cost.width)));
    for (let top = 0, index = 0; top < rescueRoadHeight; top += rescueRoadTileHeight, index++) {
      const road = new Sprite({ texture: kit.texture('rescue-road-' + index), eventMode: 'none' });
      road.y = top; this.source.addChild(road);
    }
    this.input.begin();
    for (let index = rescueLayouts.length - 1; index >= 0; index--) {
      const level = rescueLayouts[index], stop = this.stops[index];
      const status = this.model.status(level.id), locked = status === 'locked', complete = status === 'completed';
      const face = this.source.addChild(new Container({ label: 'Rescue gate ' + level.id }));
      face.position.set(stop.x, stop.y);
      const gate = new Sprite({ texture: kit.texture('rescue-gate-' + (locked ? 'locked' : complete ? 'completed' : 'active')) });
      gate.anchor.set(.5, 1); gate.width = rescueGateWidth; gate.height = rescueGateHeight;
      face.addChild(gate);
      if (locked) kit.icon(face, 'lock', 0, -63, 29, muted);
      else kit.label(face, String(level.id), 0, -63, 32, 0xffffff, 'black', .5);
      if (complete) {
        kit.icon(face, 'city-map-stop', 46, -92, 27, 0x41985e);
        kit.icon(face, 'check', 46, -92, 19, 0xffffff);
      }
      registerMarker(this.markers, levelMarker(level.id), kit, face, 48, -92, 23, this.invalidate);
      const best = this.model.bestRescued(level.id), total = rescueSurvivorCount(level);
      if (best !== undefined && !locked) {
        const caption = kit.label(face, t('Best rescued'), 0, 13, 12, muted, true, .5);
        caption.scale.set(Math.min(1, 140 / Math.max(1, caption.width)));
        kit.label(face, `${best}/${total}`, 0, 34, 22, best === total ? 0x358442 : 0xb65710, 'black', .5);
      }
      const caption = complete ? t('Replay') : locked ? t('Locked') : t('Play');
      const score = best === undefined ? '' : `, ${t('Best rescued')}: ${best}/${total}`;
      this.input.set('rescue-level-' + level.id, { x: stop.x - 68, y: 0, width: 136, height: 112 }, {
        label: t('Level {id}: {status}', { id: level.id, status: caption }) + score, disabled: locked,
        press: down => { face.y = stop.y + (down ? 2 : 0); face.alpha = down ? .82 : 1; this.invalidate(); },
        activate: () => { if (this.model.status(level.id) !== 'locked') { this.scroll.stop(); this.openLevel(level.id); } },
      });
    }
    this.input.end(); this.invalidate();
    if (this.laidOut && progressed) this.revealCurrent();
    this.place();
  }

  private readonly invalidate = () => { this.dirty = true; };
  private place() {
    const offset = this.scroll.offset, height = this.scroll.height;
    this.frame.y = offset; this.frame.height = height;
    this.crop.frame.copyFrom(this.frame);
    this.crop.orig.width = rescueRoadWidth; this.crop.orig.height = height;
    this.crop.update();
    for (let index = 0; index < this.stops.length; index++) {
      const stop = this.stops[index], node = this.input.get('rescue-level-' + stop.id);
      if (!node) continue;
      const top = stop.y - rescueGateHeight - offset, bottom = stop.y + rescueScoreHeight - offset;
      const visibleTop = Math.max(0, top), visibleBottom = Math.min(height, bottom);
      node.visible = visibleBottom - visibleTop >= 44 / this.pixelsPerUnit;
      node.y = visibleTop;
      const area = node.hitArea as Rectangle;
      area.height = Math.max(0, visibleBottom - visibleTop);
      node.boundsArea = area;
    }
  }
  private revealCurrent() {
    const stop = this.stops[Math.min(this.completed, this.stops.length - 1)];
    this.scroll.reveal(stop.y - rescueGateHeight - 12, rescueGateHeight + rescueScoreHeight + 12);
  }
  layout(frame: HomeFrame) {
    this.pixelsPerUnit = frame.pixelsPerUnit;
    this.root.y = frame.contentTop;
    this.scroll.layout(54, frame.contentHeight - 54, frame.pixelsPerUnit);
    if (!this.laidOut) {
      this.laidOut = true; this.scroll.scrollTo(this.scroll.max); this.revealCurrent();
    }
    this.place();
  }
  update(dt: number) {
    this.scroll.update(dt);
    if (!this.dirty || !this.root.visible) return;
    this.renderer.render({ container: this.source, target: this.cache, clear: true });
    this.cacheBuilds++; this.dirty = false;
  }
  inspect() {
    return { offset: this.scroll.offset, maxOffset: this.scroll.max, height: this.scroll.height,
      cachePixels: { width: this.cache.source.pixelWidth, height: this.cache.source.pixelHeight },
      cacheBuilds: this.cacheBuilds, visibleLevels: this.stops.filter(s => this.input.get('rescue-level-' + s.id)?.visible).map(s => s.id),
      levels: this.stops.map(s => ({ id: s.id, x: s.x, y: this.root.y + this.scroll.root.y + s.y - this.scroll.offset,
        best: this.model.bestRescued(s.id), total: rescueSurvivorCount(rescueLayouts[s.id - 1]) })) };
  }
  destroy() {
    this.input.destroy(); this.scroll.destroy(); this.source.destroy({ children: true });
    this.crop.destroy(); this.cache.destroy(true); this.root.destroy({ children: true });
  }
}
