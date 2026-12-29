import { Container } from 'pixi.js';
import type { RescueView } from '../../../src/engine/RescueView';
import { RescueScene } from '../../../src/game/minigame/RescueScene';
import type { SceneSettings } from '../../../src/game/settings';
import { HudKit, ink, muted } from '../../../src/ui/HudKit';
import { HudInput } from '../../../src/ui/HudInput';
import type { GameLabel } from '../../../src/ui/GameLabel';
import { RescueDoorDrag } from '../../../src/ui/minigame/RescueDoorDrag';
import { CoupledPuzzle } from './CoupledPuzzle';
import { layout, pairs } from './level';

const pairColors = [0x39789a, 0x995477];
const letters = 'ABCDE';

/** The isolated design review uses the game's scene, body navigation, drag input and atlas HUD. */
export class CounterPreview {
  readonly root = new Container({ label: 'Counter-Rotation review', eventMode: 'passive' });
  private readonly face = new Container({ eventMode: 'none' });
  private readonly badges = new Container({ eventMode: 'none' });
  private readonly footer = new Container({ eventMode: 'none' });
  private readonly input: HudInput;
  private readonly status: GameLabel;
  private readonly stateLabel: GameLabel;
  private readonly wheelBadges: Container[] = [];
  private readonly directionLabels: GameLabel[] = [];
  private readonly replay;
  private readonly pause;
  private scene: RescueScene;
  private drag: RescueDoorDrag;
  private puzzle: CoupledPuzzle;
  private paused = false;
  private width = 0;
  private height = 0;
  private cameraWidth = 0;
  private cameraHeight = 0;
  private lastRescued = -1;
  private lastLost = -1;
  private lastMoves = -1;
  private lastSelected = -2;
  private readonly directions = new Int8Array(layout.wheels.length);

  constructor(private readonly host: HTMLElement, private readonly view: RescueView,
    kit: HudKit, private readonly settings: SceneSettings) {
    this.puzzle = this.createPuzzle();
    this.scene = new RescueScene(view.world, settings, this.puzzle);
    this.drag = this.createDrag();
    this.root.addChild(this.drag.root, this.badges, this.face, this.footer);
    this.input = new HudInput(this.root);
    view.ui.stage.addChild(this.root);
    kit.label(this.face, 'MECHANIC 02', 195, 23, 10, muted, true, .5);
    kit.label(this.face, 'Counter-Rotation', 195, 49, 28, ink, 'black', .5);
    this.status = kit.label(this.face, '', 195, 82, 16, ink, true, .5);
    kit.label(this.face, 'Linked doors turn in opposite directions.', 195, 108, 12, muted, true, .5);

    for (let i = 0; i < layout.wheels.length; i++) {
      const badge = this.badges.addChild(new Container({ eventMode: 'none' }));
      const color = this.wheelColor(i);
      const pill = kit.pill(badge, -12, -12, 24, 24);
      pill.tint = color;
      kit.label(badge, letters[i], 0, 0, 15, 0xffffff, true, .5);
      this.wheelBadges.push(badge);
      const direction = kit.label(this.badges, '', 0, 0, 20, color, true, .5);
      this.directionLabels.push(direction);
    }
    pairs.forEach(([a, b], i) => {
      const x = pairs.length === 1 ? 195 : i === 0 ? 114 : 276;
      const text = `${letters[a]} ↻  =  ${letters[b]} ↺`;
      kit.label(this.footer, text, x, 0, 16, pairColors[i % pairColors.length], true, .5);
    });
    this.stateLabel = kit.label(this.footer, 'Keep both linked pockets in mind.', 195, 25, 12, muted, true, .5);
    this.replay = kit.finishButton(this.footer, 'Replay', 62, 48, 126, 42, 17);
    this.pause = kit.finishButton(this.footer, 'Pause', 202, 48, 126, 42, 17);
    this.refreshStatus();
  }

  private createPuzzle() {
    return new CoupledPuzzle(layout, pairs, undefined, this.settings.wingThickness, this.settings.wallThickness);
  }

  private createDrag() {
    return new RescueDoorDrag(this.scene, () => this.puzzle,
      () => !this.paused && !this.puzzle.finished && !document.hidden);
  }

  private wheelColor(wheel: number) {
    const pair = pairs.findIndex(([a, b]) => a === wheel || b === wheel);
    return pair < 0 ? 0x8a775e : pairColors[pair % pairColors.length];
  }

  private readonly replayLevel = () => {
    this.drag.destroy();
    this.puzzle.endDrag();
    this.puzzle = this.createPuzzle();
    this.paused = false;
    this.drag = this.createDrag();
    this.root.addChildAt(this.drag.root, 0);
    this.drag.layout();
    this.scene.pose(this.puzzle);
    this.lastRescued = this.lastLost = this.lastMoves = -1;
    this.lastSelected = -2;
    this.refreshStatus();
    this.pause.setTitle('Pause');
  };

  private readonly togglePause = () => {
    this.drag.cancel();
    this.paused = !this.paused;
    this.pause.setTitle(this.paused ? 'Resume' : 'Pause');
    this.refreshStatus();
  };

  private refreshStatus() {
    const p = this.puzzle;
    this.lastRescued = p.rescued; this.lastLost = p.lost; this.lastMoves = p.moveCount;
    this.status.text = `Rescued ${p.rescued}/${p.survivors.length}  ·  ${p.moveCount} ${p.moveCount === 1 ? 'move' : 'moves'}`;
    this.stateLabel.text = p.finished ? p.lost ? `${p.lost} lost. Replay to rescue everyone.` : 'All survivors rescued!'
      : this.paused ? 'Paused. Take time to plan both partners.'
      : p.lost ? `${p.lost} lost. Replay for a full rescue.` : 'Keep both linked pockets in mind.';
    this.stateLabel.tint = p.lost ? 0xa32c21 : muted;
  }

  private frame() {
    const width = this.host.clientWidth, height = this.host.clientHeight;
    const camera = this.view.world.camera;
    const cw = (camera.right - camera.left) / camera.zoom, ch = (camera.top - camera.bottom) / camera.zoom;
    if (!width || !height || width === this.width && height === this.height && cw === this.cameraWidth && ch === this.cameraHeight) return;
    this.width = width; this.height = height; this.cameraWidth = cw; this.cameraHeight = ch;
    const scale = width / 390, h = height / scale;
    const style = getComputedStyle(this.host);
    const top = (parseFloat(style.getPropertyValue('--hud-top')) || 0) / scale;
    const bottom = (parseFloat(style.getPropertyValue('--hud-bottom')) || 0) / scale;
    this.face.y = top;
    this.scene.frame(390, h, top + 132, bottom + 124, this.puzzle);
    this.drag.layout();
    this.footer.y = h - bottom - 111;
    for (let i = 0; i < this.wheelBadges.length; i++) {
      const region = this.scene.regions[i];
      this.wheelBadges[i].position.set(region.x, region.y);
      this.directionLabels[i].position.set(region.x, region.y + region.ry + 9);
    }
    this.input.begin();
    this.input.set('replay', {x: 62, y: this.footer.y + 48, width: 126, height: 42},
      {label: 'Replay', activate: this.replayLevel, press: this.replay.press});
    this.input.set('pause', {x: 202, y: this.footer.y + 48, width: 126, height: 42},
      {label: 'Pause or resume', activate: this.togglePause, press: this.pause.press});
    this.input.end();
  }

  update(dt: number) {
    this.frame();
    this.drag.update(!this.puzzle.finished);
    if (!this.paused) this.puzzle.update(dt);
    this.scene.pose(this.puzzle);
    const p = this.puzzle;
    if (p.rescued !== this.lastRescued || p.lost !== this.lastLost || p.moveCount !== this.lastMoves) this.refreshStatus();
    const selected = p.selectedWheel;
    if (selected !== this.lastSelected) {
      this.lastSelected = selected;
      const partner = selected < 0 ? -1 : p.partners[selected];
      for (let i = 0; i < this.wheelBadges.length; i++)
        this.wheelBadges[i].scale.set(i === selected || i === partner ? 1.1 : 1);
    }
    for (let i = 0; i < p.wheels.length; i++) {
      const sign = Math.abs(p.wheels[i].angularSpeed) < .01 ? 0 : Math.sign(p.wheels[i].angularSpeed);
      if (sign !== this.directions[i]) {
        this.directions[i] = sign;
        this.directionLabels[i].text = sign > 0 ? '↻' : sign < 0 ? '↺' : '';
      }
    }
  }

  render() { this.scene.render(this.view.renderer); return true; }

  snapshot() {
    return { active: true, screen: this.puzzle.finished ? 'result' : this.paused ? 'paused' : 'playing',
      rescued: this.puzzle.rescued, lost: this.puzzle.lost, total: this.puzzle.survivors.length,
      moves: this.puzzle.moveCount, angles: this.puzzle.wheels.map(w => w.angle),
      angularSpeeds: this.puzzle.wheels.map(w => w.angularSpeed), pairs,
      regions: this.scene.regions.map(r => ({...r})),
      controls: {replay: {x: 125, y: this.footer.y + 69}, pause: {x: 265, y: this.footer.y + 69}},
      selected: this.puzzle.selectedWheel };
  }

  destroy() {
    this.drag.destroy(); this.input.destroy(); this.scene.destroy();
    this.root.destroy({children: true});
  }
}
