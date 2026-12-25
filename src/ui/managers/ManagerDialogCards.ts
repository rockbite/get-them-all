import { Rectangle, Texture } from 'pixi.js';
import { managerRarities, type ManagerRarity } from '../../game/managers/ManagerRarity';

const atlasUrl = new URL('./manager-dialog-cards.png', import.meta.url).href;
const collectionUrl = new URL('./manager-collection-cards.png', import.meta.url).href;

const width = 208, height = 228, stride = 212;
const textures = new Map<ManagerRarity, Texture>();
let stat: Texture | undefined;
let level: Texture | undefined;
let loading: Promise<void> | undefined;

export type CollectionCardState = 'progress' | 'ready' | 'locked';
const states = ['progress', 'ready', 'locked'] as const;
const collection = new Map<string, Texture>();

async function atlasSource(url: string) {
  const img = new Image();
  img.src = url;
  await img.decode();
  const { source } = Texture.from(img, true);
  source.autoGarbageCollect = false;
  return source;
}

/** 2× transparent art only. Each cell includes Figma's (5, 3) shadow overflow. */
export function loadManagerDialogCards() {
  return loading ??= (async () => {
    const [source, cards] = await Promise.all([atlasSource(atlasUrl), atlasSource(collectionUrl)]);
    stat = new Texture({ source, frame: new Rectangle(0, 232, 620, 106) });
    level = new Texture({ source, frame: new Rectangle(624, 232, 408, 106) });
    managerRarities.forEach((rarity, i) => {
      textures.set(rarity, new Texture({ source, frame: new Rectangle(i * stride, 0, width, height) }));
      // Card/Manager variants at 112 × 134 with their shadow: surface, rarity art, level chip and count bar.
      states.forEach((state, row) => collection.set(rarity + state,
        new Texture({ source: cards, frame: new Rectangle(i * 248, row * 292, 244, 288) })));
    });
  })().catch(error => {
    loading = undefined;
    throw error;
  });
}

export function managerDialogCardTexture(rarity: ManagerRarity) {
  return textures.get(rarity) ?? Texture.EMPTY;
}

export function managerCollectionCardTexture(rarity: ManagerRarity, state: CollectionCardState) {
  return collection.get(rarity + state) ?? Texture.EMPTY;
}

export function managerDialogStatTexture(compact: boolean) {
  return (compact ? level : stat) ?? Texture.EMPTY;
}
