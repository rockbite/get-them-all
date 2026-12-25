import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Mesh, MeshStandardMaterial } from 'three/webgpu';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { layouts, stationLayout } from '../../../src/game/stations/StationLayout';
import { bakeBridge } from './BridgeQuay';

/** Run against a new draft skin before publishing its immutable asset stamps. */
export async function bakeFloodSkin(dir: string) {
  const path = join(dir, 'skin.json');
  const skin = JSON.parse(await readFile(path, 'utf8'));
  if (skin.venues.length !== 1) throw Error('A Flood quay mesh needs exactly one venue');
  const venue: {stationIds: string[]; presentation?: unknown} = skin.venues[0];
  const id = 'flood-harbor';
  const source = layouts[id];
  const slots = venue.stationIds.map(station => source.slots[source.stations[station].slot]);
  const stations = Object.fromEntries(venue.stationIds.map((station, slot) => [
    station, {...source.stations[station], slot},
  ]));
  const layout = {slots, stations, openingView:source.openingView, terrain:source.terrain};
  venue.presentation = { id, layout };
  const { places } = stationLayout({ id, stations: venue.stationIds.map((id: string) => ({ id })) }, layout);
  const original = bakeBridge(places[0].ground!, places);
  const indexed = mergeVertices(original);
  const mesh = new Mesh(indexed, new MeshStandardMaterial({ vertexColors: true }));
  mesh.name = 'Quay';
  // Three's binary exporter reads its Blob through the browser FileReader API.
  if (!globalThis.FileReader)
    Object.assign(globalThis, {
      FileReader: class {
        result?: ArrayBuffer;
        onloadend?: () => void;
        async readAsArrayBuffer(blob: Blob) {
          this.result = await blob.arrayBuffer();
          this.onloadend?.();
        }
      },
    });
  const packed = (await new GLTFExporter().parseAsync(mesh, { binary: true })) as ArrayBuffer;
  await writeFile(join(dir, 'quay.glb'), new Uint8Array(packed));
  skin.assets.quay = { file: 'quay.glb' };
  await writeFile(path, JSON.stringify(skin, null, 2) + '\n');
  mesh.material.dispose();
  indexed.dispose();
  original.dispose();
}
