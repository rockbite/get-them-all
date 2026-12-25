// Bakes the Settings → Follow us platform marks into white HUD glyphs: node tools/bake-social-icons.mjs
//
// The marks are the platforms' monochrome logos (24-unit SVG paths, as published by Simple Icons).
// Each is filled even-odd, so the play triangle and the eyes stay open, and fitted into a 48-pixel
// square like the other `player-*` glyphs. Run `npm run assets:pack` afterwards.
import { writeFileSync } from 'node:fs';
import { PNG } from 'pngjs';

const marks = {
  'social-youtube':
    'M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z',
  'social-tiktok':
    'M12.525.02c1.31-.02 2.61-.01 3.91-.02.08 1.53.63 3.09 1.75 4.17 1.12 1.11 2.7 1.62 4.24 1.79v4.03c-1.44-.05-2.89-.35-4.2-.97-.57-.26-1.1-.59-1.62-.93-.01 2.92.01 5.84-.02 8.75-.08 1.4-.54 2.79-1.35 3.94-1.31 1.92-3.58 3.17-5.91 3.21-1.43.08-2.86-.31-4.08-1.03-2.02-1.19-3.44-3.37-3.65-5.71-.02-.5-.03-1-.01-1.49.18-1.9 1.12-3.72 2.58-4.96 1.66-1.44 3.98-2.13 6.15-1.72.02 1.48-.04 2.96-.04 4.44-.99-.32-2.15-.23-3.02.37-.63.41-1.11 1.04-1.36 1.75-.21.51-.15 1.07-.14 1.61.24 1.64 1.82 3.02 3.5 2.87 1.12-.01 2.19-.66 2.77-1.61.19-.33.4-.67.41-1.06.1-1.79.06-3.57.07-5.36.01-4.03-.01-8.05.02-12.07z',
  'social-discord':
    'M20.317 4.3698a19.7913 19.7913 0 00-4.8851-1.5152.0741.0741 0 00-.0785.0371c-.211.3753-.4447.8648-.6083 1.2495-1.8447-.2762-3.68-.2762-5.4868 0-.1636-.3933-.4058-.8742-.6177-1.2495a.077.077 0 00-.0785-.037 19.7363 19.7363 0 00-4.8852 1.515.0699.0699 0 00-.0321.0277C.5334 9.0458-.319 13.5799.0992 18.0578a.0824.0824 0 00.0312.0561c2.0528 1.5076 4.0413 2.4228 5.9929 3.0294a.0777.0777 0 00.0842-.0276c.4616-.6304.8731-1.2952 1.226-1.9942a.076.076 0 00-.0416-.1057c-.6528-.2476-1.2743-.5495-1.8722-.8923a.077.077 0 01-.0076-.1277c.1258-.0943.2517-.1923.3718-.2914a.0743.0743 0 01.0776-.0105c3.9278 1.7933 8.18 1.7933 12.0614 0a.0739.0739 0 01.0785.0095c.1202.099.246.1981.3728.2924a.077.077 0 01-.0066.1276 12.2986 12.2986 0 01-1.873.8914.0766.0766 0 00-.0407.1067c.3604.698.7719 1.3628 1.225 1.9932a.076.076 0 00.0842.0286c1.961-.6067 3.9495-1.5219 6.0023-3.0294a.077.077 0 00.0313-.0552c.5004-5.177-.8382-9.6739-3.5485-13.6604a.061.061 0 00-.0312-.0286zM8.02 15.3312c-1.1825 0-2.1569-1.0857-2.1569-2.419 0-1.3332.9555-2.4189 2.157-2.4189 1.2108 0 2.1757 1.0952 2.1568 2.419 0 1.3332-.9555 2.4189-2.1569 2.4189zm7.9748 0c-1.1825 0-2.1569-1.0857-2.1569-2.419 0-1.3332.9554-2.4189 2.1569-2.4189 1.2108 0 2.1757 1.0952 2.1568 2.419 0 1.3332-.946 2.4189-2.1568 2.4189Z',
};
const SIZE = 48, PAD = 1, SAMPLES = 4, STEPS = 16;

/** Flattens an SVG path into closed polygons. Arc flags may be packed ("a.07.07 0 00-.07.03"). */
function polygons(d) {
  const tokens = d.match(/[A-Za-z]|-?(?:\d*\.\d+|\d+\.?)(?:e[-+]?\d+)?/g);
  const shapes = [];
  let i = 0, command = '', x = 0, y = 0, startX = 0, startY = 0, controlX = 0, controlY = 0, shape;
  const isCommand = () => /[A-Za-z]/.test(tokens[i]);
  const number = () => Number(tokens[i++]);
  const flag = () => {
    // A flag is one digit. Packed flags such as "01", "011.5" or "00.03" arrive as one token, so
    // take its first digit and leave the rest for the next read.
    const token = tokens[i];
    if (!/^[01]/.test(token)) throw Error('Invalid arc flag ' + token);
    if (token.length > 1) tokens[i] = token.slice(1);
    else i++;
    return Number(token[0]);
  };
  const line = (nx, ny) => { shape.push([nx, ny]); x = nx; y = ny; };
  const cubic = (x1, y1, x2, y2, nx, ny) => {
    for (let s = 1; s <= STEPS; s++) {
      const t = s / STEPS, u = 1 - t;
      shape.push([
        u * u * u * x + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * nx,
        u * u * u * y + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * ny,
      ]);
    }
    controlX = x2; controlY = y2; x = nx; y = ny;
  };
  const arc = (rx, ry, rotation, large, sweep, nx, ny) => {
    // SVG endpoint-to-centre conversion (SVG 1.1, appendix F.6.5).
    const phi = rotation * Math.PI / 180, cos = Math.cos(phi), sin = Math.sin(phi);
    const dx = (x - nx) / 2, dy = (y - ny) / 2;
    const x1 = cos * dx + sin * dy, y1 = -sin * dx + cos * dy;
    rx = Math.abs(rx); ry = Math.abs(ry);
    const scale = x1 * x1 / (rx * rx) + y1 * y1 / (ry * ry);
    if (scale > 1) { rx *= Math.sqrt(scale); ry *= Math.sqrt(scale); }
    const numerator = rx * rx * ry * ry - rx * rx * y1 * y1 - ry * ry * x1 * x1;
    const root = Math.sqrt(Math.max(0, numerator / (rx * rx * y1 * y1 + ry * ry * x1 * x1))) * (large === sweep ? -1 : 1);
    const cx1 = root * rx * y1 / ry, cy1 = -root * ry * x1 / rx;
    const cx = cos * cx1 - sin * cy1 + (x + nx) / 2, cy = sin * cx1 + cos * cy1 + (y + ny) / 2;
    const angle = (ux, uy, vx, vy) => Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
    const start = angle(1, 0, (x1 - cx1) / rx, (y1 - cy1) / ry);
    let delta = angle((x1 - cx1) / rx, (y1 - cy1) / ry, (-x1 - cx1) / rx, (-y1 - cy1) / ry);
    if (!sweep && delta > 0) delta -= 2 * Math.PI;
    if (sweep && delta < 0) delta += 2 * Math.PI;
    for (let s = 1; s <= STEPS; s++) {
      const a = start + delta * s / STEPS;
      shape.push([cx + rx * Math.cos(a) * cos - ry * Math.sin(a) * sin, cy + rx * Math.cos(a) * sin + ry * Math.sin(a) * cos]);
    }
    x = nx; y = ny;
  };
  while (i < tokens.length) {
    if (isCommand()) command = tokens[i++];
    const relative = command === command.toLowerCase(), ox = relative ? x : 0, oy = relative ? y : 0;
    const previous = command;
    switch (command.toUpperCase()) {
      case 'M':
        shape = [];
        shapes.push(shape);
        line(ox + number(), oy + number());
        startX = x; startY = y;
        command = relative ? 'l' : 'L';
        break;
      case 'L': line(ox + number(), oy + number()); break;
      case 'H': line(ox + number(), y); break;
      case 'V': line(x, oy + number()); break;
      case 'C': cubic(ox + number(), oy + number(), ox + number(), oy + number(), ox + number(), oy + number()); break;
      case 'S': {
        const smooth = /[CcSs]/.test(shape.lastCommand ?? '');
        cubic(smooth ? 2 * x - controlX : x, smooth ? 2 * y - controlY : y, ox + number(), oy + number(), ox + number(), oy + number());
        break;
      }
      case 'A': arc(number(), number(), number(), flag(), flag(), ox + number(), oy + number()); break;
      case 'Z': x = startX; y = startY; break;
      default: throw Error('Unsupported path command ' + command);
    }
    shape.lastCommand = previous;
  }
  return shapes;
}

function bake(alias, d) {
  const shapes = polygons(d);
  const points = shapes.flat();
  const minX = Math.min(...points.map(p => p[0])), maxX = Math.max(...points.map(p => p[0]));
  const minY = Math.min(...points.map(p => p[1])), maxY = Math.max(...points.map(p => p[1]));
  const scale = (SIZE - 2 * PAD) / Math.max(maxX - minX, maxY - minY);
  const width = Math.ceil((maxX - minX) * scale) + 2 * PAD, height = Math.ceil((maxY - minY) * scale) + 2 * PAD;
  const edges = shapes.flatMap(shape => shape.map((p, k) => {
    const q = shape[(k + 1) % shape.length];
    return [(p[0] - minX) * scale + PAD, (p[1] - minY) * scale + PAD, (q[0] - minX) * scale + PAD, (q[1] - minY) * scale + PAD];
  }));
  const png = new PNG({ width, height });
  for (let py = 0; py < height; py++) {
    for (let px = 0; px < width; px++) {
      let covered = 0;
      for (let sy = 0; sy < SAMPLES; sy++) {
        for (let sx = 0; sx < SAMPLES; sx++) {
          const x = px + (sx + .5) / SAMPLES, y = py + (sy + .5) / SAMPLES;
          let inside = false;
          for (const [x1, y1, x2, y2] of edges) {
            if ((y1 > y) !== (y2 > y) && x < x1 + (y - y1) * (x2 - x1) / (y2 - y1)) inside = !inside;
          }
          if (inside) covered++;
        }
      }
      const at = (py * width + px) * 4;
      png.data[at] = png.data[at + 1] = png.data[at + 2] = 255;
      png.data[at + 3] = Math.round(255 * covered / (SAMPLES * SAMPLES));
    }
  }
  writeFileSync(new URL('../assets/raw/hud/' + alias + '.png', import.meta.url), PNG.sync.write(png));
  console.log(alias, width + 'x' + height);
}

for (const [alias, d] of Object.entries(marks)) bake(alias, d);
