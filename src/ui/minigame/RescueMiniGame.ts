import { Container } from 'pixi.js';
import type { WebGPURenderer } from 'three/webgpu';
import type { PuzzleAnalytics } from '../../analytics/PuzzleAnalytics';
import { playSound } from '../../audio/GameSound';
import { BigNumber } from '../../game-data/BigNumber';
import { RescueBestReward, RescuePuzzle } from '../../game/minigame/RescuePuzzle';
import { rescueLayout, rescueSurvivorCapacity, type RescueLayout } from '../../game/minigame/RescueLayout';
import { RescueScene } from '../../game/minigame/RescueScene';
import type { RescueContext } from '../../game/minigame/RescueContext';
import type { SceneSettings } from '../../game/settings';
import { localeRevision, t } from '../../localization';
import { HudKit, ink, muted, placeInline, type ClayColor } from '../HudKit';
import { HudInput } from '../HudInput';
import { HudModal } from '../HudModal';
import { hudBottomInset } from '../hudBottomInset';
import { RescueDoorDrag } from './RescueDoorDrag';
import { RescueGlassDoorTaps } from './RescueGlassDoorTaps';
import { RescueExitButton } from './RescueExitButton';
import { RescueResultContent } from './RescueResultContent';
import { RescueDoorCountdown } from './RescueDoorCountdown';
import { RescueVipBadge } from './RescueVipBadge';
import { RescueIntroDialog } from './RescueIntroDialog';
import { VipIntroDialog } from './VipIntroDialog';
import { GlassDoorIntroDialog } from './GlassDoorIntroDialog';
import { WoodenDoorIntroDialog } from './WoodenDoorIntroDialog';

type Screen = 'playing' | 'result' | 'exit';

export interface RescueProgressPort {
  best(id: number, out: BigNumber): BigNumber;
  /** `rescued` matters where rewards change with time and gems no longer count people. */
  settle(id: number, total: BigNumber, completed: boolean, rescued?: number): boolean;
}
export interface RescueIntroProgress {
  readonly needsRescueIntro: boolean;
  recordRescueIntro(): void;
  readonly needsWoodenDoorIntro: boolean;
  recordWoodenDoorIntro(): void;
  readonly needsVipIntro: boolean;
  recordVipIntro(): void;
  readonly needsGlassDoorIntro: boolean;
  recordGlassDoorIntro(): void;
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
  private glass: RescueGlassDoorTaps;
  /** A development board outside the campaign: nothing is saved or paid. */
  private trial?: RescueLayout;
  private readonly exitButton: RescueExitButton;
  private readonly resultContent: RescueResultContent;
  private intro?: RescueIntroDialog;
  private doorIntro?: WoodenDoorIntroDialog;
  private vipIntro?: VipIntroDialog;
  private glassIntro?: GlassDoorIntroDialog;
  private readonly countdowns: RescueDoorCountdown[] = [];
  private readonly countdownRoot = new Container({ eventMode: 'none' });
  private readonly vipBadge: RescueVipBadge;
  private readonly anchor = { x: 0, y: 0 };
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
    this.drag = new RescueDoorDrag(this.scene, () => this.puzzle, this.playable);
    this.glass = new RescueGlassDoorTaps(this.scene, () => this.puzzle, this.playable);
    this.root.addChild(this.drag.root, this.glass.root);
    this.root.addChild(this.countdownRoot);
    this.vipBadge = new RescueVipBadge(kit, this.root);
    this.root.addChild(this.face);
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
  private readonly playable = () => this.active && this.screen === 'playing' && HudModal.top === this.modal && !document.hidden;
  get currentPuzzle() { return this.puzzle; }
  get currentScreen() { return this.screen; }
  checkpoint() {
    if (!this.active) return;
    this.best.record(this.puzzle);
    this.settleProgress();
  }

  get angularSpeed() { return this.screen === 'playing' ? this.puzzle.angularSpeed : 0; }
  private get canResume() { return this.screen === 'exit' && this.puzzle.rescued < this.puzzle.survivors.length; }
  private get resultPanelHeight() { return this.canResume || this.puzzle.lost ? 450 : 394; }
  render(renderer: WebGPURenderer) {
    this.intro?.render(renderer);
    this.doorIntro?.render(renderer);
    this.vipIntro?.render(renderer);
    this.glassIntro?.render(renderer);
    this.scene.render(renderer);
    return true;
  }

  open(id = 1, onClose?: () => void, analytics?: PuzzleAnalytics, trial?: RescueLayout) {
    const layout = trial ?? rescueLayout(id);
    if (this.active) {
      // Replacing a puzzle is not a return to its previous browser or campaign continuation.
      this.onClose = undefined;
      this.analytics = undefined;
      this.screen = 'playing'; this.dismiss();
    }
    this.analytics = analytics;
    this.onClose = onClose;
    this.trial = trial;
    this.drag.destroy(); this.glass.destroy(); this.scene.destroy();
    this.puzzle = this.createPuzzle(layout.id);
    this.scene = new RescueScene(this.world, this.settings, this.puzzle);
    this.drag = new RescueDoorDrag(this.scene, () => this.puzzle, this.playable);
    this.glass = new RescueGlassDoorTaps(this.scene, () => this.puzzle, this.playable);
    const layer = this.root.getChildIndex(this.countdownRoot);
    this.root.addChildAt(this.drag.root, layer); this.root.addChildAt(this.glass.root, layer + 1);
    this.resetCountdowns();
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
    this.modal.showModal(!this.needsDoorIntro && !this.needsGlassIntro && !this.needsVipIntro && !this.tutorial.needsRescueIntro);
    this.screen = 'playing';
    this.width = 0;
    this.layout();
    this.scene.pose(this.puzzle);
    this.showIntro();
    return true;
  }

  /** A wooden-door level explains its door before anything else. */
  private get needsDoorIntro() { return this.puzzle.woodenDoors.length > 0 && this.tutorial.needsWoodenDoorIntro; }

  /** The first level with an automatic glass door explains who it stops and how it opens. */
  private get needsGlassIntro() { return this.puzzle.glassDoors.length > 0 && this.tutorial.needsGlassDoorIntro; }

  /** The first level that rewards quick VIP rescues explains them. */
  private get needsVipIntro() { return !!this.puzzle.layout.vipReward && this.tutorial.needsVipIntro; }

  private resetCountdowns() {
    while (this.countdowns.length < this.puzzle.woodenDoors.length)
      this.countdowns.push(new RescueDoorCountdown(this.kit, this.countdownRoot));
    for (const countdown of this.countdowns) countdown.clear();
    this.vipBadge.clear();
  }

  private poseCountdowns() {
    this.countdownRoot.visible = this.screen === 'playing';
    this.puzzle.woodenDoors.forEach((door, i) => {
      this.scene.projectWoodenDoor(i, this.anchor);
      this.countdowns[i].show(this.anchor.x, this.anchor.y, door.remaining, door.damage, door.broken);
    });
  }

  private showIntro() {
    let intro: RescueIntroDialog | WoodenDoorIntroDialog | GlassDoorIntroDialog | VipIntroDialog;
    if (this.needsDoorIntro) {
      if (!this.doorIntro) {
        this.doorIntro = new WoodenDoorIntroDialog(this.kit, this.world, this.settings, () => this.tutorial.recordWoodenDoorIntro());
        this.root.addChild(this.doorIntro.dialog.root);
      }
      intro = this.doorIntro;
    } else if (this.needsGlassIntro) {
      if (!this.glassIntro) {
        this.glassIntro = new GlassDoorIntroDialog(this.kit, this.world, this.settings, () => this.tutorial.recordGlassDoorIntro());
        this.root.addChild(this.glassIntro.dialog.root);
      }
      intro = this.glassIntro;
    } else if (this.needsVipIntro) {
      if (!this.vipIntro) {
        this.vipIntro = new VipIntroDialog(this.kit, this.world, this.settings, () => this.tutorial.recordVipIntro());
        this.root.addChild(this.vipIntro.dialog.root);
      }
      intro = this.vipIntro;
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
    this.doorIntro?.close();
    this.vipIntro?.close();
    this.glassIntro?.close();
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
    this.resetCountdowns();
    this.exitButton.clear();
    this.screen = 'playing';
    this.scene.pose(this.puzzle);
    this.redraw();
    this.analytics?.start(replay ? 'replay' : 'retry');
  }

  private replay() {
    if (this.screen !== 'playing' && this.screen !== 'result') return;
    this.analytics?.retryTap(this.screen);
    this.startAttempt();
  }

  private createPuzzle(id = this.puzzle.layout.id) {
    return new RescuePuzzle(this.trial ?? rescueLayout(id), undefined, this.settings.wingThickness, this.settings.wallThickness);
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
    this.claimReward();
    this.drag.cancel();
    this.exitButton.clear();
    this.puzzle.finish();
    this.screen = 'result';
    if (!this.puzzle.lost) playSound('finish');
    this.redraw();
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
        this.puzzle.rescued === this.puzzle.survivors.length && !this.puzzle.lost, this.best.rescued);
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
    this.doorIntro?.update(dt, this.viewHeight, this.top, this.bottom);
    this.vipIntro?.update(dt, this.viewHeight, this.top, this.bottom);
    this.glassIntro?.update(dt, this.viewHeight, this.top, this.bottom);
    if (!dt) this.drag.cancel();
    this.drag.update(this.screen === 'playing');
    this.glass.update(this.screen === 'playing');
    if (!document.hidden && HudModal.top === this.modal) {
      if (this.screen === 'playing') {
        const saved = this.puzzle.rescued, lost = this.puzzle.lost, moves = this.puzzle.moveCount;
        if (!this.puzzle.finished) this.analytics?.play(dt);
        this.puzzle.update(dt);
        if (moves === 0 && this.puzzle.moveCount > 0) this.analytics?.firstMove();
        // Flyouts update the temporary best; only completion or leaving credits the wallet.
        this.best.record(this.puzzle);
        this.exitButton.update(dt, this.puzzle, this.scene);
        if (this.puzzle.lost > lost) playSound('short');
        // Let the last bite/fade and gem arrival finish before the results cover the board.
        if (this.puzzle.finished && !this.puzzle.encountersAnimating && !this.exitButton.flying) this.finish();
        else if (saved !== this.puzzle.rescued || lost !== this.puzzle.lost) this.redraw();
      } else if (this.screen === 'result') this.puzzle.update(dt);
      this.scene.pose(this.puzzle);
      this.poseCountdowns();
      this.vipBadge.update(dt, this.puzzle, this.screen === 'playing');
      this.resultContent.update(dt);
    }
    if (this.language !== localeRevision()) this.redraw();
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
    this.scene.frame(390, this.viewHeight, this.top + 160, this.bottom + 110, this.puzzle);
    this.exitButton.layout(this.viewHeight - this.bottom - 67);
    this.vipBadge.layout(335, this.top + 104, scale);
    this.drag.layout();
    this.glass.layout();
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
    this.exitButton.refresh(puzzle);
    this.drag.refreshCopy();
    this.glass.refreshCopy();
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
      const hint = kit.label(this.face, puzzle.glassDoors.length ? t('Tap the glass door to let people through.')
        : puzzle.layout.vipReward ? t('Red hats leave by the VIP exit. Save them sooner for more gems.')
        : puzzle.layout.exits ? t('People in a color leave by the exit of the same color.')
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
      else if (!exiting && this.puzzle.lost) this.button('retry', t('Retry'), 53, 333, 284, 'yellow', () => this.replay(), true, 44);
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
    this.drag.destroy(); this.glass.destroy();
    this.exitButton.destroy();
    this.resultContent.destroy();
    this.intro?.destroy();
    this.doorIntro?.destroy();
    this.vipIntro?.destroy();
    this.glassIntro?.destroy();
    this.modal.destroy(); this.input.destroy(); this.panelInput.destroy();
    this.scene.destroy(); this.root.destroy({ children: true });
  }
}
