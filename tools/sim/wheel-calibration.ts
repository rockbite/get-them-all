/** Run one deterministic 60 Hz scene, using the normal dispatcher, camera, visible instance
 * preparation and paid exit callbacks. Stress replaces only the vehicle arrival schedule. */
import { Matrix4, Vector3 } from 'three/webgpu';
import { strict as assert } from 'node:assert';
import { levelForCity, preCampaignLevels } from '../../src/game/economy/Balance';
import { startingCredit } from '../../src/game/economy/LevelDef';
import { LevelRun } from '../../src/game/economy/LevelRun';
import { BigNumber } from '../../src/game-data/BigNumber';
import type { Walker } from '../../src/game/crowd/DoorTraffic';
import { World } from '../../src/game/World';
import { readSettings } from '../../src/game/settings';
import preferred from '../../src/game/preferred.json';
import { campaignSuppliedWheelCapacity } from './supplied-wheel';
import { levelCrowdPeak } from '../../src/game/economy/CrowdProgression';
import pacing from './crowd-pacing-settings.json';
import { doorUpgradeIds } from '../../src/game/economy/types';

const [mode = 'airport', cityText = '1', input = 'motor', seconds = '120', stressText = '6250', motorRank, flywheelRank] = process.argv.slice(2);
assert(['legacy', 'opening', 'entry', 'level1', 'airport', 'stress'].includes(mode));
assert(['motor', 'hand', 'coast', 'assist'].includes(input));
const city = Number(cityText), level = mode === 'opening' || mode === 'level1' ? 0 : mode === 'entry' ? 1 : 6;
const def = mode === 'legacy' ? preCampaignLevels[level] : levelForCity(level, city), start = new LevelRun(def).snapshot();
if (mode !== 'opening' && mode !== 'entry') {
  start.stations.fill(def.maxStationLevel);
  start.upgrades = def.upgrades.map(u => u.id);
  for (const id of doorUpgradeIds) start.door[id] = def.door[id].length;
}
if (flywheelRank !== undefined) start.door.flywheel = Number(flywheelRank);
if (motorRank !== undefined) start.door.motor = Number(motorRank);
const run = new LevelRun(def, start), world = new World(readSettings(preferred));
const receipts = def.stations.map(() => new BigNumber()), paid = def.stations.map(() => 0);
let firstPaid = 0, time = 0, emitted = 0;
world.startRun({ run, data: { stationCredit: mode === 'opening' || mode === 'entry' ? startingCredit(def) : start.stations.map(() => 0) },
  away: { recordInput() {} }, balloonOfferUntil: 0, balloonOfferAmount: undefined, tick() {},
  admit(_x, _z, _fling, p, amount) { firstPaid ||= time; paid[p.station] += p.weight; receipts[p.station].add(amount); } });
world.resize(390, 844, 844);
const send = world['spawnFromStation'];
world['spawnFromStation'] = (index, count, weight) => {
  const released = send(index, count, weight);
  emitted += released * weight;
  return released;
};
const q = world.plaza!, lanes = q.dense!, dt = 1/60, duration = Number(seconds), warm = Math.floor(duration/2);
let pulseDue = 0, injected = 0, rejected = 0, pulsePaidAfter: number | undefined;
const trackedPulse = new Set<typeof lanes.people[number]>();
const ridingPulse = new Set<Walker>();
if (mode === 'stress') {
  world.stations!.tick = () => {};
  const handoff = lanes['handoff'].bind(lanes);
  lanes['handoff'] = p => {
    const walker = handoff(p);
    if (walker && trackedPulse.delete(p)) ridingPulse.add(walker);
    return walker;
  };
  // A fixed-rate pulse every 0.5 s, with one entire 2 s extra wave at the warm-up boundary.
  world.crowd.traffic.onAdmission = (_x, _z, _fling, p) => {
    if (ridingPulse.delete(p) && !ridingPulse.size && !trackedPulse.size) pulsePaidAfter = time-warm;
    firstPaid ||= time; paid[p.station] += p.weight;
    const amount = BigNumber.pool(run.stationValue(p.station)).mul(p.weight);
    receipts[p.station].add(amount); amount.free();
  };
}
const totals = (v: readonly number[]) => v.reduce((n,x) => n+x,0);
const p95 = (v: number[]) => v.sort((a,b) => a-b)[Math.floor(v.length * .95)];
const snapshots = [], visible: number[] = [], queue: number[] = [], wall: number[] = [];
const stepSample = def.stations.map(() => 0);
const coastRpm: Record<string,number> = {};
let burstTime = 0, burstFront = 0, clearedAfter: number | undefined, endAssistFront: number | undefined;
let released0 = 0, paid0 = 0, unpaid0 = 0, queuePeak = 0, lastTurn = 0;
const wallets0 = receipts.map(() => new BigNumber());
const drawCount = () => world.crowd['center'].geometry.instanceCount + world.crowd['flying'].geometry.instanceCount + lanes.drawn;
for (let frame = 1; frame <= duration * 60; frame++) {
  time = frame / 60;
  if (time >= warm && !burstTime && lanes.waiting >= Math.max(1, run.totalWalkersPerSecond * .10)) {
    burstTime = time;
    burstFront = lanes.waiting;
  }
  if (burstTime && time > burstTime && clearedAfter === undefined && !lanes.waiting) clearedAfter = time - burstTime;
  if (burstTime && time >= burstTime + pacing.wheel.assistSeconds && endAssistFront === undefined) endAssistFront = lanes.waiting;
  if (input === 'assist' && burstTime && time - burstTime < pacing.wheel.assistSeconds) {
    world.crank(2*Math.PI*pacing.wheel.crankTurnsPerSecond*dt, dt);
  }
  if (input === 'hand' || (input === 'coast' && time < warm)) world.crank(2*Math.PI*1.5*dt, dt);
  if (mode === 'stress') {
    pulseDue += Number(stressText)*dt;
    if (frame % 30 === 0) {

      const n = Math.floor(pulseDue);
      let left = n;
      for (let i = 0; i < def.stations.length; i++) {
        const batch = Math.floor(left/(def.stations.length-i)); left -= batch;
        const released = q.unload(i, batch);
        injected += released; rejected += batch - released;
        if (time === warm) {
          const pulse = Math.floor(2*Number(stressText)*(i+1)/def.stations.length)-Math.floor(2*Number(stressText)*i/def.stations.length);
          const first = lanes.people.length, accepted = q.unload(i, pulse);
          for (let k = first; k < lanes.people.length; k++) trackedPulse.add(lanes.people[k]);
          injected += accepted; rejected += pulse - accepted;
        }
      }
      pulseDue -= n;
    }
  }
  const t0 = performance.now();
  world.update(dt);
  if (input === 'coast' && (time === warm || time === warm+1 || time === warm+5 || time === warm+15)) {
    coastRpm[String(time-warm)] = (world.gate.angle-world.gate.previousAngle)/dt*30/Math.PI;
  }
  if (time > warm) wall.push(performance.now()-t0);
  if (frame % 30 !== 0) continue;
  const pending = totals(q.snapshot().queued) + world.crowd.traffic.people.reduce((n,p) =>
    n+(p.station >=0 && p.weight && (p.unpaidAtExit || (!p.tumble && p.state !== 'leaving')) ? p.weight : 0), 0);
  const credited = totals(paid), released = pending + credited;
  assert.equal(released, mode === 'stress' ? injected : emitted);
  if (time === warm) { released0 = released; paid0 = credited; unpaid0 = pending; lastTurn = world.gate.angle; receipts.forEach((r,i) => wallets0[i].set(r)); }
  if (time > warm) {
    visible.push(drawCount()); queue.push(lanes.waiting);
    for (let i = 0; i < stepSample.length; i++) stepSample[i] += lanes.visibleByStation[i];
    for (const p of world.crowd.traffic.people) {
      if (p.station < 0 || !p.weight || p.retired) continue;
      if (world.crowd['visibility'].contains(p.x+world.gate.offsetX,p.z+world.gate.offsetZ,(p.tumble?.y ?? p.floorY)+.68)) stepSample[p.station]++;
    }
    queuePeak = Math.max(queuePeak, lanes.waiting);
  }
  if (time === warm || time === duration || frame%1800 === 0) snapshots.push({ time, released, paid: credited, pending, front: lanes.waiting, visible: drawCount() });
}
const last = snapshots.at(-1)!, window = duration-warm;
// Overlapping heads may project onto the same logical pixel. Count distinct head-centre
// pixels at the final frame to distinguish visible-instance submissions from legibility.
const projection = new Matrix4().multiplyMatrices(world.camera.projectionMatrix, world.camera.matrixWorldInverse);
const point = new Vector3(), pixels = new Uint8Array(390 * 844);
let centresInside = 0, distinctPixels = 0;
function countHead(x:number,y:number,z:number) {
  point.set(world.gate.offsetX+x,y,world.gate.offsetZ+z).applyMatrix4(projection);
  const px = Math.floor((point.x+1)*195), py = Math.floor((1-point.y)*422);
  if (px<0 || py<0 || px>=390 || py>=844 || Math.abs(point.z)>1) return;
  centresInside++;
  const index = py*390+px;
  if (!pixels[index]) { pixels[index] = 1; distinctPixels++; }
}
for (const p of lanes.people) countHead(p.x,p.y+p.scale,p.z);
for (const p of world.crowd.traffic.people) {
  if (p.weight && !p.retired) countHead(p.x,(p.tumble?.y ?? p.floorY)+.85,p.z);
}
const stats = { mode, city, input, warm, window, burstTime, burstFront, clearedAfter, endAssistFront, motorRank:run.door.motor, flywheel:run.door.flywheel, coastRpm:input === 'coast' ? coastRpm : undefined, initialCredit:mode === 'opening' || mode === 'entry', firstPaid,
  target:mode === 'legacy' ? undefined : levelCrowdPeak(city,level+1).toSaveString(), supply:run.totalWalkersPerSecond,
  offered:mode === 'stress'?Number(stressText):undefined, suppliedCapacity:run.def.campaign ? campaignSuppliedWheelCapacity(run.door,input==='hand'?1.5:0,run.motorMultiplier,run.walkSpeed,run.wheelParts) : undefined,
  releasedPerSecond:(last.released-released0)/window, paidPerSecond:(last.paid-paid0)/window,
  unpaidChange:last.pending-unpaid0, waitingMean:totals(queue)/queue.length, waitingPeak:queuePeak, secondsUntilLastPulsePassengerPaid:pulsePaidAfter, rejected,
  portraitInstancesMean:totals(visible)/visible.length, portraitInstancesMax:Math.max(...visible),
  endFrameHeadCentres:centresInside, endFrameDistinctHeadPixels:distinctPixels,
  stationMeanVisible:stepSample.map(n=>n/visible.length), paidByStation:paid, paidRingsPerSecond:receipts.map((r,i)=>r.sub(wallets0[i]).div(window).toSaveString()),
  rpm:(world.gate.angle-lastTurn)/window*30/Math.PI, cpuMsP95:p95(wall), cpuMsMedian:wall[Math.floor(wall.length/2)], snapshots };
console.log(JSON.stringify(stats));
world.dispose();
