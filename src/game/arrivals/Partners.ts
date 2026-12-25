export const partners = [
  { id: 'fleet', name: 'Bus charter', icon: 'bus', benefit: 'Twice the seats on every city bus.', trade: 'Walk-ins arrive 20% less often.' },
  { id: 'local', name: 'Walking club', icon: 'people', benefit: 'Twice as many walk-ins.', trade: 'Vehicles carry 25% fewer passengers.' },
  { id: 'events', name: 'Guest regulars', icon: 'guests', benefit: 'Guest parties arrive twice as often.', trade: 'Walk-ins arrive 20% less often.' },
] as const;
export type Partner = typeof partners[number]['id'] | '';
export const walkFactor = (id: Partner) => id === 'local' ? 2 : id ? .8 : 1;
export const seatsFactor = (id: Partner, route: number) => id === 'fleet' && route === 0 ? 2 : id === 'local' ? .75 : 1;
