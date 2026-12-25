import { actionText } from './skinText';
import { eventPalette } from './eventPalette';
import type { SceneSettings } from '../../game/settings';
import type { Layout } from '../../game/stations/StationLayout';
import type { EventContent, SkinDoc } from './types';
// Optional artwork stays local to this layout. Older clients retain the underlying vehicle icons.
const airfieldIcons: Record<string, string> = {
  subway: 'quest-radar', bus: 'quest-rocket', ambulance: 'quest-pod', 'local-train': 'quest-moon', ferry: 'quest-hover',
};
export function eventStationIcon(content: EventContent, type: string) {
  if (content.venue.sceneLayoutId === 'area-51') return airfieldIcons[type];
}
/** Use the same local anchors for gameplay hit tests and the station editor. */
export function airfieldLayout(layout: Layout, version: number): Layout {
  const stations = { ...layout.stations };
  const extended = version >= 7;
  for (const [id, station] of Object.entries(stations)) {
    // The dish moved to the opposite side of the stairs in the longer airfield.
    if (station.type === 'subway') stations[id] = {
      ...station,
      landmark: { x: extended ? 2.243 : -2.243, y: 2.1, z: .396, radius: 2.06, footprintRadius: extended ? 1.18 : undefined },
    };
    if (station.type === 'bus') stations[id] = { ...station, managerSpot: { x: 2.8, z: 1.85 } };
    if (station.type === 'ambulance') stations[id] = {
      ...station,
      landmark: { x: -1.86, y: 1.54, z: 0, radius: 1.91, footprintRadius: extended ? 1.66 : undefined },
      managerSpot: { x: 3.28, z: -2.64 },
    };
    if (station.type === 'local-train') stations[id] = {
      ...station, deckHeight: 1.73, managerSpot: { x: 1.26, z: 3.25 },
    };
  }
  return { ...layout, stations };
}
export function eventVenueLevel(content: EventContent) {
  let layout = content.venue.sceneLayout;
  if (layout && content.venue.sceneLayoutId === 'area-51') layout = airfieldLayout(layout, content.skin.version);
  const elevation = content.skin.behaviorConfig?.elevation;
  const angled = typeof elevation === 'number' && elevation >= 40 && elevation <= 65;
  return {
    id: content.skin.id,
    layoutId: content.venue.sceneLayoutId ?? content.venue.layoutId,
    sceneLayout: layout && angled ? { ...layout, openingView: { ...layout.openingView, elevation } } : layout,
    stationIcon: (slot: number) => eventStationIcon(content, content.venue.stations[slot]?.type),
    translateStationName: (name: string) => actionText(content.skin, name),
    stations: content.venue.stations.map((s) => ({ id: s.stationId })),
  };
}
export function skinSceneSettings(base: SceneSettings, skin: SkinDoc): SceneSettings {
  return { ...base, ...eventPalette(skin) };
}

export const eventSceneSettings = skinSceneSettings;
