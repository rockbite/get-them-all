import type { World } from '../../game/World';
import { ambulance, bus, ferry, localTrain, subway, type Layout } from '../../game/stations/StationLayout';
import airfieldSkin from '../../../backend/lte/skins/alien-pickup/9/skin.json';
import { exclusiveRotation } from '../../lte/content/exclusiveRotation';
import { Airfield } from '../../lte/eventClass/alien-pickup/Airfield';
import { LightPools } from '../../lte/eventClass/alien-pickup/LightPools';

export const alienPickup = exclusiveRotation.find(row => row.skin === airfieldSkin.id)!;
export const airfieldScene = airfieldSkin.scene;
export const airfieldElevation = airfieldSkin.behaviorConfig.elevation;
export const airfieldNames = [subway, bus, ambulance, localTrain, ferry].map(
  station => airfieldSkin.translations.en.messages[station.name]
);

// The event models attach to these five service transforms in this order.
export function hasAirfieldModels(id: string, layout: Layout) {
  return id === 'area-51' && !layout.terrain &&
    Object.keys(layout.stations).join(',') === 'a,b,c,d,e' &&
    Object.values(layout.stations).map(s => s.model ?? s.type).join(',') === 'subway,bus,ambulance,local-train,ferry';
}

export function previewAirfield(world: World) {
  const scene = world.eventScene();
  const pools = new LightPools(scene);
  const field = scene.buildParts(() => new Airfield(scene, pools, () => false));
  pools.build();
  let age = 0;
  return {
    update(dt: number) {
      age += dt;
      field.update(age);
      pools.update();
    },
    dispose() {
      field.dispose();
      scene.release();
    },
  };
}
