import cities from './data/city-itinerary.json';
import zones from './data/hometown-zones.json';

export interface OpeningCity {
  id: string;
  source: 'country' | 'region' | 'nearby' | 'fallback' | 'legacy';
}

const citySlots = new Map(cities.map((city, i) => [city.id, i + 1]));
export const openingSlot = (opening?: OpeningCity) => citySlots.get(opening?.id ?? 'london') ?? 1;

/** These are route slots. A swap repeats on subsequent laps and never changes the economic city. */
export function cityAtSlot(slot: number, first: number) {
  if (slot === 1) return first;
  return slot === first ? 1 : slot;
}

export function readOpeningCity(value: unknown, revealed: boolean): OpeningCity | undefined {
  if (value && typeof value === 'object' && 'id' in value && typeof value.id === 'string' &&
      citySlots.has(value.id) && 'source' in value) {
    const source = value.source;
    if (source === 'country' || source === 'region' || source === 'nearby' || source === 'fallback' || source === 'legacy')
      return { id: value.id, source };
  }
  return revealed ? { id: 'london', source: 'legacy' } : undefined;
}

const zoneCountries = new Map<string, string>();
for (const [country, names] of Object.entries(zones.countries))
  for (const zone of names.split(' ')) zoneCountries.set(zone, country);

const regionPoints: Readonly<Record<string, readonly number[]>> = zones.points;
const nationalFavorites: Readonly<Record<string, string>> = {
  US: 'new-york', CA: 'toronto', AU: 'sydney', CN: 'beijing', IN: 'new-delhi', AE: 'dubai',
};
// Small neighboring territories with a recognizable destination in this itinerary.
const nearbyCities: Readonly<Record<string, string>> = {
  LI: 'zurich', VA: 'rome', SM: 'rome', JE: 'london', GG: 'london', IM: 'london',
};

function distanceScore(lat: number, lon: number, to: typeof cities[number]) {
  const rad = Math.PI / 180;
  return Math.sin((to.lat - lat) * rad / 2) ** 2 +
    Math.cos(lat * rad) * Math.cos(to.lat * rad) * Math.sin((to.lon - lon) * rad / 2) ** 2;
}

/** A network/provider country is required. The device zone only refines or checks that signal. */
export function chooseOpeningCity(country: string | undefined, zone?: string): OpeningCity {
  const fallback: OpeningCity = { id: 'london', source: 'fallback' };
  if (!country || !/^[A-Z]{2}$/.test(country)) return fallback;
  const zoneCountry = zone && zoneCountries.get(zone);
  if (zoneCountry && zoneCountry !== country) return fallback;
  const candidates = cities.filter(city => city.country === country);
  if (!candidates.length) {
    const id = nearbyCities[country];
    return id ? { id, source: 'nearby' } : fallback;
  }
  const point = zone && regionPoints[zone];
  if (point && candidates.length > 1) {
    const [lat, lon] = point;
    const closest = candidates.reduce((best, city) =>
      distanceScore(lat, lon, city) < distanceScore(lat, lon, best) ? city : best);
    return { id: closest.id, source: 'region' };
  }
  return { id: nationalFavorites[country] ?? candidates[0].id, source: 'country' };
}
