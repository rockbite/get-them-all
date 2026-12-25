import { Container, Rectangle, type FederatedPointerEvent } from 'pixi.js';
import { playSound } from '../../audio/GameSound';
import type { RescuePuzzle } from '../../game/minigame/RescuePuzzle';
import type { RescueScene } from '../../game/minigame/RescueScene';
import { t } from '../../localization';

/** Smallest comfortable touch target, in 390-wide HUD units. */
const touch = 44;

/** Retained tap surfaces over the glass doors, and the sound of their panes. */
export class RescueGlassDoorTaps {
  readonly root = new Container({ eventMode: 'passive' });
  private readonly nodes: Container[] = [];
  private readonly parted: boolean[] = [];

  constructor(private readonly scene: RescueScene, private readonly puzzle: () => RescuePuzzle, private readonly enabled: () => boolean) {
    puzzle().glassDoors.forEach((_, i) => {
      const node = this.root.addChild(new Container({ label: `Glass door ${i}`, eventMode: 'static', cursor: 'pointer' }));
      node.on('pointertap', (event: FederatedPointerEvent) => { if (event.button === 0) this.open(i); });
      this.nodes.push(node); this.parted.push(false);
    });
  }

  private open(index: number) { if (this.enabled()) this.puzzle().openGlassDoor(index); }

  layout() {
    this.nodes.forEach((node, i) => {
      const box = this.scene.glassRegion(i);
      const width = Math.max(touch, box.width), height = Math.max(touch, box.height);
      node.hitArea = new Rectangle(box.x - width / 2, box.y - height / 2, width, height);
    });
    this.refreshCopy();
  }

  refreshCopy() { for (const node of this.nodes) node.accessibleTitle = t('Tap the glass door to let people through.'); }

  update(playing: boolean) {
    this.root.visible = playing;
    this.puzzle().glassDoors.forEach((door, i) => {
      this.nodes[i].eventMode = door.opened ? 'none' : 'static';
      if (door.slide > 0 && !this.parted[i]) playSound('glassSlide');
      this.parted[i] = door.slide > 0;
    });
  }

  destroy() { this.root.destroy({ children: true }); }
}
