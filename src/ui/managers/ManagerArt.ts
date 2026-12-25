import outfits from './area-51.json';
import type { Message } from '../../localization';
export { percent } from '../../localization';
import { Container, Rectangle, Sprite, Texture } from 'pixi.js';
import type { ManagerDef } from '../../game/managers/ManagerEconomy';

import { loadManagerDialogCards } from './ManagerDialogCards';
import { managerIconIds, managerIconOrigin, managerIconSize, preloadPortrait } from './ManagerIconFrames';
async function createManagerArt() {
  const [image] = await Promise.all([preloadPortrait(), loadManagerDialogCards()]);
  const { source } = Texture.from(image, true);
  source.autoGarbageCollect = false;
  const icons = new Map(managerIconIds.map((id, index) => {
    const { x, y } = managerIconOrigin(index);
    const frame = new Rectangle(x, y, managerIconSize, managerIconSize);
    return [id, new Texture({ source, frame })] as const;
  }));
  portraitIcons = icons;
  return { source, icons };
}

let loading: ReturnType<typeof createManagerArt> | undefined;
export function loadManagerArt() {
  return loading ??= createManagerArt().catch(error => {
    loading = undefined;
    throw error;
  });
}

let eventSheet: Promise<void> | undefined;
export function loadEventPortraits() {
  return eventSheet ??= installEventPortraits();
}

async function installEventPortraits() {
  const image = new Image();
  image.src = new URL('./area-51.webp', import.meta.url).href;
  const [{ icons }, sheet] = await Promise.all([
    loadManagerArt(), image.decode().then(() => image, () => undefined),
  ]);
  // A failed optional download uses the human catalog counterparts for this visit.
  const eventSource = sheet && Texture.from(sheet, true).source;
  if (eventSource) eventSource.autoGarbageCollect = false;
  const { size, columns } = outfits;
  Object.entries(outfits.cast).forEach(([base, id], index) => {
    const frame = new Rectangle((index % columns) * size, Math.floor(index / columns) * size, size, size);
    const texture = eventSource ? new Texture({ source: eventSource, frame }) : icons.get(base);
    if (texture) icons.set(id, texture);
  });
  if (!eventSource) eventSheet = undefined;
}

export function scopeIcon(manager: ManagerDef) {
  if (manager.scope === 'station') return 'evac-' + manager.transports[0];
  if (manager.scope === 'group') return 'upgrade-earnings';
  return manager.scope === 'event' ? 'quest-finish' : 'upgrade-earnings';
}

export const abilities = {
  doubleGroup: 'Chance to bring up to 2× as many walkers',
  instantArrival: 'Chance to finish a trip instantly',
  highValueBonus: 'Value of walkers already worth 6×',
  highestValueBonus: 'Value of walkers already worth 26×',
  awayCapBonus: 'Offline earning time limit',
  highValueChance: 'Chance for a walker to be worth 6×',
  highestValueChance: 'Chance for a walker to be worth 26×',
} as const satisfies Partial<Record<ManagerDef['ability'], Message>>;

export const bios: Readonly<Record<string, Message>> = {
  'rail-conductor': 'Holds the subway doors for one last passenger.',
  'transit-driver': 'Knows which stop fills the back seats.',
  nasser: 'Every eighth passenger pays a 6× fare.',
  medic: 'Keeps a spare blanket on the stretcher.',
  'transit-vest': 'Can spot a late connection from the far platform.',
  'ferry-captain': 'Waits for the last bicycle to cross the gangway.',
  'ground-crew': 'Knows every signal along the line.',
  surgeon: 'Keeps a landing light on in bad weather.',
  pilot: 'Flies the morning hop, even with one passenger.',
  'army-officer': 'Has a boarding call for a full cabin.',
  bellhop: 'Reads the wind from the flag on the mast.',
  dispatcher: 'Finds a free platform before the next train arrives.',
  police: 'Times the last bus to meet the ferry.',
  candidate: 'Keeps an eye on every landing strip.',
  mayor: 'Takes the first train through town each morning.',
  firefighter: 'Knows every emergency exit in the city.',
  'smiling-president': 'Can pick a familiar face out of a packed concourse.',
  executive: 'Always has a seat waiting for a special guest.',
  astronaut: 'Still takes small steps back on Earth.',
  admiral: 'Can bring a boat alongside a flooded doorstep.',
  explorer: 'Checks the fence twice before opening the gates.',
  beekeeper: 'Watches the ash cloud from the departure gate.',
  nurse: 'Warms cold hands between departures.',
  inspector: 'Keeps a clipboard ready for unusual arrivals.',
  hazmat: 'Checks every seal before the doors open.',
  marine: 'Guides the last convoy past the fallen towers.',
  construction: 'Still knows how to operate the gates by hand.',
};

let portraitIcons: ReadonlyMap<string, Texture> | undefined;
/** The portrait icons and card art, once `loadManagerArt` has finished. */
export const loadedPortraitIcons = () => portraitIcons;
export function portrait(parent: Container, art: string, x: number, y: number, size: number) {
  const sprite = parent.addChild(new Sprite());
  sprite.anchor.set(0.5);
  sprite.position.set(x, y);
  const apply = (icons: ReadonlyMap<string, Texture>) => {
    if (sprite.destroyed) return;
    const texture = icons.get(art);
    if (!texture) return;
    sprite.texture = texture;
    sprite.scale.set(size / Math.max(texture.width, texture.height));
  };
  if (portraitIcons) apply(portraitIcons);
  else void loadManagerArt().then(({ icons }) => {
    apply(icons);
  }).catch(() => { /* The adjacent name remains readable when the portrait cannot load. */ });
}
