import { BufferImageSource, Rectangle, Sprite, Texture, type Renderer } from 'pixi.js';
import { entryCapsule, eventEntryFrame } from './eventEntryFrames';

/** Texture pixels per HUD unit: enough for a 3× screen. */
const pixelsPerUnit = 3;

/**
 * The event entry's picture: the art framed in the entry capsule for `skinId` and clipped to its shape, with the
 * tile's verified pixels kept available for WebGL context restoration.
 */
export async function eventIconTexture(blob: Blob, renderer: Renderer, skinId: string): Promise<Texture> {
  const image = new Image();
  const url = URL.createObjectURL(blob);
  try {
    image.src = url;
    await image.decode();
  } finally {
    URL.revokeObjectURL(url);
  }

  const crop = Math.min(image.naturalWidth, image.naturalHeight);
  if (!crop) throw Error('Event icon decoded with empty dimensions');
  const k = pixelsPerUnit, size = entryCapsule.size * k;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw Error('Event icon pixel buffer unavailable');
  // Bake the capsule's corners into the event artwork. A live stencil
  // mask can clip the whole sprite when the campaign HUD fades back in.
  const { topLeft, topRight, bottomRight, bottomLeft } = entryCapsule.corners;
  ctx.beginPath();
  ctx.roundRect(0, 0, size, size, [topLeft * k, topRight * k, bottomRight * k, bottomLeft * k]);
  ctx.clip();
  const frame = eventEntryFrame(skinId);
  if (frame.mirror) {
    ctx.translate((2 * frame.left + frame.size) * k, 0);
    ctx.scale(-1, 1);
  }
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(image, (image.naturalWidth - crop) / 2, (image.naturalHeight - crop) / 2, crop, crop,
    frame.left * k, frame.top * k, frame.size * k, frame.size * k);
  const rgba = ctx.getImageData(0, 0, size, size).data;
  // WebGL typed-array uploads take premultiplied bytes directly.
  let sampleY = -1;
  const middle = Math.floor(size / 2);
  for (let i = 0; i < rgba.length; i += 4) {
    const alpha = rgba[i + 3];
    if (alpha && sampleY !== middle) {
      const y = Math.floor(i / (size * 4));
      if (sampleY < 0 || Math.abs(y - middle) < Math.abs(sampleY - middle)) sampleY = y;
    }
    if (alpha === 255) continue;
    rgba[i] *= alpha / 255;
    rgba[i + 1] *= alpha / 255;
    rgba[i + 2] *= alpha / 255;
  }
  if (sampleY < 0) throw Error('Event icon decoded transparent');

  const source = new BufferImageSource({ resource: new Uint8Array(rgba.buffer), width: size, height: size,
    format: 'rgba8unorm', alphaMode: 'premultiplied-alpha', autoGarbageCollect: false });
  const texture = new Texture({ source });
  const probe = new Sprite(texture);
  try {
    // Read one nonempty row through the HUD renderer, once per upload. Alpha catches a
    // transparent upload. Opaque RGB catches a black or white upload of colored artwork.
    const { pixels } = renderer.extract.pixels({ target: probe, frame: new Rectangle(0, sampleY, size, 1), resolution: 1 });
    const row = rgba.subarray(sampleY * size * 4, (sampleY + 1) * size * 4);
    if (pixels.length !== row.length || row.some((value, i) =>
      (i % 4 === 3 || row[i - i % 4 + 3] === 255) && Math.abs(pixels[i] - value) > 3))
      throw Error('Event icon rendered pixels differ from the decoded artwork');
    return texture;
  } catch (error) {
    texture.destroy(true);
    throw error;
  } finally {
    probe.destroy();
  }
}
