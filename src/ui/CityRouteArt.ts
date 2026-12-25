import type { Container } from 'pixi.js';
import cities from '../game/data/city-itinerary.json';
import { cityAtSlot } from '../game/Hometown';
import type { HudKit } from './HudKit';

// Same projection as the baked coastlines and city dots in tools/bake-city-map.py.
export const mapX = (lon: number) => 5 + (lon + 180) / 360 * 284;
export const mapY = (lat: number) => 4 + (82 - lat) / 144 * 112;

/** Draw the saved itinerary with atlas strokes only when the map is opened or browsed. */
export function drawCityRoute(parent: Container, kit: HudKit, x: number, y: number, first: number) {
  const segment = (a: number, b: number, c: number, d: number) => {
    const dx = mapX(c) - mapX(a), dy = mapY(d) - mapY(b);
    const stroke = kit.rule(parent, x + mapX(a), y + mapY(b), Math.hypot(dx, dy), 1, 0x78958b);
    stroke.anchor.y = .5;
    stroke.rotation = Math.atan2(dy, dx);
    stroke.alpha = .76;
  };
  for (let i = 0; i < cities.length; i++) {
    const from = cities[cityAtSlot(i + 1, first) - 1];
    const to = cities[cityAtSlot((i + 1) % cities.length + 1, first) - 1];
    const delta = to.lon - from.lon;
    if (Math.abs(delta) <= 180) segment(from.lon, from.lat, to.lon, to.lat);
    else {
      const edge = delta > 0 ? -180 : 180;
      const lat = from.lat + (to.lat - from.lat) * (edge - from.lon) / (delta + 2 * edge);
      segment(from.lon, from.lat, edge, lat);
      segment(-edge, lat, to.lon, to.lat);
    }
  }
}
