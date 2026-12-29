import { writeFileSync } from 'node:fs';
import { PNG } from 'pngjs';

/** A tiny flat floor emblem, packed with the HUD; no runtime vector or texture generation. */
export function bakeRescueSafeZone() {
  const size = 64, samples = 4, image = new PNG({ width: size, height: size });
  const shield = [[32, 3], [45, 11], [58, 15], [56, 37], [49, 49], [32, 61], [15, 49], [8, 37], [6, 15], [19, 11]];
  const inside = (x, y) => {
    let hit = false;
    for (let i = 0, j = shield.length - 1; i < shield.length; j = i++) {
      const a = shield[i], b = shield[j];
      if ((a[1] > y) !== (b[1] > y) && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]) hit = !hit;
    }
    return hit;
  };
  const line = (x, y, ax, ay, bx, by) => {
    const dx = bx - ax, dy = by - ay;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy)));
    return Math.hypot(x - ax - t * dx, y - ay - t * dy) < 3.3;
  };
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    let alpha = 0, check = 0;
    for (let sy = 0; sy < samples; sy++) for (let sx = 0; sx < samples; sx++) {
      const px = x + (sx + .5) / samples, py = y + (sy + .5) / samples;
      if (!inside(px, py)) continue;
      alpha++;
      if (line(px, py, 21, 32, 29, 40) || line(px, py, 29, 40, 44, 25)) check++;
    }
    const at = (y * size + x) * 4, white = alpha ? check / alpha : 0;
    for (const [channel, blue] of [35, 86, 129].entries()) image.data[at + channel] = blue + (255 - blue) * white;
    image.data[at + 3] = alpha / samples ** 2 * 255;
  }
  writeFileSync(new URL('../assets/raw/hud/rescue-safe-shield.png', import.meta.url), PNG.sync.write(image));
}
