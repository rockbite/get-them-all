/** Headless, deterministic, clear-wheel passenger exposure. See docs/eatventure-plan/route-exposure.md. */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { AircraftStand } from '../../src/game/stations/AircraftStand';
import { Mesh, Raycaster, Vector3, type Intersection, type Object3D } from 'three/webgpu';
import { World } from '../../src/game/World';
import { ClayPart } from '../../src/game/batch/ClayBatch';
import { lastPaceBand, paceStep, setProbePace } from './physical-pace';
import { levelForCity, levels } from '../../src/game/economy/Balance';
import { LevelRun } from '../../src/game/economy/LevelRun';
import { doorSpeed } from '../../src/game/economy/DoorCapacity';
import { doorUpgradeIds, type LevelDef } from '../../src/game/economy/types';
import { balance } from '../../src/game/UpgradeCatalog';
import { readSettings } from '../../src/game/settings';
import preferred from '../../src/game/preferred.json';

const tick = 1 / 60, cycles = 8;
const sampleTicks = process.argv.includes('--every-tick') ? 1 : 6;
const viewport = { width: 390, height: 844 };
const angularSpeed = 1.5;
const dense = process.argv.includes('--dense');
const lifetimeOnly = process.argv.includes('--lifetime');

// The reference experiment fixes supply and walking pace independently of the economy that will consume its result.
class CaptureRun extends LevelRun {
  override outingCount() { return 4; }
  override walkersPerSecond() { return 1; }
  override passengersPerSlot() { return 1; }
}

async function loadAircraft(world: World) {
  const stands = [...world['stationMarkers']!['entrances'].values()].filter(s => s instanceof AircraftStand);
  if (!stands.length) return;
  // Browser loading uses a file URL in this headless checkout. Keep the game's GLB decoder/part setup.
  const loader = GLTFLoader.prototype.loadAsync;
  GLTFLoader.prototype.loadAsync = async function(url) {
    const bytes = await readFile(new URL(url));
    return this.parseAsync(Uint8Array.from(bytes).buffer, '');
  };
  try {
    for (const stand of stands) {
      await stand['loadModel']();
      assert(stand['body'].geometry.hasAttribute('position'), 'Missing aircraft occlusion geometry');
    }
  } finally { GLTFLoader.prototype.loadAsync = loader; }
}

// Read the same instance buffers as the game. The renderer's sphere cull intentionally extends beyond
// the viewport. A projected head or torso inside the viewport must also have clear sight to the camera.
function screenCounter(world: World) {
  const camera = world.camera, crowd = world['crowd'];
  const geometry = crowd['center'].geometry, flying = crowd['flying'].geometry;
  const packed = crowd['dense']!.batch.geometry;
  const height = crowd['height'];
  const worldPoint = new Vector3(), screenPoint = new Vector3(), origin = new Vector3(), forward = new Vector3();
  const ray = new Raycaster(), hits: Intersection[] = [];
  const solids: { source: Object3D; mesh: Mesh }[] = [];
  world.scene.traverse(source => {
    if (source instanceof ClayPart && source.geometry.hasAttribute('position')) {
      if (!source.geometry.boundingBox) source.geometry.computeBoundingBox();
      const mesh = new Mesh(source.geometry);
      mesh.matrixAutoUpdate = false;
      solids.push({ source, mesh });
    } else if (source === world['floor']) solids.push({ source, mesh: world['floor'] });
  });
  const shown: Mesh[] = [];
  const seen = (x: number, y: number, z: number) => {
    worldPoint.set(x, y, z).add(crowd.root.position);
    screenPoint.copy(worldPoint).project(camera);
    if (Math.abs(screenPoint.x) > 1 || Math.abs(screenPoint.y) > 1 || Math.abs(screenPoint.z) > 1) return false;
    origin.set(screenPoint.x, screenPoint.y, -1).unproject(camera);
    ray.set(origin, forward);
    ray.far = origin.distanceTo(worldPoint) - .001;
    for (const mesh of shown) {
      hits.length = 0;
      mesh.raycast(ray, hits);
      if (hits.length) return false;
    }
    return true;
  };
  return () => {
    if (!geometry.instanceCount && !flying.instanceCount && !packed.instanceCount) return 0;
    world.scene.updateMatrixWorld(true);
    camera.getWorldDirection(forward);
    shown.length = 0;
    for (const { source, mesh } of solids) {
      let node: Object3D | null = source;
      while (node && node.visible) node = node.parent;
      if (node) continue;
      mesh.matrixWorld.copy(source.matrixWorld);
      shown.push(mesh);
    }
    let visible = 0;
    for (const batch of [geometry, flying, packed]) {
      const place = batch.getAttribute('personPlacement'), gait = batch.getAttribute('personGait');
      for (let i = 0; i < batch.instanceCount; i++) {
        const x = place.getX(i), z = place.getY(i);
        if (batch === flying) {
          if (seen(x, place.getZ(i) + height * .5, z)) visible++;
        } else {
          const base = place.getW(i);
          const scale = (gait.getW(i) % 2);
          if (scale > 0 && (seen(x, base + height * .9 * scale, z) || seen(x, base + height * .55 * scale, z))) visible++;
        }
      }
    }
    return visible;
  };
}

const rounded = (n: number) => Number(n.toFixed(3));
function summarize(rows: number[]) {
  const sorted = [...rows].sort((a, b) => a - b);
  return { mean: rounded(rows.reduce((a, b) => a + b, 0) / rows.length),
    p10: rounded(sorted[Math.ceil(.1 * sorted.length) - 1]), p90: rounded(sorted[Math.ceil(.9 * sorted.length) - 1]) };
}

async function capture(def: LevelDef, band: number) {
  const state = new LevelRun(def).snapshot();
  state.stations.fill(1);

  if (dense) for (const id of doorUpgradeIds) state.door[id] = def.door[id].length;
  const run = new CaptureRun(def, state);
  setProbePace(run, band);
  const world = new World(readSettings(preferred));
  let station = 0, pending = 0, paid = 0;
  world.resize(viewport.width, viewport.height, viewport.height);
  world.startRun({
    run, data: { stationCredit: def.stations.map(() => 0) }, away: { recordInput() {} },
    balloonOfferAmount: undefined, balloonOfferUntil: 0, tick() {},
    admit(_x, _z, _fling, p) { assert.equal(p.station, station); paid += p.weight; },
  });
  const { stations, plaza } = world;
  assert(stations && plaza);
  // Select the exact production transport/renderer branch independently of the demand being fitted.
  Object.defineProperty(plaza, 'usingDenseTraffic', { value: dense });
  if (dense) {
    const lanes = plaza.dense!;
    const radiansPerTick = doorSpeed(run.door, 0, run.motorMultiplier) * tick;
    assert(radiansPerTick > 0);
    // The sampled exposure feeds back into the production wheel's seat count. For this
    // clear-door measurement, offer all four places every tick. Rotation and paid exits stay physical.
    lanes['revision'] = run.revision;
    lanes['seats'] = 4.01 / radiansPerTick;
  }
  // Meter exactly the tagged cohort through the normal spawn callback, including real vehicle doors.
  // Everything downstream of the dispatch callback is the unchanged game's fixed-step simulation.
  stations.readyAt = i => i === station ? pending : 0;
  stations.tick = (_dt, _room, spawn) => { if (pending) pending -= spawn(station, pending, 1); };
  if (!lifetimeOnly) await loadAircraft(world);
  const visibleOnScreen = lifetimeOnly ? undefined : screenCounter(world);
  const rows = [];
  try {
    for (; station < def.stations.length; station++) {
      const results = [];
      for (const size of [1, 4]) {
        const visibility = [], life = [], peak = [];
        for (let cycle = 0; cycle < cycles; cycle++) {
          pending = size;
          paid = 0;
          let visible = 0, alive = 0, high = 0, finished = false;
          for (let frame = 0; frame < 60 * 240; frame++) {
            if (!dense) world.gate.crank(angularSpeed * tick * balance.gearRatios[run.door.gear], tick);
            world.update(tick);
            const active = world.liveWalkerCount();
            assert(active <= size);
            if (visibleOnScreen && frame % sampleTicks === 0) {
              const n = visibleOnScreen();
              assert(n <= size);
              visible += n * sampleTicks * tick;
              high = Math.max(high, n);
            }
            alive += active * tick;
            if (!pending && !active && paid === size && plaza.held === 0) { finished = true; break; }
          }
          assert(finished, `${def.id}/${station}, size ${size}, cycle ${cycle} failed to drain (${paid} paid, ${pending} held)`);
          assert(lifetimeOnly || visible > 0);
          visibility.push(visible / size);
          life.push(alive / size);
          peak.push(high);
        }
        results.push({ size, releasedAndPaid: size * cycles, exposure: summarize(visibility),
          cycleMeans: visibility.map(rounded), lifetime: summarize(life), peak: Math.max(...peak) });
      }
      rows.push({ id: def.stations[station].id, type: plaza.places[station].type, singleton: results[0], burst: results[1] });
    }
    return rows;
  } finally { world.dispose(); }
}

const selected = process.argv.find(a => a.startsWith('--level='))?.split('=')[1];
const selectedPace = process.argv.find(a => a.startsWith('--pace='))?.split('=')[1];
const detailed = process.argv.includes('--detail'), byPace = process.argv.includes('--by-pace');
const city = Number(process.argv.find(a => a.startsWith('--city='))?.split('=')[1] ?? 1);
assert(Number.isSafeInteger(city) && city >= 1, 'Invalid city');
const output: Record<string, unknown> = {};
for (const [index, template] of levels.entries()) {
  if (selected && selected !== template.id) continue;
  const def = levelForCity(index, city);
  const lastBand = lastPaceBand(def.campaign!.layoutIndex ?? index);
  const profiles = [];
  for (let k = 0; k <= lastBand; k++) {
    if (selectedPace !== undefined ? Number(selectedPace) !== k : !byPace && k > 0) continue;
    const rows = await capture(def, k);
    console.error(template.id, def.layoutId, 'pace', paceStep ** k, 'seconds', rows.map(row => (lifetimeOnly ? row.burst.lifetime : row.burst.exposure).mean).join(', '));
    profiles.push(detailed ? { speed: paceStep ** k, stations: rows } : rows.map(row => (lifetimeOnly ? row.burst.lifetime : row.burst.exposure).mean));
  }
  assert(profiles.length, 'Unknown walking pace');
  output[template.id] = byPace ? profiles : profiles[0];
}
assert(Object.keys(output).length, 'Unknown level');
console.log(JSON.stringify(detailed ? { city, viewport, tick, sampleTicks, cycles, wheel: dense ? 'maximum motor, no hand' : { angularSpeed }, data: output } : output, null, 2));
