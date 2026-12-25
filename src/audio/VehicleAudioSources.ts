import type { Object3D } from 'three/webgpu';
import type { TransportStop } from '../game/stations/TransportStop';
import type { VehicleKind } from './VehicleSettings';

export interface VehicleAudioSource { root: Object3D; stop: TransportStop; kind: VehicleKind }
export const vehicleAudioSources = new Set<VehicleAudioSource>();
const families: Record<string, VehicleKind> = { bus: 'bus', ambulance: 'ambulance', train: 'train', 'local-train': 'train',
  ferry: 'ferry', helipad: 'helicopter', 'twin-prop': 'propeller', jumbo: 'jet', zeppelin: 'zeppelin', starship: 'starship' };

/** Register only actual transport art. Removing a level releases all its sound sources. */
export function registerVehicleAudio(root: Object3D, services: ReadonlyMap<number, TransportStop>,
  places: readonly { type: string }[]) {
  const sources: VehicleAudioSource[] = [];
  for (const [index, stop] of services) {
    const kind = families[places[index].type];
    if (!kind) throw Error('Unknown transport audio family: ' + places[index].type);
    const source = { root, stop, kind }; sources.push(source); vehicleAudioSources.add(source);
  }
  return () => { for (const source of sources) vehicleAudioSources.delete(source); };
}
