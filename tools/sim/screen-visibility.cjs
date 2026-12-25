/** Measure the stock opening camera on a fully upgraded, empty-start airport against the real GPU depth buffer.
 * Run from the repository root: node tools/sim/screen-visibility.cjs /tmp/airport-screen 60 2 60,75,90
 * Arguments after the output folder: city, device pixel ratio, sample seconds, WebGPU or WebGL, venue 1–7, terminal or opening.
 * For the mixed-size regression: node tools/sim/screen-visibility.cjs /tmp/subway-size --subway-upgrade
 * Requires the regular Vite dev server and the Playwright installation used by the trailer tools.
 */
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { chromium } = require(path.resolve('trailer/node_modules/playwright'));

function seedVenue(city,venue,opening) {
  if (opening && city === 1 && venue === 1) {
    localStorage.removeItem('get-them-out:player');
    return;
  }
  const level = screenLevelForCity(venue - 1, city);
  const seed = { version: 3, wheelCatalog: 1, venueLayout: 'itinerary', location: city - 1, levelIndex: venue - 1, levelAdmitted: opening ? 0 : 1000, admitted: 1000,
    crankHintDone: true, stationCreditUnit: 'passengers', stationCredit: level.stations.map((s,i) => opening ? (s.startWalkers ?? (i === 0 ? 1 : 0)) : 0),
    run: { stations: level.stations.map((_,i) => opening ? (i === 0 ? 1 : 0) : level.maxStationLevel), upgrades: opening ? [] : level.upgrades.map(u => u.id),
      door: Object.fromEntries(Object.entries(level.door).map(([id, prices]) => [id, opening ? 0 : prices.length])) },
    levelSpentRings: '0', levelPeakRings: '0', rings: '0', gems: '0', questsClaimed: [] };
  localStorage.setItem('get-them-out:player', JSON.stringify(seed));
}

function advance({seconds,turnsPerSecond}) {
  const { view, hud } = window.screenProbe;
  const steps = Math.round(seconds * 60);
  if (steps === 0) { view.world.update(0); hud.update(0); }
  for (let done = 0; done < steps; ) {
    // The regular world update clamps to four 60 Hz ticks. All transport, wheel, earning
    // and passenger updates run on their original fixed clock, with no injected people.
    const n = Math.min(turnsPerSecond ? 1 : 4, steps - done);
    if (turnsPerSecond) view.world.crank(2*Math.PI*turnsPerSecond/60, 1/60);
    view.world.update(n / 60);
    if (view.worldFx?.stats.effectCount) view.worldFx.update(n / 60);
    hud.update(n / 60);
    done += n;
  }
  view.world.prepare(view.renderer);
  view.renderer.render(view.world.scene, view.world.camera);
  view.ui.render();
}

async function measure(compareSize = false) {
  const { view, game } = window.screenProbe;
  const r = view.renderer, w = view.world, crowd = w.crowd;
  const { TSL, RenderTarget, Color, NoBlending, NearestFilter, LinearSRGBColorSpace } = window.screenThree;
  const { width, height, clientWidth, clientHeight } = r.domElement;
  const ratio = width / clientWidth;
  const backend = r.backend.constructor.name;
  const gl = !!r.backend.isWebGLBackend;
  const target = new RenderTarget(width, height, { samples: 0, minFilter: NearestFilter, magFilter: NearestFilter });
  target.texture.colorSpace = LinearSRGBColorSpace;
  const ui = view.ui.inputCanvas;
  const overlay = document.createElement('canvas');
  overlay.width = width; overlay.height = height;
  const ctx = overlay.getContext('2d', {willReadFrequently:true});
  view.ui.render();
  ctx.drawImage(ui, 0, 0);
  const hud = ctx.getImageData(0, 0, width, height).data;
  let hudCover = 0;
  for (let i = 3; i < hud.length; i += 4) if (hud[i] >= 128) hudCover++;
  if (!hudCover || hudCover === width * height) throw Error('Expected a partially transparent HUD');
  const batches = [['regular', crowd.center], ['airborne', crowd.flying], ['dense', crowd.dense?.batch]];
  const assigned = new Map(), groups = {};
  let next = 1;
  for (const [label, batch] of batches) {
    if (!batch?.root.visible) continue;
    const tiers = ['body', 'sprite', 'point'].filter(name => batch[name].visible);
    if (tiers.length !== 1) throw Error('Bad crowd tier ' + tiers.join(','));
    const shape = batch[tiers[0]], count = shape.geometry.instanceCount;
    groups[label] = { tier: tiers[0], submitted: count, first: next, last: next + count - 1 };
    assigned.set(shape, next);
    next += count;
  }
  const lane = w.plaza?.dense;
  const station = new Int16Array(next).fill(-1), stage = new Int16Array(next).fill(-1);
  if (groups.dense) {
    let id = groups.dense.first;
    const coords = crowd.dense.positions;
    for (const p of lane.people) {
      const { x, z, y } = p;
      if (p.scale <= .001 || !crowd.visibility.containsFigure(crowd.worldX+x, crowd.worldZ+z, y, p.scale)) continue;
      const i = id - groups.dense.first;
      if (Math.abs(coords.getX(i)-x) > .0001 || Math.abs(coords.getY(i)-z) > .0001 || Math.abs(coords.getW(i)-y) > .0001) {
        throw Error('Station-to-rendered-instance mapping mismatch at '+i);
      }
      station[id] = p.station; stage[id] = p.stage; id++;
    }
    if (id !== groups.dense.last+1) throw Error('Dense submission contract changed');
  }
  if (next >= 0x1000000) throw Error('Too many instances for RGB IDs');
  const swaps = [], created = new Set();
  const shared = new Map();
  const previousTarget = r.getRenderTarget(), background = w.scene.background;
  const clear = new Color();
  r.getClearColor(clear);
  const clearAlpha = r.getClearAlpha();
  const classify = (ids, filterHud, samples=1) => {
    const areas = new Uint32Array(next);
    const lo = new Uint16Array(next).fill(height), hi = new Uint16Array(next);
    let bodyPixels = 0;
    for (let y = 0; y < height; y++) {
      const hudY = gl ? height - 1 - y : y;
      for (let x = 0; x < width; x++) {
        if (filterHud && hud[(hudY * width + x) * 4 + 3] >= 128) continue;
        const pixel = y * width + x;
        for (let sample=0; sample<samples; sample++) {
          const i = pixel*4;
          const id = samples === 1 ? ids[i] + ids[i+1]*256 + ids[i+2]*65536 : ids[pixel*samples+sample];
          if (!id) continue;
          if (id >= next) throw Error('ID outside issued range: '+id+', allowed '+(next-1));
          bodyPixels++; areas[id]++;
          lo[id] = Math.min(lo[id], y); hi[id] = Math.max(hi[id], y);
        }
      }
    }
    bodyPixels /= samples;
    const count = predicate => areas.reduce((n, pixels, id) => n + (predicate(pixels, id) ? 1 : 0), 0);
    const groupCounts = (index, keys) => {
      const rows = keys.map(name => ({name, submitted:0, anySample:0, native:0, css1:0, css4:0}));
      for (let id=1; id<next; id++) {
        const row=rows[index[id]];
        if (!row) continue;
        row.submitted++;
        if (areas[id]) row.anySample++;
        if (areas[id] >= samples) row.native++;
        if (areas[id] >= samples*ratio**2) row.css1++;
        if (areas[id] >= samples*4*ratio**2) row.css4++;
      }
      return rows;
    };
    const bodyHeights = {};
    if (compareSize && filterHud) for (const [label, group] of Object.entries(groups)) {
      const heights = [];
      for (let id = group.first; id <= group.last; id++) {
        if (areas[id] >= samples) heights.push(hi[id] - lo[id] + 1);
      }
      heights.sort((a, b) => a - b);
      bodyHeights[label] = { count: heights.length, median: heights[Math.floor(heights.length * .5)],
        p90: heights[Math.floor(heights.length * .9)] };
    }
    return { ...(compareSize && filterHud && {bodyHeights}), ...(filterHud && {byStage:groupCounts(stage,['emerge','walk','wait','ride','leave']),
      byStation:groupCounts(station,game.run.def.stations.map(s=>s.id))}), atLeastOneSample: count(a => a > 0), atLeastOneDevicePixel: count(a => a >= samples), atLeastOneCssPixelArea: count(a => a >= samples * ratio ** 2),
      atLeastFourCssPixelArea: count(a => a >= samples * 4 * ratio ** 2),
      atLeastFourCssPixelsTallAndFourCssPixelArea: count((a, id) => a >= samples * 4 * ratio ** 2 && hi[id] - lo[id] + 1 >= 4 * ratio),
      bodyPixels, viewportCoverage: bodyPixels / (width * height) };
  };
  function marker(material, base) {
    if (!base && shared.has(material)) return shared.get(material);
    if (!material.isNodeMaterial || material.fragmentNode) throw Error('Unsupported scene material ' + material.type);
    const m = material.clone();
    created.add(m);
    if (m.transparent) m.alphaTest = Math.max(m.alphaTest, .5);
    m.blending = NoBlending;
    if (base) {
      const id = TSL.instanceIndex.add(TSL.uint(base));
      const byte = shift => id.shiftRight(shift).bitAnd(255).toFloat().div(255);
      m.outputNode = TSL.vec4(byte(0), byte(8), byte(16), 1);
    } else {
      m.outputNode = TSL.vec4(0, 0, 0, 1);
      shared.set(material, m);
    }
    return m;
  }
  try {
    w.scene.traverseVisible(object => {
      if (!object.material) return;
      const original = object.material, base = assigned.get(object);
      swaps.push([object, original]);
      object.material = Array.isArray(original) ? original.map(m => marker(m, base)) : marker(original, base);
    });
    w.scene.background = new Color(0);
    r.setClearColor(0, 1);
    r.setRenderTarget(target);
    r.render(w.scene, w.camera);
    const bytes = await r.readRenderTargetPixelsAsync(target, 0, 0, width, height);
    if (bytes.length !== width * height * 4) throw Error('Unexpected readback format');
    const world = classify(bytes, false), gameplay = classify(bytes, true);
    let multisample;
    if (!gl && r.samples === 4) {
      // A resolved RGB texture averages neighboring IDs. Read each original hardware sample instead.
      const multi = new RenderTarget(width,height,{samples:4,storeMultisampledColorBuffer:true,resolveColorBuffer:false});
      multi.texture.colorSpace = LinearSRGBColorSpace;
      r.setRenderTarget(multi); r.render(w.scene,w.camera);
      const gpu = r.backend.device;
      const source = r.backend.get(multi.texture).msaaTexture;
      if (!source || source.sampleCount!==4) throw Error('Missing four-sample ID texture');
      const byteSize = width*height*4*4;
      const ids = gpu.createBuffer({size:byteSize,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_SRC});
      const read = gpu.createBuffer({size:byteSize,usage:GPUBufferUsage.MAP_READ|GPUBufferUsage.COPY_DST});
      const code = `@group(0) @binding(0) var source: texture_multisampled_2d<f32>;
        @group(0) @binding(1) var<storage,read_write> ids: array<u32>;
        @compute @workgroup_size(8,8) fn main(@builtin(global_invocation_id) gid:vec3<u32>) {
          let dims=textureDimensions(source); if(any(gid.xy>=dims)){return;}
          for(var s=0u;s<4u;s++){
            let c=vec3<u32>(round(255.0*textureLoad(source,vec2<i32>(gid.xy),s).rgb));
            ids[(gid.y*dims.x+gid.x)*4u+s]=c.x+(c.y<<8u)+(c.z<<16u);
          }
        }`;
      try {
        const pipeline = await gpu.createComputePipelineAsync({layout:'auto',compute:{module:gpu.createShaderModule({code}),entryPoint:'main'}});
        const group=gpu.createBindGroup({layout:pipeline.getBindGroupLayout(0),entries:[
          {binding:0,resource:source.createView()},{binding:1,resource:{buffer:ids}}]});
        const encoder=gpu.createCommandEncoder(), pass=encoder.beginComputePass();
        pass.setPipeline(pipeline); pass.setBindGroup(0,group); pass.dispatchWorkgroups(Math.ceil(width/8),Math.ceil(height/8)); pass.end();
        encoder.copyBufferToBuffer(ids,0,read,0,byteSize); gpu.queue.submit([encoder.finish()]); await read.mapAsync(GPUMapMode.READ);
        const values=new Uint32Array(read.getMappedRange());
        multisample={samples:4,world:classify(values,false,4),gameplay:classify(values,true,4)};
        if (gameplay.atLeastOneDevicePixel > 0 && !multisample.gameplay.atLeastOneSample) throw Error('Empty multisample ID readback');
      } finally {
        ids.destroy(); read.destroy(); r.setRenderTarget(target); multi.dispose();
      }
    }
    // With the same opaque/alpha-tested airport and every tracked body removed, no ID may remain.
    for (const shape of assigned.keys()) shape.visible = false;
    r.render(w.scene, w.camera);
    const empty = await r.readRenderTargetPixelsAsync(target, 0, 0, width, height);
    for (let i = 0; i < empty.length; i += 4) if (empty[i] || empty[i+1] || empty[i+2]) {
      throw Error('Unlabeled scenery produced a person ID');
    }
    if (next > 1 && !(world.atLeastOneDevicePixel > 0)) console.warn('All submitted people are occluded');
    return { city: game.data.location+1, level: game.levelIndex+1, backend, css: [clientWidth, clientHeight],
      buffer: [width,height], dpr: devicePixelRatio, hudCover, groups, submitted: next - 1,
      stationPeoplePerSecond: game.run.totalWalkersPerSecond, denseResidents: lane?.people.length, denseHeightDevicePixels: crowd.height*crowd.pixelsPerHeight,
      stages: lane?.people.reduce((acc, p) => (acc[p.stage]++, acc), [0,0,0,0,0]), zoom: w.camera.zoom,
      world, gameplay, multisample, normalAntialias:r.samples, centerMaskSamples:1 };
  } finally {
    for (const shape of assigned.keys()) shape.visible = true;
    for (const [o, material] of swaps) o.material = material;
    w.scene.background = background;
    r.setRenderTarget(previousTarget);
    r.setClearColor(clear, clearAlpha);
    target.dispose();
    for (const m of created) m.dispose();
  }
}

async function frameTiming(seconds) {
  const {view,hud}=window.screenProbe, intervals=[];
  const interval=await new Promise(resolve => {
    let start, previous, measured;
    view.start(now=>{
      start ??= now;
      if (now-start < 2000) return;
      measured ??= now;
      if (previous!==undefined) intervals.push(now-previous);
      previous=now;
      if (now-measured >= seconds*1000) {
        void view.renderer.setAnimationLoop(null);
        resolve(now-measured);
      }
    },dt=>hud.update(dt));
  });
  intervals.sort((a,b)=>a-b);
  const percentile=f=>intervals[Math.min(intervals.length-1,Math.floor(intervals.length*f))];
  return {actualSeconds:interval/1000,frames:intervals.length,fps:intervals.length*1000/interval,
    medianMs:percentile(.5),p95Ms:percentile(.95),startupExcludedSeconds:2};
}

async function checkSubwayUpgrade(page, destination) {
  await page.evaluate(() => {
    const { game, view } = window.screenProbe;
    // Start with a fresh Subway and use normal station purchases. The fixture funds each rank.
    const preview = new game.run.constructor(game.run.def, game.run.snapshot());
    while (!preview.denseTraffic && preview.upgradeStation(0)) { /* Find the actual crossover rank. */ }
    if (!preview.denseTraffic) throw Error('Subway did not cross to packed lanes');
    while (game.run.stationLevels[0] < preview.stationLevels[0] - 1) {
      game.topUpRings(game.run.stationCost(0));
      if (!game.buyStation(0)) throw Error('Could not reach the rank before the crossover');
    }
    if (game.run.denseTraffic) throw Error('Expected ordinary traffic before the crossover');
    view.world.focusWheel();
  });
  await page.evaluate(advance, {seconds:16});
  const before = await page.evaluate(measure, true);
  const beforeHeight = (before.multisample?.gameplay ?? before.gameplay).bodyHeights.regular.p90;
  await page.evaluate(() => {
    const { game } = window.screenProbe;
    game.topUpRings(game.run.stationCost(0));
    if (!game.buyStation(0) || !game.run.denseTraffic) throw Error('Upgrade did not switch to packed traffic');
  });
  await page.evaluate(advance, {seconds:8});
  await page.screenshot({path: path.join(destination, 'subway-upgrade.png')});
  const result = await page.evaluate(measure, true);
  const heights = (result.multisample?.gameplay ?? result.gameplay).bodyHeights;
  fs.writeFileSync(path.join(destination, 'subway-upgrade.json'), JSON.stringify(result, null, 2) + '\n');
  console.log('Before upgrade p90', beforeHeight, 'after upgrade heights', heights);
  if (!(heights.regular?.count >= 5 && heights.dense?.count >= 5)) throw Error('Expected both passenger groups on screen');
  if ([heights.regular, heights.dense].some(group => Math.abs(beforeHeight - group.p90) > beforeHeight * .15) || result.groups.regular.tier !== result.groups.dense.tier)
    throw Error('Walkers at the wheel and new arrivals have different rendered sizes');
}

async function main() {
  const args = process.argv.slice(2);
  const subwayUpgrade = args[1] === '--subway-upgrade';
  const [destination, cityRaw = '60', dprRaw = '2', seconds = '60,75,90', api = 'WebGPU', venueRaw = '7', state = 'terminal', input = 'motor'] = subwayUpgrade ? [args[0], '1', '2', '0', 'WebGPU', '1', 'opening'] : args;
  const venue = Number(venueRaw), opening = state === 'opening';
  const city = Number(cityRaw), dpr = Number(dprRaw), times = seconds.split(',').map(Number);
  if (!destination || !Number.isInteger(venue) || venue < 1 || venue > 7 || !['motor','hand'].includes(input) || !['opening','terminal'].includes(state) || !Number.isInteger(city) || city <= 0 || dpr <= 0 ||
    times.some((t,i) => !Number.isInteger(t) || t <= (times[i-1] ?? -1))) throw Error('Invalid output, city, DPR or sample times');
  fs.mkdirSync(destination, { recursive: true });
  const tracked = ['src/game/Crowd.ts','src/game/crowd/crowdMaterials.ts','src/game/crowd/DensePassengers.ts','src/game/crowd/DoorTraffic.ts','src/game/crowd/DenseCrowdBatch.ts','src/game/crowd/CrowdBatch.ts',
    'src/game/economy/StationCrowd.ts','src/game/data/route-exposure-dense.json','src/game/data/wheel-flow.json',
    'src/game/data/station-layouts.json','src/game/data/crowd-balance.json','src/game/data/route-lifetime.json'];
  const inputs = Object.fromEntries(tracked.filter(f=>fs.existsSync(f)).map(f=>[f,createHash('sha256').update(fs.readFileSync(f)).digest('hex')]));
  const browser = await chromium.launch({ channel: 'chrome', headless: true,
    args: ['--enable-unsafe-webgpu','--enable-gpu','--ignore-gpu-blocklist','--use-angle=metal'] });
  try {
    const page = await browser.newPage({ viewport: {width:390, height:844}, deviceScaleFactor:dpr });
    // Keep measurements on the initial module graph while other editors save into the dev checkout.
    await page.routeWebSocket('**/*', () => {});
    page.on('pageerror', e => console.error(e.message));
    await page.route('**/src/main.ts*', async route => {
      const response = await route.fetch(), src = await response.text();
      const source = src.replace(/view\.start\(debug\.frame,[^\n]+?\);/, 'window.screenProbe = { view, game, hud };');
      if (source === src) throw Error('Game boot hook changed');
      const seed = '(' + seedVenue + ')(' + city + ',' + venue + ',' + opening + ');\n';
      await route.fulfill({ response, body:'import { levelForCity as screenLevelForCity } from "/src/game/economy/Balance.ts";\n' + seed + source });
    });
    await page.route('**/src/engine/GameView.ts*', async route => {
      const response = await route.fetch(), src = await response.text();
      const three = src.match(/from\s+("[^"]*three_webgpu[^"]*")/);
      if (!three) throw Error('GameView Three module changed');
      await route.fulfill({response, body: 'import * as screenThree from ' + three[1] + '; window.screenThree = screenThree;\n' + src});
    });
    // Analytics and remote deployment checks have no bearing on local scene measurements.
    await page.route(/^https:\/\//, route => route.abort());
    const origin = process.env.SCREEN_GAME_URL || 'http://127.0.0.1:5190';
    await page.goto(origin + (api === 'WebGL' ? '/?webgl' : '/'));
    await page.waitForFunction(() => window.screenProbe, null, { timeout: 90000 });
    if (subwayUpgrade) return await checkSubwayUpgrade(page, destination);
    const records = [];
    const hardware=await page.evaluate(()=>{
      const renderer=window.screenProbe.view.renderer;
      const info=renderer.backend.device?.adapterInfo;
      const canvas=document.createElement('canvas'), gl=canvas.getContext('webgl2'), ext=gl?.getExtension('WEBGL_debug_renderer_info');
      return {webgpu:info&&{vendor:info.vendor,architecture:info.architecture,device:info.device,description:info.description,
        fallback:info.isFallbackAdapter},webgl:ext&&gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)};
    });
    let previous = 0;
    const stem = (venue === 7 ? 'airport' : 'level-' + venue) + (opening ? '-opening' : '') + (input === 'hand' ? '-hand' : '') + '-city-' + city + '-dpr-' + dpr + '-' + api.toLowerCase();
    for (const t of times) {
      await page.evaluate(advance, {seconds:t - previous, turnsPerSecond:input === 'hand' ? 1.5 : 0});
      await page.screenshot({path: path.join(destination, stem + '-' + t + 's.png')});
      const result = await page.evaluate(measure);
      records.push({seconds:t, input, ...result});
      fs.writeFileSync(path.join(destination, stem + '.json'), JSON.stringify({browser:browser.version(), inputs, hardware, samples:records}, null, 2) + '\n');
      console.log(JSON.stringify({seconds:t, ...result}));
      previous = t;
    }
    const profileSeconds=Number(process.env.SCREEN_PROFILE_SECONDS ?? 0);
    if(profileSeconds>0) {
      const report=await page.evaluate(require('./screen-profile.cjs'),profileSeconds);
      fs.writeFileSync(path.join(destination,stem+'-timing.json'),JSON.stringify({hardware,inputs,report},null,2)+'\n');
    }
    const secondsToMeasure=Number(process.env.SCREEN_FRAME_SECONDS ?? 0);
    if(secondsToMeasure>0) {
      const frameTime=await page.evaluate(frameTiming,secondsToMeasure);
      console.log(JSON.stringify(frameTime));
      fs.writeFileSync(path.join(destination, stem + '.json'),JSON.stringify({browser:browser.version(),inputs,hardware,samples:records,frameTime},null,2)+'\n');
    }
  } finally { await browser.close(); }
}
main().catch(e => { console.error(e); process.exitCode = 1; });
