import { DataTexture, LinearFilter, Mesh, MeshBasicNodeMaterial, PlaneGeometry, type Node } from 'three/webgpu';

export function vehicleShadow(output: Node) {
  const w = 64, h = 32, pixels = new Uint8Array(w * h * 4);
  for (let z = 0; z < h; z++) for (let x = 0; x < w; x++) {
    const dx = (x + .5) / w * 2 - 1, dz = (z + .5) / h * 2 - 1;
    const i = 4 * (z * w + x), falloff = Math.max(0, 1 - dx ** 4 - dz ** 2);
    pixels[i] = pixels[i + 1] = pixels[i + 2] = 255;
    pixels[i + 3] = Math.round(112 * falloff * falloff);
  }
  const map = new DataTexture(pixels, w, h);
  map.magFilter = map.minFilter = LinearFilter;
  map.needsUpdate = true;
  const material = new MeshBasicNodeMaterial({ map, color: 0x896c50, depthWrite: false, transparent: true });
  material.outputNode = output;
  return new Mesh(new PlaneGeometry(1,1).rotateX(-Math.PI / 2), material);
}
