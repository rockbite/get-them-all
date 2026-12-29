import { rescueLayouts } from '../../game/minigame/RescueLayout';

/** Shared by the asset baker and the live map; coordinates are in the 390-unit HUD. */
export const rescueRoadWidth = 390;
export const rescueGateWidth = 128;
export const rescueGateHeight = 102;
export const rescueScoreHeight = 44;
export const rescueRoadLevelSpacing = 160;
export const rescueRoadHeight = 80 + rescueLayouts.length * rescueRoadLevelSpacing;
// One complete right/left wave per tile lets the atlas share identical middle sections.
export const rescueRoadTileHeight = rescueRoadLevelSpacing * 2;

export function rescueRoadStop(index: number) {
  return {
    x: index % 2 === 0 ? 286 : 92,
    y: rescueRoadHeight - 64 - index * rescueRoadLevelSpacing,
  };
}
