import { tContent } from '../../localization';
import { Container, Rectangle, type Renderer, type Texture } from 'pixi.js';
import { CanvasTexture, SRGBColorSpace } from 'three';
import type { ManagerDef, ManagerRarity } from '../../game/managers/ManagerEconomy';
import type { HudKit } from '../HudKit';
import { rewardTile, type RewardTileArt } from '../rewards/RewardWidget';
import { cardHeight, cardWidth, inventoryTile } from '../managers/InventoryTile';
import { loadManagerArt, scopeIcon } from '../managers/ManagerArt';

export interface RewardCardData {
  manager: ManagerDef;
  /** What the box gave: "×2", or the cash a maxed manager's card turns into. */
  reward: string;
  /** The manager's level, or 0 when it is not owned yet or unknown. */
  level: number;
}

// The card art carries Figma's shadow: five units either side, three above and seven below. A texture keeps all of it.
const shadowLeft = 5, shadowTop = 3, textureWidth = cardWidth + 10, textureHeight = cardHeight + 10;

/** Figma Card/Manager (15:205), the approved collection card at 112 × 134 from (0, 0), showing a box reward. */
export function rewardCard(kit: HudKit, parent: Container, { manager, reward, level }: RewardCardData,
  icons: ReadonlyMap<string, Texture>) {
  managerRewardCard(kit, parent, {
    name: tContent(manager.name), rarity: manager.rarity, texture: icons.get(manager.id), stationIcon: scopeIcon(manager), level, reward,
  });
}

export interface ManagerRewardArt {
  name: string;
  rarity: ManagerRarity;
  texture?: Texture;
  stationIcon: string | { icon: string; tint: number };
  level: number;
  reward: string;
}

/** The approved Manager card for any manager, campaign or event, with the reward in its count bar. */
export function managerRewardCard(kit: HudKit, parent: Container, art: ManagerRewardArt) {
  inventoryTile(kit, parent, { ...art, cards: 0, requiredCards: 1, canUpgrade: false, locked: false });
}

/** Rewards without progress, such as currencies, keep their Figma reward tile, centred in a Manager card's slot. */
const slotTileSize = 96;
export function slotRewardTile(kit: HudKit, parent: Container, art: RewardTileArt) {
  // The tile and its caption under it, 18 units, centred on the 112 × 134 card.
  rewardTile(kit, parent, art, slotTileSize).position.set((cardWidth - slotTileSize) / 2, (cardHeight - slotTileSize - 18) / 2);
}

/** A reward tile for the carton, snapshotted as it rose before the Manager cards: a 67-unit tile in an 88 × 99 frame. */
export function tileTexture(kit: HudKit, renderer: Renderer, art: RewardTileArt) {
  const card = new Container();
  try {
    rewardTile(kit, card, art, 67).position.set(10.5, 6);
    const canvas = renderer.extract.canvas({ target: card, frame: new Rectangle(0, 0, 88, 99), resolution: 4, antialias: false });
    const texture = new CanvasTexture(canvas as HTMLCanvasElement);
    texture.colorSpace = SRGBColorSpace;
    return texture;
  } finally {
    card.destroy({ children: true });
  }
}

/** Render once per draw: a card drawn from (0, 0) and its shadow, by the HUD, for the carton's sprite. */
export function cardTexture(renderer: Renderer, draw: (card: Container) => void) {
  const card = new Container();
  try {
    draw(card.addChild(new Container({ x: shadowLeft, y: shadowTop })));
    const canvas = renderer.extract.canvas({
      target: card, frame: new Rectangle(0, 0, textureWidth, textureHeight), resolution: 4, antialias: false,
    });
    const texture = new CanvasTexture(canvas as HTMLCanvasElement);
    texture.colorSpace = SRGBColorSpace;
    return texture;
  } finally {
    card.destroy({ children: true });
  }
}

/** The approved Manager card for a campaign draw, as a texture for the carton. */
export async function rewardTexture(kit: HudKit, renderer: Renderer, data: RewardCardData) {
  const { icons } = await loadManagerArt();
  return cardTexture(renderer, card => rewardCard(kit, card, data, icons));
}
