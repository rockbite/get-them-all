import assert from 'node:assert/strict';
import test from 'node:test';
import { candidates, choosePath, normalFailures, ratio, type Choice, type Normal } from './search';

const base = { gear:4, flywheel:4, motor:4, size:1, blade:1 };
function choice(size:number, error:number, steps=0): Choice {
  return {door:{...base,size},error,steps,delta:10-error,rate:'4e1'};
}

test('searches combined native drive changes and enforces rank bounds and prerequisites', () => {
  const options = candidates(base,{...base,motor:3,size:0,blade:0},{...base,motor:5,size:2,blade:2},1);
  assert(options.some(d => d.motor===5 && d.size===2 && d.blade===2));
  assert(options.every(d => d.gear===4 && d.flywheel===4 && (d.blade===0 || d.size>0)));
  assert.equal(new Set(options.map(d=>JSON.stringify(d))).size,options.length);
});

test('whole-city fit can abandon a closer early match to reach a legal later endpoint', () => {
  const levels = [[choice(2,0),choice(1,1)], [choice(1,0)]];
  assert.deepEqual(choosePath(levels,2)?.map(c=>c.door.size),[1,1]);
  assert.equal(choosePath(levels,.5),undefined);
  levels[0][1].rejected=['station backlog'];
  assert.equal(choosePath(levels,2),undefined);
});

test('equal measurements prefer fewer changes and then a compact door', () => {
  assert.equal(choosePath([[choice(3,0,2),choice(2,0,1),choice(1,0,1)]],0)?.[0].door.size,1);
  assert.equal(ratio('1.1e400','1e400'),1.1);
});

test('throttling station supply cannot turn a weak candidate into a passing door', () => {
  const baseline: Normal = { installed:base, releasedPerSecond:'1e2', paidPerSecond:'1e2',
    targetReleasesPerSecond:'1e2', unpaidAtStart:'0', unpaidAtEnd:'0', samplesAtOrAboveLiveLimit:0,
    occupancy:{turns:3,carryingHalfCoverage:{mean:.8}} };
  const candidate = {...baseline, releasedPerSecond:'5e1',paidPerSecond:'5e1'};
  const floors = {min_fill:0,min_supply_share:.75,min_paid_share:.95,max_fill_loss:.05};
  assert.deepEqual(normalFailures(baseline,baseline,floors),[]);
  assert.deepEqual(normalFailures({...candidate,releasedPerSecond:'0'},baseline,floors),['no station releases in measurement window']);
  assert.deepEqual(normalFailures(candidate,baseline,floors),['station releases fell by over 2%','stations held back supply']);
});
