import { tileSize } from './HudTile';

/**
 * The two HUD tile columns of Figma's "Campaign HUD · Reference layout" (1059:130943), in HUD units.
 * See docs/hud-widget-rules.md. Left: offers and the shop. Right: feature buttons and the event entry.
 */
export const hudColumns = {
  left: 16,
  right: 390 - 16 - tileSize,
  /** The top band sits this far below the task cards. */
  bandGap: 8,
  /** Stacked tiles are this far apart, top to top. */
  pitch: 64,
  /** The lowest slot ends this far above the door dock. */
  dockGap: 11,
  /** The balloon offer's capsule and the event entry sit this far below the top band. */
  balloonDrop: 64,
  eventDrop: 64,
} as const;

/** Centre line of a column, for tiles wider than 48. */
export const columnCenter = (side: 'left' | 'right') => (side === 'left' ? hudColumns.left : hudColumns.right) + tileSize / 2;

/** The top of the lowest stacked slot, from the painted top edge of the door dock. */
export function lowestSlotTop(dockTop: number) {
  return dockTop - hudColumns.dockGap - tileSize;
}

export type StackedTile = {
  /** Whether the tile shows. A hidden tile leaves no gap. */
  readonly shown: boolean;
  /** How far the tile reaches below its top, including a hanging status pill or name. */
  readonly height: number;
  /** How far the tile reaches above its top, such as a countdown over a larger offer tile. */
  readonly rise?: number;
  /** Places the tile's top-left at `top`; the column decides x. */
  place(top: number): void;
};

/**
 * Stacks `tiles`, listed bottom first, upwards from `lowest` on the 64 rhythm. A tile whose hanging part would
 * cover the tile below moves up by the overlap plus 3. Returns the highest point the column reaches.
 */
export function stackColumn(tiles: readonly StackedTile[], lowest: number) {
  let below: number | undefined, reach = 0;
  for (const tile of tiles) {
    if (!tile.shown) continue;
    let top = below === undefined ? lowest : below - hudColumns.pitch;
    if (below !== undefined) {
      const overlap = top + tile.height - (below - reach);
      if (overlap > 0) top -= overlap + 3;
    }
    tile.place(top);
    below = top;
    reach = tile.rise ?? 0;
  }
  return below === undefined ? lowest + hudColumns.pitch : below - reach;
}
