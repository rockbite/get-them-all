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
import { RescueResultReward } from './RescueResultReward';
import { RescueIntroDialog } from './RescueIntroDialog';
import { RescueCouplingHud } from './RescueCouplingHud';
import { RescueDelayedDriveHud } from './RescueDelayedDriveHud';
import { RescueDecoyHud } from './RescueDecoyHud';
import { RescueSafeZoneLabel } from './RescueSafeZoneLabel';

type Screen = 'playing' | 'result' | 'exit';

export interface RescueProgressPort {
  best(id: number, out: BigNumber): BigNumber;
  settle(id: number, total: BigNumber, completed: boolean): boolean;
}
export interface RescueIntroProgress {
  readonly needsRescueIntro: boolean;
  recordRescueIntro(): void;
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
  private readonly coupling: RescueCouplingHud;
  private readonly delayedDrive: RescueDelayedDriveHud;
  private readonly decoy: RescueDecoyHud;
  private readonly safeZone: RescueSafeZoneLabel;
  private intro?: RescueIntroDialog;
  private analytics?: PuzzleAnalytics;
  private readonly hidden: Container[] = [];
  private puzzle = new RescuePuzzle();
  private best = new RescueBestReward();
  private readonly credited = new BigNumber();
  /** Durable grants made during this attempt, including background checkpoints. */
  private readonly attemptCredited = new BigNumber();
  private readonly resultReward = new RescueResultReward();
  private screen: Screen = 'playing';
  private width = 0;
  private height = 0;
  private cameraWidth = 0;
  private cameraHeight = 0;
  private viewHeight = 720;
  private top = 0;
  private bottom = 0;
  private language = -1;
  private onClose?: (earnedReward: boolean) => void;

  constructor(private readonly kit: HudKit, private readonly host: HTMLElement, stage: Container,
    private readonly world: RescueContext, private readonly settings: SceneSettings, private readonly tutorial: RescueIntroProgress,
    private readonly rewards: RescueProgressPort, private readonly onReward: (amount: BigNumber) => void,
    private readonly enter: (id: number) => boolean) {
    this.scene = new RescueScene(world, settings, this.puzzle);
    this.drag = new RescueDoorDrag(this.scene, () => this.puzzle,
      () => this.active && this.screen === 'playing' && HudModal.top === this.modal && !document.hidden);
    this.root.addChild(this.drag.root);
    this.safeZone = new RescueSafeZoneLabel(kit);
    this.root.addChild(this.safeZone.root);
    this.coupling = new RescueCouplingHud(kit);
    this.root.addChild(this.coupling.root);
    this.delayedDrive = new RescueDelayedDriveHud(kit);
    this.root.addChild(this.delayedDrive.root);
    this.decoy = new RescueDecoyHud(kit);
    this.root.addChild(this.decoy.root);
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
  get currentPuzzle() { return this.puzzle; }
  get currentScreen() { return this.screen; }
  checkpoint() {
    if (!this.active) return;
    this.best.record(this.puzzle);
    this.settleProgress();
  }

  get angularSpeed() { return this.screen === 'playing' ? this.puzzle.angularSpeed : 0; }
  private get canResume() { return this.screen === 'exit' && this.puzzle.rescued < this.puzzle.survivors.length; }
  private get resultPanelHeight() { return this.canResume || this.puzzle.lost ? 540 : 484; }
  render(renderer: WebGPURenderer) {
    this.intro?.render(renderer);
    this.scene.render(renderer);
    return true;
  }

  open(id = 1, onClose?: (earnedReward: boolean) => void, analytics?: PuzzleAnalytics) {
    const layout = rescueLayout(id);
    if (!this.enter(id)) return false;
    if (this.active) {
      // Replacing a puzzle is not a return to its previous browser or campaign continuation.
      this.onClose = undefined;
      this.analytics = undefined;
      this.screen = 'playing'; this.dismiss();
    }
    this.analytics = analytics;
    this.onClose = onClose;
    this.drag.destroy(); this.scene.destroy();
    this.puzzle = this.createPuzzle(layout.id);
    this.scene = new RescueScene(this.world, this.settings, this.puzzle);
    this.drag = new RescueDoorDrag(this.scene, () => this.puzzle,
      () => this.active && this.screen === 'playing' && HudModal.top === this.modal && !document.hidden);
    this.root.addChildAt(this.drag.root, this.root.getChildIndex(this.coupling.root));
    this.coupling.configure(layout);
    this.delayedDrive.configure(this.puzzle);
    this.decoy.configure(this.puzzle);
    this.exitButton.clear();
    this.best = new RescueBestReward();
    this.credited.set(0);
    this.attemptCredited.set(0);
    this.rewards.best(id, this.best.amount);
    this.resultReward.begin(this.best.amount);
    const stage = this.root.parent;
    if (stage) {
      // A distinct gameplay mode owns the HUD until the campaign resumes.
      for (const sibling of stage.children) if (sibling !== this.root && sibling.visible) {
        this.hidden.push(sibling); sibling.visible = false;
      }
      stage.setChildIndex(this.root, stage.children.length - 1);
    }
    this.root.visible = true;
    this.modal.showModal(!this.tutorial.needsRescueIntro);
    this.screen = 'playing';
    this.width = 0;
    this.layout();
    this.scene.pose(this.puzzle);
    this.showIntro();
    return true;
  }

  private showIntro() {
    if (!this.tutorial.needsRescueIntro) return;
    if (!this.intro) {
      this.intro = new RescueIntroDialog(this.kit, this.world, this.settings, () => this.tutorial.recordRescueIntro());
      this.root.addChild(this.intro.dialog.root);
    }
    this.intro.open();
    this.analytics?.introRequired();
    this.intro.update(0, this.viewHeight, this.top, this.bottom);
  }

  private dismiss() {
    if (!this.active) return;
    this.claimReward();
    this.analytics = undefined;
    this.intro?.close();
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
      const earnedReward = amount.compareTo(BigNumber.ZERO) > 0;
      done?.(earnedReward);
      if (earnedReward) this.onReward(amount);
    } finally { amount.free(); }
  }

  private startAttempt() {
    if (!this.enter(this.puzzle.layout.id)) return;
    this.best.record(this.puzzle);
    this.drag.cancel();
    const replay = this.screen === 'playing';
    if (replay) this.endAttempt('restart');
    this.attemptCredited.set(0);
    const paid = BigNumber.pool();
    try { this.resultReward.begin(this.rewards.best(this.puzzle.layout.id, paid)); }
    finally { paid.free(); }
    this.puzzle = this.createPuzzle();
    this.exitButton.clear();
    this.screen = 'playing';
    this.scene.pose(this.puzzle);
    this.coupling.pose(this.puzzle);
    this.delayedDrive.pose(this.puzzle);
    this.decoy.pose(this.puzzle, this.scene);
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
    const previous = BigNumber.pool(), grant = BigNumber.pool();
    try {
      this.rewards.best(this.puzzle.layout.id, previous);
      const paid = this.rewards.settle(this.puzzle.layout.id, this.best.amount,
        this.puzzle.rescued === this.puzzle.survivors.length && !this.puzzle.lost);
      if (paid) {
        grant.set(this.best.amount).sub(previous);
        this.credited.add(grant);
        this.attemptCredited.add(grant);
        this.resultReward.credit(grant);
      }
    } finally { previous.free(); grant.free(); }
  }

  update(dt: number) {
    if (!this.active) return;
    this.layout();
    if (!this.active) return;
    this.intro?.update(dt, this.viewHeight, this.top, this.bottom);
    if (!dt) this.drag.cancel();
    this.drag.update(this.screen === 'playing');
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
      this.coupling.pose(this.puzzle);
      this.delayedDrive.pose(this.puzzle);
      this.decoy.pose(this.puzzle, this.scene);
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
    this.scene.frame(390, this.viewHeight, this.top + 112,
      this.bottom + (this.puzzle.layout.delayedDrives?.length ? 210 : this.puzzle.layout.crankDecoy ? 200 : 180), this.puzzle);
    this.safeZone.frame(this.scene, this.puzzle.layout);
    this.coupling.frame(this.scene.regions, this.viewHeight - this.bottom - 138);
    this.delayedDrive.frame(this.scene.regions, this.viewHeight - this.bottom - 160);
    this.decoy.frame(this.scene.regions, this.viewHeight - this.bottom - 138);
    this.exitButton.layout(this.viewHeight - this.bottom - 81);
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
    activate: () => void, panel = false, height = 46, cornerScale = 1, ticket = false) {
    const face = (panel ? this.panelFace : this.face).addChild(new Container());
    const plate = this.kit.clay(face, color, x, y, width / cornerScale, height / cornerScale);
    plate.scale.set(cornerScale);
    if (ticket) {
      const content = face.addChild(new Container());
      const title = this.kit.label(content, t('Retry'), 0, 0, 17, ink, true);
      const icon = this.kit.icon(content, 'rescue-ticket', 0, 0, 28, 0xffffff);
      const cost = this.kit.label(content, '1', 0, 0, 18, ink, true);
      const contentWidth = placeInline([title, icon, cost], 0, 0, 9, .5);
      content.scale.set(Math.min(1, (width - 24) / contentWidth));
      content.position.set(x + width / 2, y + height / 2 - 2);
    } else this.label(face, text, x + width / 2, y + height / 2 - 2, 17, ink, width - 14);
    (panel ? this.panelInput : this.input).set(id, { x, y, width, height }, {
      label: text, activate,
      press: down => { face.y = down ? 2 : 0; plate.tint = down ? 0xe4e0dc : 0xffffff; },
    });
  }

  private redraw() {
    this.language = localeRevision();
    for (const parent of [this.face, this.panelFace]) for (const child of parent.removeChildren()) child.destroy({ children: true });
    this.input.begin(); this.panelInput.begin();
    const { puzzle, kit, top } = this;
    const playing = this.screen === 'playing';
    this.safeZone.refreshCopy();
    this.coupling.show(playing);
    this.delayedDrive.refreshCopy();
    this.delayedDrive.show(playing);
    this.delayedDrive.pose(puzzle);
    this.decoy.refreshCopy();
    this.decoy.show(playing);
    this.decoy.pose(puzzle, this.scene);
    this.drag.root.visible = playing;
    this.exitButton.root.visible = playing;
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
    this.label(this.face, t('Puzzle {id}', { id: puzzle.layout.id }), 195, top + 32, 28);
    this.label(this.face, t('Rescued {saved}/{total}', { saved: puzzle.rescued, total: puzzle.survivors.length }),
      195, top + 72, 17);
    if (playing) {
      const delayed = puzzle.layout.delayedDrives?.[0];
      const y = this.viewHeight - this.bottom - (delayed ? 194 : puzzle.layout.crankDecoy ? 174 : puzzle.layout.counterRotationPairs?.length ? 172 : 158);
      const hint = kit.label(this.face, puzzle.layout.crankDecoy
        ? t('Turn wheels to lure nearby zombies. A marked target holds for {seconds}s.', { seconds: puzzle.layout.crankDecoy.commitSeconds })
        : delayed
        ? t('Only {driver} drives {follower}: opposite turns, {seconds}s later.', {
          driver: String.fromCharCode(65 + delayed.driver), follower: String.fromCharCode(65 + delayed.follower), seconds: delayed.delay })
        : puzzle.layout.counterRotationPairs?.length
          ? t('Linked doors turn in opposite directions.')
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
      const amount = BigNumber.pool(), paid = BigNumber.pool();
      try {
        if (exiting) this.resultReward.preview(this.puzzle.reward, this.best.amount,
          this.rewards.best(this.puzzle.layout.id, paid), amount);
        else amount.set(this.resultReward.added);
        this.resultContent.show(this.puzzle, this.resultReward.previous, amount,
          this.width / 390 * this.panel.scale.x, this.screen);
      } finally { amount.free(); paid.free(); }
      if (this.canResume) this.button('exit', t('Exit'), 53, 423, 284, 'yellow', () => this.confirmExit(), true, 44);
      else if (!exiting && this.puzzle.lost) this.button('retry', t('Retry · 1 ticket'), 53, 423, 284, 'yellow', () => this.replay(), true, 44, 1, true);
      this.button('continue', t('Continue'), 53, this.resultPanelHeight - 61, 284, 'blue',
        () => this.canResume ? this.resume() : this.dismiss(), true, 44);
    }
    if (this.screen === 'exit') this.label(face, t('Gems are added when you finish or exit.'), 195,
      this.resultPanelHeight + 21, 12, muted, 340);
  }

  destroy() {
    this.host.removeEventListener('hud-insets', this.refreshInsets);
    this.onClose = undefined;
    this.analytics = undefined;
    if (this.active) { this.screen = 'playing'; this.dismiss(); }
    this.drag.destroy();
    this.exitButton.destroy();
    this.coupling.destroy();
    this.delayedDrive.destroy();
    this.decoy.destroy();
    this.resultContent.destroy();
    this.intro?.destroy();
    this.modal.destroy(); this.input.destroy(); this.panelInput.destroy();
    this.scene.destroy(); this.root.destroy({ children: true });
  }
}
