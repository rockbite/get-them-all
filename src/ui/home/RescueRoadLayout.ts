/** Shared by the asset baker and the live map; coordinates are in the 390-unit HUD. */
export const rescueRoadWidth = 390;
export const rescueRoadHeight = 2640;
export const rescueGateWidth = 128;
export const rescueGateHeight = 102;
export const rescueScoreHeight = 44;
export const rescueRoadLevelSpacing = 160;
// One bend per tile: the atlas shares the identical middle sections whether the number of levels is odd or even.
export const rescueRoadTileHeight = rescueRoadLevelSpacing;

export function rescueRoadStop(index: number) {
  return {
    x: index % 2 === 0 ? 286 : 92,
    y: rescueRoadHeight - 64 - index * rescueRoadLevelSpacing,
  };
}
