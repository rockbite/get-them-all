import authored from './mix.json' with { type: 'json' };
import { readVehicleMix } from './VehicleSettings';

let saved = readVehicleMix(authored.vehicles);
export const vehicleMix = readVehicleMix(saved);
export function acceptVehicleMix(value: unknown) { saved = readVehicleMix(value); }
export function resetVehicleMix() { Object.assign(vehicleMix, readVehicleMix(saved)); }

if (import.meta.hot) import.meta.hot.accept('./mix.json', module => {
  if (!module) return;
  const clean = JSON.stringify(vehicleMix) === JSON.stringify(saved);
  acceptVehicleMix(module.default.vehicles);
  if (clean) resetVehicleMix();
});
