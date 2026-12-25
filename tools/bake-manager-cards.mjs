// Authoring only. Run on the local Vite origin to use the game's renderer and packed field assets.
import { LinearSRGBColorSpace, OrthographicCamera, Scene, UnsignedByteType, WebGPURenderer } from 'three/webgpu';
import { FieldIdle, fieldIdleDuration } from '../src/game/managers/FieldIdle';
import { World } from '../src/game/World';

const cellSize = 96, fps = 12, supersample = 4;
// Keep future bakes within the previous 64 px, 30 fps atlas footprint.
const maxAtlasPixels = 3240 * 3192;
const maxWebpBytes = 3_567_938;
const texelScale = cellSize / 64;
const outline = { whiteRadius: 1.375 * texelScale, outerRadius: 3 * texelScale, distanceRange: 4 * texelScale };

// Measure outward from the supersampled silhouette. The extra texels beyond the
// black rim let the shader interpolate across its edge instead of clipping at a texel.
function encodeOutline(mask, distances, tile) {
  const size = mask.width, limit = outline.distanceRange * supersample;
  for (let p = 0; p < distances.length; p++) {
    distances[p] = mask.data[p * 4 + 3] >= 128 ? 0 : limit + 1;
  }
  // Two chamfer sweeps propagate axial and diagonal distances in bake pixels.
  for (const step of [1, -1]) {
    for (let y = step === 1 ? 1 : size - 2; y > 0 && y < size - 1; y += step) {
      for (let x = step === 1 ? 1 : size - 2; x > 0 && x < size - 1; x += step) {
        const p = y * size + x, prev = p - step * size;
        distances[p] = Math.min(distances[p], distances[p - step] + 1, distances[prev] + 1,
          distances[prev - 1] + Math.SQRT2, distances[prev + 1] + Math.SQRT2);
      }
    }
  }
  const offset = supersample / 2 - 1;
  for (let y = 0; y < tile.height; y++) {
    for (let x = 0; x < tile.width; x++) {
      const p = (y * supersample + offset) * size + x * supersample + offset;
      const d = (distances[p] + distances[p + 1] + distances[p + size] + distances[p + size + 1]) / 4;
      tile.data[(y * tile.width + x) * 4 + 3] = 255 * (1 - Math.max(0, d - .5) / limit);
    }
  }
}

export async function bakeManagerCards() {
  const files = Object.keys(import.meta.glob('/assets/runtime/managers/*-field.glb', { query: '?url' })).sort();
  const span = 1.55, centerY = .5, elevationSin = .815;
  const frameCount = Math.round(fieldIdleDuration * fps);
  const frames = document.createElement('canvas');
  frames.width = frameCount * cellSize;
  frames.height = files.length * cellSize;
  const context = frames.getContext('2d', { willReadFrequently: true });
  context.imageSmoothingQuality = 'high';
  const strips = [];
  let top = cellSize, bottom = 0, width = 0;
  const capture = document.createElement('canvas');
  capture.width = capture.height = cellSize * supersample;
  const face = capture.getContext('2d', { willReadFrequently: true });
  const distances = new Float32Array(capture.width * capture.height);
  const renderer = new WebGPURenderer({ alpha: true, antialias: true, stencil: false, outputBufferType: UnsignedByteType });
  renderer.outputColorSpace = LinearSRGBColorSpace;
  renderer.setSize(capture.width, capture.height);
  const world = new World();
  try {
    await renderer.init();
    await world.managers.warmupMesh();
    renderer.setClearColor(0, 0);
    const scene = new Scene();
    world.scene.traverse(object => { if (object.isLight) scene.add(object.clone()); });
    const camera = new OrthographicCamera(-span/2, span/2, span/2, -span/2, .1, 15);
    camera.position.set(0, centerY + 8 * elevationSin, 8 * Math.sqrt(1 - elevationSin ** 2));
    camera.lookAt(0, centerY, 0);
    const managers = [];
    for (const [i, url] of files.entries()) {
      let left = cellSize, right = 0;
      const { scene: model } = await world.managers.load(url);
      scene.add(model);
      const id = url.split('/').pop().replace(/-field\.glb$/, '');
      const idle = new FieldIdle(model, id);
      let firstPose, moved = false;
      for (let f = 0; f < frameCount; f++) {
        // Three refreshes the skeleton once per renderer animation frame.
        await new Promise(requestAnimationFrame);
        idle.sample(f / fps);
        renderer.render(scene, camera);
        face.clearRect(0, 0, capture.width, capture.height);
        face.drawImage(renderer.domElement, 0, 0);
        const mask = face.getImageData(0, 0, capture.width, capture.height);
        const x = f * cellSize, y = i * cellSize;
        context.fillStyle = '#fff';
        context.fillRect(x, y, cellSize, cellSize);
        context.drawImage(capture, x, y, cellSize, cellSize);
        const tile = context.getImageData(x, y, cellSize, cellSize);
        encodeOutline(mask, distances, tile);
        context.putImageData(tile, x, y);
        const rgba = tile.data;
        if (!rgba.some((v, n) => n % 4 === 3 && v > 128)) throw Error('Empty tile: ' + url);
        if (!firstPose) firstPose = rgba;
        else if (!moved) moved = rgba.some((v, n) => Math.abs(v - firstPose[n]) > 12);
        for (let p = 0; p < cellSize * cellSize; p++) {
          if (!rgba[p * 4 + 3]) continue;
          const u = p % cellSize, v = Math.floor(p / cellSize);
          if (u === 0 || v === 0 || u === cellSize - 1 || v === cellSize - 1) throw Error('Clipped tile: ' + url);
          left = Math.min(left, u);
          top = Math.min(top, v);
          right = Math.max(right, u + 1);
          bottom = Math.max(bottom, v + 1);
        }
      }
      if (!moved) throw Error('Idle did not move: ' + url);
      strips.push({ x: width, left, width: right - left });
      width += right - left;
      idle.dispose();
      managers.push(id);
      scene.remove(model);
      model.traverse(o => { if (o.isSkinnedMesh) { o.geometry.dispose(); o.skeleton.dispose(); } });
    }
    // The distance field already extends past the visible outline, providing its own gutter.
    // One vertical strip per outfit, just wide enough for all its poses. This keeps
    // a single atlas and the original resolution without paying for the widest hat on every character.
    const height = bottom - top;
    const atlas = document.createElement('canvas');
    atlas.width = width;
    atlas.height = frameCount * height;
    if (Math.max(width, atlas.height) > 4096 || width * atlas.height > maxAtlasPixels) {
      throw Error('Manager card atlas exceeds budget at ' + width + 'x' + atlas.height);
    }
    const packed = atlas.getContext('2d');
    for (const [i, strip] of strips.entries()) {
      for (let f = 0; f < frameCount; f++) {
        packed.drawImage(frames, f * cellSize + strip.left, i * cellSize + top, strip.width, height,
          strip.x, f * height, strip.width, height);
      }
    }
    const manifest = { cellSize, width, top, height, strips, fps, frameCount, span, centerY, outline, managers };
    const image = atlas.toDataURL('image/webp', .97);
    if (atob(image.split(',')[1]).length > maxWebpBytes) throw Error('Manager cards exceed the WebP size budget');
    return { image, manifest };
  } finally {
    world.dispose();
    renderer.dispose();
  }
}

export async function downloadManagerCards() {
  const { image, manifest } = await bakeManagerCards();
  for (const [name, url] of [['field-cards.webp', image], ['field-cards.json', 'data:application/json,' + encodeURIComponent(JSON.stringify(manifest, null, 2) + '\n')]]) {
    const link = document.createElement('a');
    link.download = name;
    link.href = url;
    link.click();
  }
}
