import { Container } from 'pixi.js';
import { tContent } from '../../localization';
import { inlineX } from '../../localization/direction';
import { HudKit, ink, muted, placeInline } from '../HudKit';

/** Informational construction path. The current part is the only enlarged milestone. */
export class ParkBuildProgress extends Container {
  constructor(kit: HudKit, completed: number, total: number) {
    super({ label: 'Construction parts progress', eventMode: 'none' });
    const width = 280, span = Math.min(226, (total - 1) * 112);
    const start = (width - span) / 2, gap = span / (total - 1);
    const center = (index: number) => inlineX(width, start + gap * index);
    // Keep the path behind every node; completed links never imply that the next part is built.
    for (let index = 0; index < total - 1; index++) {
      const from = center(index), to = center(index + 1);
      const path = kit.icon(this, 'build-progress-path-' + (index + 1 < completed ? 'built' : 'future'),
        (from + to) / 2, 45, 1, 0xffffff);
      path.width = Math.abs(to - from); path.height = 16;
      if (to < from) path.scale.x *= -1;
    }
    for (let index = 0; index < total; index++) {
      const x = center(index), done = index < completed, next = index === completed;
      kit.icon(this, 'build-progress-' + (done ? 'built' : next ? 'current' : 'future'),
        x, 45, next ? 52 : 40, 0xffffff);
      if (!done) kit.label(this, String(index + 1), x, 44, next ? 27 : 23, ink, true, .5);
    }
    if (completed < total) {
      const x = center(completed);
      kit.icon(this, 'build-progress-hammer', x, 8, 62, 0xffffff);
    }
    const finish = this.addChild(new Container({ eventMode: 'none' }));
    const flag = kit.icon(finish, 'build-progress-flag', 0, 0, 30, 0xffffff);
    const caption = kit.label(finish, completed === total ? tContent('Open for visitors')
      : tContent('Opens when complete'), 0, 0, 14, muted, true);
    const captionWidth = placeInline([flag, caption], 0, 0, 5, .5);
    finish.scale.set(Math.min(1, width / captionWidth));
    finish.position.set(width / 2, 90);
  }
}
