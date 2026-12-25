import assignments from '../../game/data/event-scene-layouts.json';
import catalog from '../../game/data/station-layouts.json';
import type { Layout } from '../../game/stations/StationLayout';
import type { EventContent } from './types';

const scenes: Record<string, Layout> = catalog;
const bindings: Record<string, { layoutId: string; previewOnly: boolean }> = assignments;

/** Resolve presentation after the sheet's businesses and cast are bound to their original IDs. */
export function applyEventSceneLayout(content: EventContent, preview?: { layoutId?: string }): EventContent {
  const venue = content.venue;
  const packaged = content.skin.venues.find(v => v.layoutId===venue.layoutId)?.presentation;
  const assignment = bindings[content.skin.id + '@' + content.skin.version + '/' + venue.layoutId];
  const sceneLayoutId =
    preview?.layoutId ?? packaged?.id ?? (assignment && (preview || !assignment.previewOnly) ? assignment.layoutId : undefined);
  if (!sceneLayoutId) return content;
  const scene = (!preview?.layoutId && packaged?.layout) || (Object.hasOwn(scenes, sceneLayoutId) && scenes[sceneLayoutId]);
  if (
    !scene ||
    Object.keys(scene.stations).length !== venue.stations.length ||
    !venue.stations.every((s) => Object.hasOwn(scene.stations, s.stationId))
  )
    throw Error('Scene layout ' + sceneLayoutId + ' must bind the same station IDs as ' + venue.layoutId);
  return {
    ...content,
    venue: {
      ...venue,
      sceneLayoutId,
      sceneLayout: scene,
      stations: venue.stations.map((s) => ({ ...s, type: scene.stations[s.stationId].type })),
    },
  };
}
