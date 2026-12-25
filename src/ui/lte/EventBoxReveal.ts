import { t, localeRevision } from '../../localization';
import { Container, type Renderer } from 'pixi.js';
import { SRGBColorSpace, type WebGPURenderer } from 'three/webgpu';
import type { EventReward, BoxOpening } from '../../lte/economy/EventReadModel';
import { crateArt } from '../../lte/crateArt';
import { BoxRewardGrid } from '../boxes/BoxRewardGrid';
import { BoxOpeningScene } from '../boxes/BoxOpeningScene';
import { BoxBackdrop } from '../boxes/BoxBackdrop';
import { backdropTwinkles, revealTitle, RisingTwinkles } from '../boxes/BoxRevealArt';
import { cardTexture, managerRewardCard, slotRewardTile, tileTexture, type ManagerRewardArt } from '../boxes/RewardCard';
import type { RewardTileArt } from '../rewards/RewardWidget';
import { loadedPortraitIcons, loadManagerArt } from '../managers/ManagerArt';
import { HudKit, ink } from '../HudKit';
import { HudModal } from '../HudModal';
import { HudInput } from '../HudInput';
import { eventResource, playResourceSound } from '../../audio/ResourceSound';

/** A box reward as a reveal card: the approved Manager card for managers, the existing reward tile for everything else. */
export type EventRewardCard =
  | { manager: Omit<ManagerRewardArt, 'texture'> & { art: string } }
  | { tile: RewardTileArt };

// The risen card's sprite height in the carton's world units, as in the campaign reveal: Figma's 187-unit card.
const risenCardHeight = 2.13;

/** The event's crate reveal, in the campaign reveal's Figma design (1054:104875): same light, title, prompts and cards. */
export class EventBoxReveal {
  readonly root = new Container({ label: 'Event box' });
  private readonly modal = new HudModal(this.root, () => this.summary(), 'fullscreen');
  private readonly face = this.root.addChild(new Container());
  private readonly twinkles: RisingTwinkles;
  private readonly input = new HudInput(this.root);
  private readonly backdrop = new BoxBackdrop();
  private scene?: BoxOpeningScene;
  private box?: BoxOpening;
  private grid?: BoxRewardGrid;
  private index = 0;
  private state: 'opening' | 'rising' | 'ready' = 'opening';
  private key = '';
  private pressedReady = false;
  private hint?: ReturnType<HudKit['label']>;
  private tapPulse = 0;
  private readonly reduced = matchMedia('(prefers-reduced-motion: reduce)');
  private height = 1;
  private top = 0;
  constructor(
    private readonly kit: HudKit,
    private readonly renderer: Renderer,
    private readonly describe: (r: EventReward) => EventRewardCard,
    private readonly inspect: (reward: EventReward, source: Container) => void,
    private readonly fly: (reward: EventReward, source: Container) => void
  ) {
    this.root.visible = false;
    this.twinkles = new RisingTwinkles(kit);
    this.root.addChildAt(this.twinkles.root, this.root.getChildIndex(this.face) + 1);
  }
  get active() {
    return this.modal.open;
  }
  open(box: BoxOpening) {
    this.close();
    if (!box.rewards.length) return;
    this.box = box;
    this.index = 0;
    this.state = 'opening';
    this.tapPulse = 0;
    const scene = (this.scene = new BoxOpeningScene(crateArt(box.boxKind).carton, this.backdrop));
    this.root.visible = true;
    this.modal.showModal();
    void scene
      .load(() => this.next())
      .catch(() => {
        if (this.scene === scene) this.summary();
      });
  }
  /** Draw a reward's card from (0, 0). Returns its accessible label. */
  private drawCard(parent: Container, r: EventReward, icons: ReadonlyMap<string, import('pixi.js').Texture>) {
    const card = this.describe(r);
    if ('manager' in card) {
      managerRewardCard(this.kit, parent, { ...card.manager, texture: icons.get(card.manager.art) });
      return card.manager.name + ', ' + card.manager.reward;
    }
    slotRewardTile(this.kit, parent, card.tile);
    return card.tile.name + ', ' + card.tile.badge;
  }
  private async texture(r: EventReward) {
    const card = this.describe(r);
    if ('tile' in card) return tileTexture(this.kit, this.renderer, card.tile);
    const { icons } = await loadManagerArt();
    return cardTexture(this.renderer, parent => this.drawCard(parent, r, icons));
  }
  private next() {
    const scene = this.scene,
      r = this.box?.rewards[this.index];
    if (!scene || !r) {
      this.summary();
      return;
    }
    this.state = 'rising';
    void scene
      .showTexture(() => this.texture(r), () => {
        if (this.scene === scene) this.state = 'ready';
      }, eventResource(r.kind), 'manager' in this.describe(r) ? risenCardHeight : undefined)
      .catch(() => {
        if (this.scene === scene) this.summary();
      });
  }
  private summary() {
    const box = this.box;
    if (!box) return;
    if (this.grid) {
      if (this.grid.ready) this.collectAll();
      else this.grid.advance();
      return;
    }
    this.scene?.dispose();
    this.scene = undefined;
    this.grid = new BoxRewardGrid(this.kit, box.rewards.length,
      (front, index) => this.drawCard(front, box.rewards[index], loadedPortraitIcons() ?? new Map()),
      index => playResourceSound(eventResource(box.rewards[index].kind), 'drop'), true);
    this.root.addChildAt(this.grid.root, this.root.getChildIndex(this.face) + 1);
    this.key = '';
  }
  private collectAll() {
    const { box, grid } = this;
    if (!box || !grid) return;
    const sounds = new Set<ReturnType<typeof eventResource>>();
    box.rewards.forEach((reward, i) => {
      if (reward.kind === 'gems' || reward.kind === 'blue-cash' || reward.kind === 'event-rings') {
        this.fly(reward, grid.rewardTile(i));
      } else if (i >= this.index) sounds.add(eventResource(reward.kind));
    });
    for (const resource of sounds) playResourceSound(resource, 'collect');
    this.close();
  }
  close() {
    this.grid?.root.destroy({ children: true });
    this.grid = undefined;
    this.scene?.dispose();
    this.scene = undefined;
    this.box = undefined;
    this.key = '';
    this.hint = undefined;
    this.twinkles.hide();
    this.modal.close();
    this.root.visible = false;
  }
  update(dt: number, height: number, top: number, bottom: number) {
    this.height = height;
    this.top = top;
    if (!this.box) return;
    this.grid?.update(dt);
    this.tapPulse = Math.max(0, this.tapPulse - dt / 0.14);
    this.twinkles.update(dt, height, !this.grid && this.state === 'ready', this.reduced.matches);
    if (this.hint) {
      this.hint.scale.set((this.reduced.matches ? 1 : 1 + this.tapPulse * 0.08) * this.hintFit);
      this.hint.tint = this.tapPulse > 0.35 ? 0x265e55 : ink;
    }
    const key = [localeRevision(), this.grid?.ready, height, top, bottom, this.state, this.index].join('/');
    if (key === this.key) return;
    this.key = key;
    const face = this.face,
      kit = this.kit,
      box = this.box;
    this.hint = undefined;
    face.removeChildren().forEach((c) => c.destroy({ children: true }));
    this.input.begin();
    backdropTwinkles(kit, face, height);
    if (this.grid) {
      this.grid.drawSummary(face, this.input, t('Rewards received'), height, top, bottom, () => this.collectAll(),
        (index, source) => this.inspect(box.rewards[index], source));
      this.input.end();
      return;
    }
    // Figma "Box reveal · Tap to open / Tap to collect": the white title and the reward count pill at the top.
    revealTitle(kit, face, crateArt(box.boxKind).title, 195, top + 75);
    kit.pill(face, 155, top + 99, 80, 30);
    const count = kit.label(face, this.index + 1 + ' / ' + box.rewards.length, 195, top + 113, 20, ink, 'black', .5);
    count.scale.set(Math.min(1, 68 / Math.max(1, count.width)));
    const ready = this.state === 'ready';
    // The prompt's centre 115 above the bottom, "Show all cards" 40 below it.
    const y = height - bottom - 115,
      prompt = this.state === 'opening' ? t('Tap to open') : ready ? t('Tap to collect') : t('Tap to reveal');
    this.hint = kit.label(face, prompt, 195, y, 30, ink, 'black', 0.5);
    this.hintFit = Math.min(1, 358 / Math.max(1, this.hint.width));
    this.hint.scale.set(this.hintFit);
    this.input.set(
      'collect-card',
      { x: 0, y: 0, width: 390, height },
      {
        label: prompt,
        press: (down) => {
          if (!down) return;
          this.pressedReady = this.state === 'ready';
          this.tapPulse = 1;
        },
        activate: () => {
          if (this.state === 'opening') this.scene?.openNow();
          else if (this.state === 'rising') this.scene?.landCard();
          else if (this.pressedReady) {
            playResourceSound(eventResource(box.rewards[this.index].kind), 'collect');
            this.index++;
            this.next();
          }
        },
      }
    );
    if (this.index < box.rewards.length - 1) {
      const all = kit.label(face, t('Show all cards'), 195, y + 40, 16, ink, true, 0.5);
      all.alpha = .65;
      this.input.set(
        'all-cards',
        { x: 94, y: y + 40 - 22.5, width: 202, height: 45 },
        { label: t('Show all cards'), activate: () => this.summary() }
      );
    }
    this.input.end();
  }
  private hintFit = 1;
  render(renderer: WebGPURenderer, dt: number) {
    if (!this.box) return false;
    const scene = this.scene;
    if (!scene) {
      if (!this.grid) return false;
      this.backdrop.render(renderer);
      return true;
    }
    scene.resize(renderer.domElement.width, renderer.domElement.height);
    // The risen card stays clear of the title and its count pill.
    scene.limitCardTop(1 - 2 * (this.top + 135) / this.height);
    scene.update(dt);
    if (scene !== this.scene) return false;
    const previous = renderer.outputColorSpace;
    try {
      renderer.outputColorSpace = SRGBColorSpace;
      renderer.render(scene.scene, scene.camera);
    } finally {
      renderer.outputColorSpace = previous;
    }
    return true;
  }
  destroy() {
    this.close();
    this.backdrop.dispose();
    this.modal.destroy();
    this.input.destroy();
    this.root.destroy({ children: true });
  }
}
