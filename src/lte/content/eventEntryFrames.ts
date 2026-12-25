// A URL rather than a `?url` import, so Node tests can load this module as well as Vite.
const godzillaEntryUrl = new URL('./entryArt/godzilla-evacuation.webp', import.meta.url).href;

/**
 * How each event's art sits in the campaign HUD's event entry, from Figma "Art · Event illustrations (from game
 * files)" (1193:9047). The entry is a 62-unit capsule; the art is a square `size` units across whose top-left is
 * at (`left`, `top`) in the capsule, drawn mirrored when `mirror` is set. Units are HUD units.
 */
export interface EventEntryFrame {
  readonly left: number;
  readonly top: number;
  readonly size: number;
  readonly mirror: boolean;
  /** Art shipped with the game that replaces the event's server icon in the entry. */
  readonly art?: string;
}

/** The capsule: 62 units square with Figma's alternating 12 and 24 corners. */
export const entryCapsule = { size: 62, corners: { topLeft: 12, topRight: 24, bottomRight: 12, bottomLeft: 24 } } as const;

/** Events without their own frame: the 70-unit art centred on the capsule, as most Figma entries draw it. */
const centred: EventEntryFrame = { left: -4, top: -4, size: 70, mirror: false };

const frames: Partial<Record<string, EventEntryFrame>> = {
  // Monster Evacuation shows Figma's "Art/event-strike-action" city scene, cropped and mirrored ahead of time.
  'godzilla-evacuation': { left: 0, top: 0, size: 62, mirror: false, art: godzillaEntryUrl },
  'alien-pickup': { left: -4, top: -4, size: 70, mirror: true },
  'dinosaur-breakout': { left: 0, top: 0, size: 70, mirror: false },
  'flash-freeze': centred,
  'moonfall': centred,
  'pandemic-evacuation': { left: 0, top: -4, size: 70, mirror: true },
  'robot-uprising': { left: -2, top: -2, size: 70, mirror: true },
  'the-great-flood': { left: 0, top: -4, size: 70, mirror: true },
  'volcano-evacuation': centred,
  'zombie-outbreak': { left: -3, top: -5, size: 70, mirror: true },
};

export const eventEntryFrame = (skinId: string): EventEntryFrame => frames[skinId] ?? centred;

/** The picture an event's entry shows: the game's own art when it has one, otherwise the server icon. */
export async function eventEntryArt(skinId: string, serverIcon: () => Promise<Blob>): Promise<Blob> {
  const art = eventEntryFrame(skinId).art;
  if (!art) return serverIcon();
  const response = await fetch(art);
  if (!response.ok) throw Error('Event entry art HTTP ' + response.status);
  return response.blob();
}
