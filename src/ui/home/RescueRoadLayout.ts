/** Shared by the asset baker and the live map; coordinates are in the 390-unit HUD. */
export const rescueRoadWidth = 390;
export const rescueRoadHeight = 4240;
/** The live map is one texture, and many GPUs allow at most 8192 pixels a side: a longer road is drawn a little coarser. */
export const rescueRoadResolution = Math.min(2, Math.floor(8192 / rescueRoadHeight * 10) / 10);
export const rescueGateWidth = 128;
export const rescueGateHeight = 102;
export const rescueScoreHeight = 44;
export const rescueRoadLevelSpacing = 160;
// One complete right/left wave per tile lets the atlas share identical middle sections.
export const rescueRoadTileHeight = rescueRoadLevelSpacing * 2;

export function rescueRoadStop(index: number) {
  return {
    x: index % 2 === 0 ? 286 : 92,
    y: rescueRoadHeight - 64 - index * rescueRoadLevelSpacing,
  };
}
