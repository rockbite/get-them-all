import legacyColors from './legacySleepingColors.json';
import type { SkinDoc } from './types';

// Occurrences already on the calendar keep their immutable skin. New skins own this color directly.
const pinnedColors: Readonly<Record<string, string>> = legacyColors;
export function eventPalette(skin: SkinDoc): Omit<SkinDoc['scene'], 'restingSpacing'> {
  const { restingSpacing: _spacing, ...colors } = skin.scene;
  if (colors.sleepingHumanColor || !pinnedColors[skin.id]) return colors;
  return { ...colors, sleepingHumanColor: pinnedColors[skin.id] };
}
