// Run from a Vite browser tab. This check owns its renderer and does not attach a canvas to the game.
import { LinearSRGBColorSpace, OrthographicCamera, Scene, Vector3, UnsignedByteType, WebGPURenderer } from 'three/webgpu';
import { stationLayout } from '../src/game/stations/StationLayout';
import subway from '../src/game/data/levels/level-1.json';
import airport from '../src/game/data/levels/level-7.json';
import { World } from '../src/game/World';

import atlas from '../assets/runtime/managers/field-cards.json';
import config from '../src/game/data/managers.json';
import { ManagerPortrait } from '../src/game/managers/ManagerPortrait';

const portraitIds = Object.keys(import.meta.glob('/assets/runtime/managers/*-ui.glb', { query: '?url' }))
  .map(url => url.split('/').pop().replace(/-ui\.glb$/, '')).sort();

// Hold the real GLB request across a zoom reversal, then exercise the cached handoff
// with duplicate and different outfits. All frames use the world's warmed pipelines.
async function verifyCloseUps(world, draw) {
  const field = world.fieldManagers, camera = world.camera;
  const center = camera.position.clone().addScaledVector(camera.getWorldDirection(new Vector3()), 22);
  const cards = ['pilot', 'nurse', 'pilot'].map((id, i) => ({
    id, position: center.clone().addScaledVector(new Vector3().setFromMatrixColumn(camera.matrixWorld, 0), i - 1),
  }));
  // An offscreen manager neither streams nor keeps the atlas draw alive at close zoom.
  cards.push({ id: 'firefighter', position: new Vector3(999, 0, 999) });
  const baseline = draw();
  const load = world.managers.load;
  let resume;
  const gate = new Promise(resolve => { resume = resolve; });
  const requests = [];
  world.managers.load = async function(url) {
    requests.push(url);
    await gate;
    return load.call(this, url);
  };
  const frame = height => {
    field.update(1 / 60);
    field.selectDetail(camera, height * (camera.top - camera.bottom) / camera.zoom);
    return draw();
  };
  try {
    field.set(cards);
    if (frame(16) !== baseline + 1 || requests.length) throw Error('Distant figures requested a mesh');
    if (frame(128) !== baseline + 1 || requests.length !== 2) throw Error('Cold close-up lost its cards or duplicated a request');
    frame(16);
    resume();
    for (let i = 0; i < 20; i++) {
      await new Promise(requestAnimationFrame);
      if (frame(16) !== baseline + 1) throw Error('Late mesh became visible after zoom-out');
    }
    for (let i = 0; i < 180 && field.mesh.visible; i++) {
      await new Promise(requestAnimationFrame);
      frame(128);
    }
    if (field.mesh.visible || !field.detail.body.visible || draw() !== baseline + 2) throw Error('Expected one live body and one outline draw');
    for (let i = 0; i < 12; i++) frame(16);
    if (!field.mesh.visible || field.detail.body.visible || draw() !== baseline + 1) throw Error('Zoom-out retained close meshes');
    for (let i = 0; i < 12; i++) frame(128);
    if (field.mesh.visible || requests.length !== 2) throw Error('Cached close-up fetched a second time');
  } finally {
    resume();
    world.managers.load = load;
    field.set([]);
  }
}

export async function verifyManagers(forceWebGL = false) {
  const renderer = new WebGPURenderer({ antialias: true, alpha: false, stencil: false,
    outputBufferType: UnsignedByteType, forceWebGL });
  renderer.outputColorSpace = LinearSRGBColorSpace;
  renderer.setSize(180, 180);
  await renderer.init();
  const device = renderer.backend.device ?? renderer.backend.gl;
  const counters = {};
  const original = {};
  const methods = renderer.backend.device
    ? ['createShaderModule', 'createRenderPipeline', 'createRenderPipelineAsync']
    : ['compileShader', 'linkProgram'];
  const world = new World();
  const draw = () => {
    renderer.info.reset();
    renderer.render(world.scene, world.camera);
    return renderer.info.render.drawCalls;
  };

  try {
    if (!portraitIds.length || portraitIds.join() !== [...atlas.managers].sort().join() ||
      config.roster.some(({ id }) => !atlas.managers.includes(id))) throw Error('Field card and portrait rosters differ');
    world.previewLayout(stationLayout(airport));
    await world.warmUp(renderer);
    const baseline = draw();
    const airportTriangles = renderer.info.render.triangles;
    for (const method of methods) {
      counters[method] = 0;
      original[method] = device[method];
      device[method] = function (...args) {
        counters[method]++;
        return original[method].apply(this, args);
      };
    }
    const cards = atlas.managers.map((id, i) => ({ id, position: new Vector3(i % 5 - 2, .05, Math.floor(i / 5)) }));
    for (let start = 0; start < cards.length; start += 10) {
      const group = cards.slice(start, start + 10);
      world.fieldManagers.set(group);
      for (let frame = 0; frame < 3; frame++) {
        if (draw() !== baseline + 1 || renderer.info.render.triangles !== airportTriangles + group.length * 2) {
          throw Error('Expected two triangles per manager in one shared card draw');
        }
      }
      world.fieldManagers.set([]);
      if (draw() !== baseline || renderer.info.render.triangles !== airportTriangles) throw Error('Empty card batch submitted');
    }
    if (Object.values(counters).some(Boolean)) throw Error('First-use card shader work: ' + JSON.stringify(counters));
    const portrait = new ManagerPortrait(world.managers);
    try {
      for (const id of portraitIds) {
        await portrait.show(id);
        renderer.info.reset();
        portrait.render(renderer, 0);
        if (renderer.info.render.drawCalls !== 1 || renderer.info.render.triangles < 1000) {
          throw Error('Expected a shaded 3D portrait for ' + id);
        }
        if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
          const still = portrait.canvas.toDataURL();
          await new Promise(requestAnimationFrame);
          portrait.render(renderer, .75);
          if (still === portrait.canvas.toDataURL()) throw Error('Portrait idle did not move: ' + id);
        }
      }
    } finally { portrait.clear(); }
    if (Object.values(counters).some(Boolean)) throw Error('First-use shader work: ' + JSON.stringify(counters));
    world.fieldManagers.set(cards.slice(0, 10));
    world.previewLayout(stationLayout(subway));
    world.previewLayout(stationLayout(airport));
    await world.warmUp(renderer);
    if (draw() !== baseline + 1 || renderer.info.render.triangles !== airportTriangles + 20) {
      throw Error('Replacing stations lost manager cards or retained old station geometry');
    }
    // Read actual shader output with the card filling the view, including the loop boundary.
    const single = new Scene(), camera = new OrthographicCamera(-1, 1, 1, -1, .1, 10);
    camera.position.set(0, .65, 4);
    world.fieldManagers.set([{ id: 'pilot', position: new Vector3() }]);
    single.add(world.fieldManagers.mesh);
    const poseAfter = dt => {
      world.fieldManagers.update(dt);
      renderer.render(single, camera);
      return renderer.domElement.toDataURL();
    };
    const first = poseAfter(0);
    if (poseAfter(.5 / atlas.fps) !== first) throw Error('Card advanced before one frame elapsed');
    const next = poseAfter(1 / atlas.fps);
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    if ((next === first) !== reduced) throw Error('Unexpected station idle playback');
    const remaining = atlas.frameCount - 1;
    const acrossRow = poseAfter(Math.floor(remaining / 2) / atlas.fps);
    if (!reduced && acrossRow === first) throw Error('Station idle repeated halfway through the loop');
    if (poseAfter(Math.ceil(remaining / 2) / atlas.fps) !== first) throw Error('Station idle did not loop');
    world.scene.add(world.fieldManagers.mesh);
    world.fieldManagers.set([]);
    // The separate unlit animation fixture and the second layout warmup use other pipelines.
    for (const method of methods) counters[method] = 0;
    await verifyCloseUps(world, draw);
    if (Object.values(counters).some(Boolean)) throw Error('Cold close-up shader work: ' + JSON.stringify(counters));
    return { backend: renderer.backend.device ? 'WebGPU' : 'WebGL2', fieldCards: cards.length,
      animatedPortraits: portraitIds.length, sceneDrawsWithoutManagers: baseline, sceneDrawsWithTen: baseline + 1,
      trianglesForTen: 20, closeManagerDraws: 2, counters };
  } finally {
    for (const [method, fn] of Object.entries(original)) device[method] = fn;
    world.dispose();
    renderer.dispose();
  }
}
