import { writeFileSync } from 'node:fs';
import { PNG } from 'pngjs';

// Coordinates are in HUD units. Bake the static face and countdown tab into one atlas sprite.
const density = 2, width = 86, height = 76;
const image = new PNG({ width: width * density, height: height * density });

function roundedRect(left, top, w, h, radius, rgb) {
  const color = [rgb >> 16, (rgb >> 8) & 255, rgb & 255];
  for (let y = top * density; y < (top + h) * density; y++) {
    for (let x = left * density; x < (left + w) * density; x++) {
      const dx = Math.abs((x + .5) / density - left - w / 2) - w / 2 + radius;
      const dy = Math.abs((y + .5) / density - top - h / 2) - h / 2 + radius;
      const distance = Math.hypot(Math.max(0, dx), Math.max(0, dy)) + Math.min(Math.max(dx, dy), 0) - radius;
      const coverage = Math.min(1, Math.max(0, .5 - distance * density));
      if (!coverage) continue;
      const at = (y * image.width + x) * 4;
      const behind = image.data[at + 3] / 255 * (1 - coverage);
      const alpha = coverage + behind;
      for (let c = 0; c < 3; c++) image.data[at + c] = Math.round((color[c] * coverage + image.data[at + c] * behind) / alpha);
      image.data[at + 3] = Math.round(alpha * 255);
    }
  }
}

roundedRect(15, 52, 56, 24, 5, 0xffd477); // timer tab behind the face
roundedRect(0, 0, width, 62, 8, 0xffce67);
roundedRect(1.5, 1.5, width - 3, 59, 6.5, 0x664938);
roundedRect(2.5, 2.5, width - 5, 57, 5.5, 0x3b2921);
roundedRect(11, 35, 64, 1, .5, 0x705140);

writeFileSync(new URL('../assets/raw/hud/hayk-balloon-tile.png', import.meta.url), PNG.sync.write(image));
