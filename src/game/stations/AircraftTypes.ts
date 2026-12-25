import measured from '../models/aircraft.json';

/** Dimensions are written with the models by assets/source/aircraft/build_aircraft.py. */
export const twinProp = {
  transfer: { x: 2.73, z: 2.68 }, name: 'Twin-Prop Apron' as const, questIcon: 'quest-twin-prop', palette: 5, model: 'TwinProp', scale: 1.33, taxiway: 2.6,
  ...measured['twin-prop'], exits: [measured['twin-prop']],
};
export const jumbo = {
  name: 'Jumbo Jet Stand' as const, questIcon: 'quest-jumbo', palette: 6, model: 'Jumbo', scale: 1.48, taxiway: 2.2,
  ...measured.jumbo, exits: [measured.jumbo, measured.jumbo.aftExit], propellers: [] as number[][],
};
export type AircraftSpec = Omit<typeof twinProp, 'exits' | 'transfer' | 'name'> & {
  name: typeof twinProp.name | typeof jumbo.name;
  exits: { doorX: number; sill: number; halfWidth: number }[];
};
