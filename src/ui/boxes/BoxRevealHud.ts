import { t, tContent, localeRevision } from '../../localization';
import { Container, type Renderer } from 'pixi.js';
import { SRGBColorSpace, type WebGPURenderer } from 'three/webgpu';
import type { GameSession } from '../../game/GameSession';
import type { BigNumber } from '../../game-data/BigNumber';
import { formatRings } from '../../game-data/formatAmount';
import { cappedCardCash, managerDef } from '../../game/managers/ManagerEconomy';
import { campaignBoxNames, type CampaignBox, boxRules } from '../../game/boxes/BoxOffers';
import { HudModal } from '../HudModal';
import { HudInput } from '../HudInput';
import { loadedPortraitIcons } from '../managers/ManagerArt';
import { HudKit, ink } from '../HudKit';
import { BoxRewardGrid } from './BoxRewardGrid';
import { BoxOpeningScene } from './BoxOpeningScene';
import { BoxBackdrop } from './BoxBackdrop';
import { backdropTwinkles, revealTitle, RisingTwinkles } from './BoxRevealArt';
import { slotRewardTile, rewardCard, rewardTexture, type RewardCardData } from './RewardCard';
import { playResourceSound, type ResourceKind } from '../../audio/ResourceSound';
import type { RingFlyout } from '../RingFlyout';

type BoxContents = { cards: readonly string[]; cash: BigNumber };
// The risen card's sprite height in the carton's world units, so the card itself is Figma's 187 units tall.
const risenCardHeight = 2.13;

export class BoxRevealHud {
  readonly root = new Container({ label: 'Box rewards' });
  private readonly modal = new HudModal(this.root, () => this.summary(), 'fullscreen');
  private readonly art = this.root.addChild(new Container());
  private readonly twinkles: RisingTwinkles;
  private readonly input: HudInput;
  /** Figma's lavender-to-aqua light, behind the carton and the received cards. */
  private readonly backdrop = new BoxBackdrop();
  private scene?: BoxOpeningScene;
  private done?: () => void;
  private cards: readonly string[] = [];
  private copies?: ReadonlyMap<string,number>;
  private contents?: BoxContents;
  private get hasCash() { return !!this.contents && this.contents.cash.compareToNumber(0) > 0; }
  private type: CampaignBox = 'small';
  private index = 0;
  private state: 'loading' | 'rising' | 'ready' | 'summary' = 'loading';
  private grid?: BoxRewardGrid;
  private hint?: ReturnType<HudKit['label']>;
  private tapPulse = 0;
  private pressedReady = false;
  private readonly reduced = matchMedia('(prefers-reduced-motion: reduce)');
  private layoutKey = '';
  private height = 1;
  private top = 0;
  private bottom = 0;
  get active() {
    return this.modal.open;
  }

  constructor(
    private readonly kit: HudKit,
    private readonly renderer: Renderer,
    private readonly game?: Pick<GameSession,'managerCard'>,
    private readonly cashFlight?: RingFlyout
  ) {
    this.root.visible = false;
    this.twinkles = new RisingTwinkles(kit);
    this.root.addChildAt(this.twinkles.root, this.root.getChildIndex(this.art) + 1);
    this.input = new HudInput(this.root);
  }

  open(type: CampaignBox, cards: readonly string[], done: () => void, copies?: ReadonlyMap<string,number>) {
    if (!cards.length) {
      done();
      return;
    }
    this.copies = copies;
    this.contents = undefined;
    this.begin(type, cards, done);
  }

  /** Open straight to the contents recorded when an offer box was granted. */
  openContents(type: CampaignBox, contents: BoxContents, done: () => void) {
    this.copies = undefined;
    this.contents = contents;
    this.begin(type, contents.cards, done);
  }

  private begin(type: CampaignBox, cards: readonly string[], done: () => void) {
    this.cards = cards;
    this.type = type;
    this.done = done;
    this.tapPulse = 0;
    this.index = 0;
    this.root.visible = true;
    this.modal.showModal();
    this.nextBox();
  }

  private nextBox() {
    this.scene?.dispose();
    this.state = 'loading';
    this.layoutKey = '';
    const scene = (this.scene = new BoxOpeningScene(this.type, this.backdrop));
    void scene
      .load(() => this.contents ? this.summary() : this.showCard())
      .catch(() => {
        if (this.scene === scene) {
          this.summary();
        }
      });
  }

  private cashPayout(id: string, count: number) {
    if (this.contents) return undefined;
    const card = this.game?.managerCard(id);
    return card && card.level === card.maxLevel ? t('+{amount} cash', { amount: formatRings(cappedCardCash(id, count)) }) : undefined;
  }
  /** The approved Manager card for a draw: what the box gave, and the manager's level when the campaign knows it. */
  private cardData(index: number): RewardCardData {
    const id = this.cards[index];
    const copies = this.copies?.get(id);
    return {
      manager: managerDef(id), level: this.game?.managerCard(id).level ?? 0,
      reward: copies !== undefined ? '×' + copies : this.cashPayout(id, 1) ?? '×1',
    };
  }
  private resource(index: number): ResourceKind {
    if (this.contents) return index === this.cards.length ? 'cash' : 'managerCards';
    return !this.copies?.has(this.cards[index]) && this.cashPayout(this.cards[index], 1) ? 'cash' : 'managerCards';
  }
  private showCard() {
    const scene = this.scene!;
    this.state = 'rising';
    this.layoutKey = '';
    const index = this.index;
    void scene
      .showTexture(
        () => rewardTexture(this.kit, this.renderer, this.cardData(index)),
        () => {
          if (this.scene === scene) {
            this.state = 'ready';
            this.layoutKey = '';
          }
        },
        this.resource(index),
        risenCardHeight
      )
      .catch(() => {
        if (this.scene === scene) this.summary();
      });
  }

  private collect() {
    if (this.state !== 'ready') return;
    playResourceSound(this.resource(this.index), 'collect');
    this.index++;
    if (this.index === this.cards.length) {
      this.summary();
      return;
    }
    if (this.index % boxRules[this.type].draws === 0) this.nextBox();
    else this.showCard();
  }

  private summary() {
    if (this.state === 'summary') {
      if (this.grid?.ready) this.finish();
      else this.grid?.advance();
      return;
    }
    this.state = 'summary';
    this.layoutKey = '';
    this.scene?.dispose();
    this.scene = undefined;
    this.grid = new BoxRewardGrid(this.kit, this.cards.length + (this.hasCash ? 1 : 0), (front, index) => {
      if (this.contents && index === this.cards.length) {
        // The offer's cash keeps its reward tile beside the Manager cards.
        const caption = t('+{amount} cash', { amount: formatRings(this.contents.cash) });
        slotRewardTile(this.kit, front, { name: t('Cash'), icon: 'cash', badge: '+' + formatRings(this.contents.cash) });
        return caption;
      }
      const data = this.cardData(index);
      rewardCard(this.kit, front, data, loadedPortraitIcons() ?? new Map());
      return tContent(data.manager.name) + ', ' + data.reward;
    }, index => playResourceSound(this.resource(index), 'drop'), true);
    this.root.addChildAt(this.grid.root, this.root.getChildIndex(this.art) + 1);
  }

  private finish() {
    const resources = new Set(this.cards.slice(this.index).map((_, i) => this.resource(this.index + i)));
    if (this.hasCash) resources.add('cash');
    const { cashFlight, grid, contents } = this;
    if (cashFlight && grid) {
      this.cards.forEach((id, i) => {
        if (this.resource(i) === 'cash') cashFlight.play(grid.rewardTile(i), cappedCardCash(id, 1));
      });
      if (contents && this.hasCash) cashFlight.play(grid.rewardTile(this.cards.length), contents.cash);
      resources.delete('cash');
    }
    for (const resource of resources) playResourceSound(resource, 'collect');
    this.grid?.root.destroy({ children: true });
    this.grid = undefined;
    this.scene?.dispose();
    this.scene = undefined;
    this.twinkles.hide();
    this.root.visible = false;
    this.modal.close();
    const done = this.done;
    this.done = undefined;
    done?.();
  }

  /** While the reveal owns the screen, the world GPU draws the carton instead of the venue. */
  render(renderer: WebGPURenderer, dt: number) {
    if (!this.active) return false;
    if (!this.scene) {
      if (this.state !== 'summary') return false;
      this.backdrop.render(renderer);
      return true;
    }
    const scene = this.scene;
    scene.resize(renderer.domElement.width, renderer.domElement.height);
    // The risen card stays clear of the title and its count pill, which end 129 units below the safe top.
    scene.limitCardTop(1 - 2 * (this.top + 135) / this.height);
    scene.update(dt);
    if (this.scene !== scene) return false;
    const colorSpace = renderer.outputColorSpace;
    try {
      renderer.outputColorSpace = SRGBColorSpace;
      renderer.render(scene.scene, scene.camera);
    } finally {
      renderer.outputColorSpace = colorSpace;
    }
    return true;
  }

  update(dt: number, height: number, scale: number, top: number, bottom: number) {
    this.height = height;
    this.top = top;
    this.bottom = bottom;
    if (!this.active) return;
    this.grid?.update(dt);
    this.tapPulse = Math.max(0, this.tapPulse - dt / 0.14);
    this.twinkles.update(dt, height, this.state === 'ready', this.reduced.matches);
    const key = [localeRevision(), this.state, this.index, this.grid?.ready, height, scale, top, bottom].join('/');
    if (this.layoutKey !== key) this.layout(key, scale);
    if (this.hint) {
      this.hint.scale.set(this.reduced.matches ? 1 : 1 + this.tapPulse * 0.08);
      this.hint.tint = this.tapPulse > 0.35 ? 0x265e55 : ink;
    }
  }

  private layout(key: string, scale: number) {
    this.layoutKey = key;
    this.hint = undefined;
    for (const child of this.art.removeChildren()) child.destroy({ children: true });
    this.input.begin(scale);
    backdropTwinkles(this.kit, this.art, this.height);
    if (this.grid) this.grid.drawSummary(this.art, this.input, this.contents ? t('Rewards received') : t('Cards received'),
      this.height, this.top, this.bottom, () => this.finish());
    else this.drawOpening();
    this.input.end();
  }

  /**
   * Figma "Box reveal · Tap to open / Tap to collect" (1054:104875, 1054:104902): the white title and the draw count
   * pill at the top, the prompt and "Show all" near the bottom, over the carton.
   */
  private drawOpening() {
    const { kit, art: root, top, height, bottom } = this,
      draws = boxRules[this.type].draws;
    const count = Math.ceil(this.cards.length / draws);
    revealTitle(kit, root, campaignBoxNames[this.type] + (count > 1 ? ' ' + (1 + Math.floor(this.index / draws)) + ' / ' + count : ''),
      195, top + 75);
    if (this.contents) {
      this.input.set('reveal-box-contents', { x: 0, y: 0, width: 390, height },
        { label: t('Reveal all'), activate: () => this.summary() });
      return;
    }
    // Figma's 80 × 30 cream pill with the draw within this box in 20-unit Black.
    kit.pill(root, 155, top + 99, 80, 30);
    const drawCount = kit.label(root, (this.index % draws) + 1 + ' / ' + Math.min(draws, this.cards.length - Math.floor(this.index / draws) * draws),
      195, top + 113, 20, ink, 'black', .5);
    drawCount.scale.set(Math.min(1, 68 / Math.max(1, drawCount.width)));
    const ready = this.state === 'ready';
    // Figma: the prompt's centre 115 above the bottom, "Show all" 40 below it.
    const y = height - bottom - 115;
    const prompt = ready ? t('Tap to collect') : this.state === 'loading' ? t('Tap to open') : t('Tap to reveal');
    this.hint = kit.label(root, prompt, 195, y, 30, ink, 'black', 0.5);
    this.hint.scale.set(Math.min(1, 358 / Math.max(1, this.hint.width)));
    this.input.set(
      'collect-card', { x: 0, y: 0, width: 390, height },
      {
        label: ready ? t('Collect {name}', { name: tContent(managerDef(this.cards[this.index]).name) }) : prompt,
        press: down => {
          if (down) {
            this.pressedReady = this.state === 'ready';
            this.tapPulse = 1;
          }
        },
        activate: () => {
          if (this.state === 'loading') this.scene?.openNow();
          else if (this.state === 'rising') this.scene?.landCard();
          else if (this.pressedReady) this.collect();
        },
      }
    );
    if (this.index < this.cards.length - 1) {
      const title = count > 1 ? t('Show all {count} cards', { count: this.cards.length }) : t('Show all cards');
      const all = kit.label(root, title, 195, y + 40, 16, ink, true, 0.5);
      all.alpha = .65;
      this.input.set(
        'all-box-cards',
        { x: 94, y: y + 40 - 22.5, width: 202, height: 45 },
        { label: title, activate: () => this.summary() }
      );
    }
  }

  destroy() {
    this.done = undefined;
    this.scene?.dispose();
    this.modal.destroy();
    this.input.destroy();
    this.root.destroy({ children: true });
  }
}
