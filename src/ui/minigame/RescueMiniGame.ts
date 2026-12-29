import { Container } from 'pixi.js';
import type { WebGPURenderer } from 'three/webgpu';
import type { PuzzleAnalytics } from '../../analytics/PuzzleAnalytics';
import { playSound } from '../../audio/GameSound';
import { BigNumber } from '../../game-data/BigNumber';
import { RescueBestReward, RescuePuzzle } from '../../game/minigame/RescuePuzzle';
import { rescueLayout, rescueSurvivorCapacity } from '../../game/minigame/RescueLayout';
import { RescueScene } from '../../game/minigame/RescueScene';
import type { RescueContext } from '../../game/minigame/RescueContext';
import type { SceneSettings } from '../../game/settings';
import { localeRevision, t } from '../../localization';
import { HudKit, ink, muted, placeInline, type ClayColor } from '../HudKit';
import { HudInput } from '../HudInput';
import { HudModal } from '../HudModal';
import { hudBottomInset } from '../hudBottomInset';
import { RescueDoorDrag } from './RescueDoorDrag';
import { RescueExitButton } from './RescueExitButton';
import { RescueResultContent } from './RescueResultContent';
import { RescueIntroDialog } from './RescueIntroDialog';
import { EnergyIntroDialog } from './EnergyIntroDialog';
import { RustIntroDialog } from './RustIntroDialog';
import { RescueRustBadges } from './RescueRustBadges';
import { energyMeterWidth, RescueEnergyMeter } from './RescueEnergyMeter';

type Screen = 'playing' | 'result' | 'exit';

export interface RescueProgressPort {
  best(id: number, out: BigNumber): BigNumber;
  settle(id: number, total: BigNumber, completed: boolean): boolean;
}
export interface RescueIntroProgress {
  readonly needsRescueIntro: boolean;
  recordRescueIntro(): void;
  readonly needsEnergyIntro: boolean;
  recordEnergyIntro(): void;
  readonly needsRustIntro: boolean;
  recordRustIntro(): void;
}

/** Buffer rescued gems across attempts; credit the standalone wallet on completion or exit. */
export class RescueMiniGame {
  readonly root = new Container({ label: 'Rescue minigame', visible: false });
  private readonly modal = new HudModal(this.root,
    () => this.canResume ? this.resume() : this.dismiss(), 'fullscreen');
  private readonly face = new Container({ eventMode: 'none' });
  private readonly panel = new Container();
  private readonly panelFace = new Container({ eventMode: 'none' });
  private readonly input: HudInput;
  private readonly panelInput: HudInput;
  private scene: RescueScene;
  private drag: RescueDoorDrag;
  private readonly exitButton: RescueExitButton;
  private readonly resultContent: RescueResultContent;
  private intro?: RescueIntroDialog;
  private energyIntro?: EnergyIntroDialog;
  private rustIntro?: RustIntroDialog;
  private readonly energyMeter: RescueEnergyMeter;
  private readonly rustBadges: RescueRustBadges;
  private trial = false;
  private analytics?: PuzzleAnalytics;
  private readonly hidden: Container[] = [];
  private puzzle = new RescuePuzzle();
  private best = new RescueBestReward();
  private readonly credited = new BigNumber();
  /** Durable grants made during this attempt, including background checkpoints. */
  private readonly attemptCredited = new BigNumber();
  private screen: Screen = 'playing';
  private width = 0;
  private height = 0;
  private cameraWidth = 0;
  private cameraHeight = 0;
  private viewHeight = 720;
  private top = 0;
  private bottom = 0;
  private language = -1;
  private onClose?: () => void;

  constructor(private readonly kit: HudKit, private readonly host: HTMLElement, stage: Container,
    private readonly world: RescueContext, private readonly settings: SceneSettings, private readonly tutorial: RescueIntroProgress,
    private readonly rewards: RescueProgressPort, private readonly onReward: (amount: BigNumber) => void) {
    this.scene = new RescueScene(world, settings, this.puzzle);
    this.drag = new RescueDoorDrag(this.scene, () => this.puzzle,
      () => this.active && this.screen === 'playing' && HudModal.top === this.modal && !document.hidden, this.refuseDoor);
    this.root.addChild(this.drag.root);
    this.root.addChild(this.face);
    this.energyMeter = new RescueEnergyMeter(kit, this.root);
    this.rustBadges = new RescueRustBadges(kit, this.root);
    this.input = new HudInput(this.root);
    this.exitButton = new RescueExitButton(kit, rescueSurvivorCapacity, () => this.showExit());
    this.root.addChild(this.exitButton.root);
    this.root.addChild(this.panel);
    this.panel.addChild(this.panelFace);
    this.resultContent = new RescueResultContent(kit);
    this.panel.addChild(this.resultContent.root);
    this.panelInput = new HudInput(this.panel);
    stage.addChild(this.root);
    host.addEventListener('hud-insets', this.refreshInsets);
  }

  get active() { return this.root.visible; }
  get currentPuzzle() { return this.puzzle; }
  get currentScreen() { return this.screen; }
  checkpoint() {
    if (!this.active) return;
    this.best.record(this.puzzle);
    this.settleProgress();
  }

  get angularSpeed() { return this.screen === 'playing' ? this.puzzle.angularSpeed : 0; }
  private get canResume() { return this.screen === 'exit' && this.puzzle.rescued < this.puzzle.survivors.length; }
  private get resultPanelHeight() { return this.canResume || this.puzzle.lost || this.puzzle.stranded ? 450 : 394; }
  render(renderer: WebGPURenderer) {
    this.intro?.render(renderer);
    this.energyIntro?.render(renderer);
    this.rustIntro?.render(renderer);
    this.scene.render(renderer);
    return true;
  }

  /** A trial plays any level, locked or not: nothing is saved or paid. */
  open(id = 1, onClose?: () => void, analytics?: PuzzleAnalytics, trial = false) {
    const layout = rescueLayout(id);
    if (this.active) {
      // Replacing a puzzle is not a return to its previous browser or campaign continuation.
      this.onClose = undefined;
      this.analytics = undefined;
      this.screen = 'playing'; this.dismiss();
    }
    this.analytics = analytics;
    this.onClose = onClose;
    this.trial = trial;
    this.drag.destroy(); this.scene.destroy();
    this.puzzle = this.createPuzzle(layout.id);
    this.scene = new RescueScene(this.world, this.settings, this.puzzle);
    this.drag = new RescueDoorDrag(this.scene, () => this.puzzle,
      () => this.active && this.screen === 'playing' && HudModal.top === this.modal && !document.hidden, this.refuseDoor);
    this.root.addChildAt(this.drag.root, this.root.getChildIndex(this.face));
    this.energyMeter?.watch(this.puzzle.energy);
    this.rustBadges?.reset();
    this.exitButton.clear();
    this.best = new RescueBestReward();
    this.credited.set(0);
    this.attemptCredited.set(0);
    if (!trial) this.rewards.best(id, this.best.amount);
    const stage = this.root.parent;
    if (stage) {
      // A distinct gameplay mode owns the HUD until the campaign resumes.
      for (const sibling of stage.children) if (sibling !== this.root && sibling.visible) {
        this.hidden.push(sibling); sibling.visible = false;
      }
      stage.setChildIndex(this.root, stage.children.length - 1);
    }
    this.root.visible = true;
    this.modal.showModal(!this.needsEnergyIntro && !this.needsRustIntro && !this.tutorial.needsRescueIntro);
    this.screen = 'playing';
    this.width = 0;
    this.layout();
    this.scene.pose(this.puzzle);
    this.showIntro();
    return true;
  }

  /** The first level whose doors cost energy explains the battery before anything else. */
  private get needsEnergyIntro() { return !!this.puzzle.energy && this.tutorial.needsEnergyIntro; }

  private get needsRustIntro() { return this.rusty && this.tutorial.needsRustIntro; }
  private get rusty() { return this.puzzle.wheels.some(wheel => wheel.rust); }

  private readonly refuseDoor = (wheel: number) => { this.scene.rattle(wheel); playSound('rustStuck'); };

  private showIntro() {
    let intro: RescueIntroDialog | EnergyIntroDialog | RustIntroDialog;
    if (this.needsEnergyIntro) {
      if (!this.energyIntro) {
        this.energyIntro = new EnergyIntroDialog(this.kit, this.world, this.settings, () => this.tutorial.recordEnergyIntro());
        this.root.addChild(this.energyIntro.dialog.root);
      }
      intro = this.energyIntro;
    } else if (this.needsRustIntro) {
      if (!this.rustIntro) {
        this.rustIntro = new RustIntroDialog(this.kit, this.world, this.settings, () => this.tutorial.recordRustIntro());
        this.root.addChild(this.rustIntro.dialog.root);
      }
      intro = this.rustIntro;
    } else if (this.tutorial.needsRescueIntro) {
      if (!this.intro) {
        this.intro = new RescueIntroDialog(this.kit, this.world, this.settings, () => this.tutorial.recordRescueIntro());
        this.root.addChild(this.intro.dialog.root);
      }
      intro = this.intro;
    } else return;
    intro.open();
    this.analytics?.introRequired();
    intro.update(0, this.viewHeight, this.top, this.bottom);
  }

  private dismiss() {
    if (!this.active) return;
    this.claimReward();
    this.analytics = undefined;
    this.intro?.close();
    this.energyIntro?.close();
    this.rustIntro?.close();
    this.drag.cancel();
    this.exitButton.clear();
    this.root.visible = false;
    for (const sibling of this.hidden) sibling.visible = true;
    this.hidden.length = 0;
    this.modal.close();
    const done = this.onClose;
    this.onClose = undefined;
    const amount = BigNumber.pool().set(this.credited);
    this.credited.set(0);
    try {
      done?.();
      if (amount.compareTo(BigNumber.ZERO) > 0) this.onReward(amount);
    } finally { amount.free(); }
  }

  private startAttempt() {
    this.best.record(this.puzzle);
    this.drag.cancel();
    const replay = this.screen === 'playing';
    if (replay) this.endAttempt('restart');
    this.attemptCredited.set(0);
    this.puzzle = this.createPuzzle();
    this.energyMeter?.watch(this.puzzle.energy);
    this.rustBadges?.reset();
    this.exitButton.clear();
    this.screen = 'playing';
    this.scene.pose(this.puzzle);
    this.redraw();
    this.analytics?.start(replay ? 'replay' : 'retry');
  }

  private replay() {
    if (!this.active || this.screen !== 'playing' && this.screen !== 'result') return;
    this.analytics?.retryTap(this.screen);
    this.startAttempt();
  }

  private createPuzzle(id = this.puzzle.layout.id) {
    return new RescuePuzzle(rescueLayout(id), undefined, this.settings.wingThickness, this.settings.wallThickness);
  }

  private showExit() {
    this.drag.cancel();
    // Preview the reward without ending the attempt or discarding pending gem flights.
    this.screen = 'exit';
    playSound('open');
    this.redraw();
  }

  private resume() {
    this.screen = 'playing';
    playSound('close');
    this.redraw();
  }

  private confirmExit() {
    this.claimReward();
    this.puzzle.finish();
    this.dismiss();
  }

  private finish() {
    if (!this.active) return;
    this.claimReward();
    this.drag.cancel();
    this.exitButton.clear();
    this.puzzle.finish();
    this.screen = 'result';
    if (!this.puzzle.lost) playSound('finish');
    this.dismiss();
  }

  /** The doors stopped with people still inside: say why and offer another try before leaving. */
  private runOut() {
    this.drag.cancel();
    this.puzzle.finish();
    this.claimReward();
    this.exitButton.clear();
    this.screen = 'result';
    playSound('short');
    this.redraw();
  }

  /** Developer shortcut: a clean full rescue, whatever this attempt has already lost, settled as usual. */
  debugWin() {
    if (!this.active) return;
    this.puzzle = this.createPuzzle();
    this.puzzle.debugRescueAll();
    this.finish();
  }

  private claimReward() {
    this.best.record(this.puzzle);
    this.settleProgress();
    this.endAttempt(this.puzzle.finished ? 'completed' : 'quit');
  }

  private endAttempt(outcome: 'completed' | 'quit' | 'restart') {
    this.analytics?.settledEnd(this.puzzle, outcome,
      this.attemptCredited.compareTo(BigNumber.ZERO) > 0 ? this.attemptCredited : undefined);
    this.attemptCredited.set(0);
  }

  private settleProgress() {
    if (this.trial) return;
    const previous = BigNumber.pool(), grant = BigNumber.pool();
    try {
      this.rewards.best(this.puzzle.layout.id, previous);
      const paid = this.rewards.settle(this.puzzle.layout.id, this.best.amount,
        this.puzzle.rescued === this.puzzle.survivors.length && !this.puzzle.lost);
      if (paid) {
        grant.set(this.best.amount).sub(previous);
        this.credited.add(grant);
        this.attemptCredited.add(grant);
      }
    } finally { previous.free(); grant.free(); }
  }

  update(dt: number) {
    if (!this.active) return;
    this.layout();
    if (!this.active) return;
    this.intro?.update(dt, this.viewHeight, this.top, this.bottom);
    this.energyIntro?.update(dt, this.viewHeight, this.top, this.bottom);
    this.rustIntro?.update(dt, this.viewHeight, this.top, this.bottom);
    if (!dt) this.drag.cancel();
    this.drag.update(this.screen === 'playing');
    if (!document.hidden && HudModal.top === this.modal) {
      if (this.screen === 'playing') {
        const saved = this.puzzle.rescued, lost = this.puzzle.lost, moves = this.puzzle.moveCount;
        if (!this.puzzle.finished) this.analytics?.play(dt);
        const held = this.puzzle.heldWheel, trapped = this.puzzle.trapped;
        this.puzzle.update(dt);
        // A rusty door slips out of the player's hand on its last turn.
        if (held >= 0 && this.puzzle.heldWheel < 0) this.drag.cancel();
        if (this.puzzle.energy) this.updateEnergy(dt, held);
        if (moves === 0 && this.puzzle.moveCount > 0) this.analytics?.firstMove();
        // Flyouts update the temporary best; only completion or leaving credits the wallet.
        this.best.record(this.puzzle);
        this.exitButton.update(dt, this.puzzle, this.scene);
        if (this.puzzle.lost > lost) playSound('short');
        // Let the last bite/fade and gem arrival finish before the results cover the board.
        if (this.puzzle.finished && !this.puzzle.encountersAnimating && !this.exitButton.flying) this.finish();
        else if (this.puzzle.stranded && !this.puzzle.encountersAnimating && !this.exitButton.flying) this.runOut();
        else if (trapped !== this.puzzle.trapped || saved !== this.puzzle.rescued || lost !== this.puzzle.lost) this.redraw();
      } else if (this.screen === 'result') this.puzzle.update(dt);
      this.scene.pose(this.puzzle);
      if (this.rusty) {
        this.scene.update(dt);
        this.rustBadges.update(dt, this.puzzle.wheels.map(wheel => wheel.rust), this.scene.regions);
      }
      this.resultContent.update(dt);
    }
    if (this.language !== localeRevision()) this.redraw();
  }

  private updateEnergy(dt: number, wheel: number) {
    const region = this.scene.regions[wheel];
    this.energyMeter.update(dt, region?.x ?? 195, region ? region.y - region.ry * .3 : this.viewHeight / 2);
    // The door slips out of the player's hand when the power goes.
    if (this.puzzle.energy?.empty) this.drag.cancel();
  }

  private layout() {
    const width = this.host.clientWidth, height = this.host.clientHeight;
    const camera = this.world.camera;
    const cameraWidth = (camera.right - camera.left) / camera.zoom;
    const cameraHeight = (camera.top - camera.bottom) / camera.zoom;
    if (width === this.width && height === this.height && cameraWidth === this.cameraWidth && cameraHeight === this.cameraHeight
      || !width || !height) return;
    this.width = width; this.height = height;
    // The shared camera can finish resizing one frame after the HUD host changes size.
    this.cameraWidth = cameraWidth; this.cameraHeight = cameraHeight;
    const scale = width / 390;
    this.viewHeight = height / scale;
    const style = getComputedStyle(this.host);
    this.top = parseFloat(style.getPropertyValue('--hud-top')) / scale || 0;
    this.bottom = hudBottomInset(style, scale);
    this.scene.frame(390, this.viewHeight, this.top + (this.puzzle.energy ? 204 : 160), this.bottom + 110, this.puzzle);
    this.exitButton.layout(this.viewHeight - this.bottom - 67);
    this.energyMeter.layout(195 - energyMeterWidth / 2, this.top + 158);
    this.drag.layout();
    this.redraw();
  }

  private readonly refreshInsets = () => {
    this.width = 0;
    if (this.active) this.layout();
  };

  private label(parent: Container, value: string, x: number, y: number, size = 15, color = ink, width = 342) {
    const label = this.kit.label(parent, value, x, y, size, color, true, .5);
    label.scale.set(Math.min(1, width / Math.max(1, label.width)));
    return label;
  }

  private button(id: string, text: string, x: number, y: number, width: number, color: ClayColor,
    activate: () => void, panel = false, height = 46, ad = false, cornerScale = 1) {
    const face = (panel ? this.panelFace : this.face).addChild(new Container());
    const plate = this.kit.clay(face, color, x, y, width / cornerScale, height / cornerScale);
    plate.scale.set(cornerScale);
    if (ad) {
      const content = face.addChild(new Container({ eventMode: 'none' }));
      const icon = this.kit.icon(content, 'boost-video', 0, 0, 28, 0xffffff);
      const label = this.kit.label(content, text, 0, 0, 18, ink, true);
      const span = placeInline([icon, label], 0, 0, 9, .5);
      content.scale.set(Math.min(1, (width - 24) / span));
      content.position.set(x + width / 2, y + height / 2 - 2);
    } else this.label(face, text, x + width / 2, y + height / 2 - 2, 17, ink, width - 14);
    (panel ? this.panelInput : this.input).set(id, { x, y, width, height }, {
      label: ad ? t('Watch an ad to retry') : text, activate,
      press: down => { face.y = down ? 2 : 0; plate.tint = down ? 0xe4e0dc : 0xffffff; },
    });
  }

  private redraw() {
    this.language = localeRevision();
    for (const parent of [this.face, this.panelFace]) for (const child of parent.removeChildren()) child.destroy({ children: true });
    this.input.begin(); this.panelInput.begin();
    const { puzzle, kit, top } = this;
    const playing = this.screen === 'playing';
    this.drag.root.visible = playing;
    this.exitButton.root.visible = playing;
    if (this.energyMeter) this.energyMeter.root.visible = playing && !!this.puzzle.energy;
    if (this.rustBadges) this.rustBadges.root.visible = playing;
    this.exitButton.refresh(puzzle);
    this.drag.refreshCopy();
    const summary = this.screen === 'result' || this.screen === 'exit';
    this.panel.visible = summary;
    this.resultContent.root.visible = summary;
    const panelHeight = summary ? this.resultPanelHeight + 40 : 390;
    const fit = Math.min(1, (this.viewHeight - this.top - this.bottom - 70) / panelHeight);
    this.panel.scale.set(fit);
    this.panel.position.set((390 - 390 * fit) / 2,
      this.top + (this.viewHeight - this.top - this.bottom - panelHeight * fit) / 2);
    this.label(this.face, t('Rescue'), 195, top + 23, 12, muted);
    this.label(this.face, t('Puzzle {id}', { id: puzzle.layout.id }), 195, top + 48, 28);
    this.label(this.face, t('Rescued {saved}/{total}', { saved: puzzle.rescued, total: puzzle.survivors.length }),
      195, top + 88, 17);
    if (playing) {
      this.button('replay', t('Replay'), 137.5, top + 112, 115, 'yellow', () => this.replay(), false, 36, false, .55);
      const y = this.viewHeight - this.bottom - 96;
      const hint = kit.label(this.face, puzzle.energy ? t('Every turn uses energy. Get everyone out before it runs out.')
        : this.rusty ? t(puzzle.trapped ? 'A jammed door has cut people off. Replay to save everyone.' : 'Rusty doors jam after a few turns. Choose their last stop well.')
        : puzzle.layout.wheels[0].outlets
        ? t('Drag the doors. People and zombies follow the arrows.')
        : t('Drag a door to turn it. Guide people to the blue rescue area.'), 195, y, 13, muted, false, .5);
      hint.style.wordWrap = true; hint.style.wordWrapWidth = 340; hint.style.lineHeight = 16; hint.style.align = 'center';
    } else this.drawPanel();
    this.input.end(); this.panelInput.end();
  }

  private drawPanel() {
    const { kit, panelFace: face } = this;
    const summary = this.screen === 'result' || this.screen === 'exit';
    kit.panel(face, 'panel', 25, 0, 340, summary ? this.resultPanelHeight : 360);
    if (this.screen === 'result' || this.screen === 'exit') {
      const exiting = this.screen === 'exit';
      this.resultContent.show(this.puzzle, this.best, this.width / 390 * this.panel.scale.x, this.screen);
      if (this.canResume) this.button('exit', t('Exit'), 53, 333, 284, 'yellow', () => this.confirmExit(), true, 44);
      else if (!exiting && (this.puzzle.lost || this.puzzle.stranded)) this.button('retry', t('Retry'), 53, 333, 284, 'yellow', () => this.replay(), true, 44);
      this.button('continue', t('Continue'), 53, this.resultPanelHeight - 61, 284, 'blue',
        () => this.canResume ? this.resume() : this.dismiss(), true, 44);
    }
    this.label(face, t('Gems are added when you finish or exit.'), 195,
      summary ? this.resultPanelHeight + 21 : 381, 12, muted, 340);
  }

  destroy() {
    this.host.removeEventListener('hud-insets', this.refreshInsets);
    this.onClose = undefined;
    this.analytics = undefined;
    if (this.active) { this.screen = 'playing'; this.dismiss(); }
    this.drag.destroy();
    this.exitButton.destroy();
    this.resultContent.destroy();
    this.intro?.destroy();
    this.energyIntro?.destroy();
    this.energyMeter.destroy();
    this.rustIntro?.destroy();
    this.rustBadges.destroy();
    this.modal.destroy(); this.input.destroy(); this.panelInput.destroy();
    this.scene.destroy(); this.root.destroy({ children: true });
  }
}
