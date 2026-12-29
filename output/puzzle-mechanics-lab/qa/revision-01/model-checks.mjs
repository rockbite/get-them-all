import assert from 'node:assert/strict';
import { models, Simulator, runReplay } from '../src/engine.mjs';

// Contract checks for the review sandbox. Nothing imports or writes game state.
const checks = [];
function check(name, body) {
  try { body(); checks.push({ name, passed: true }); }
  catch (error) { checks.push({ name, passed: false, error: error.message }); }
}
function advance(sim, beats) { for (let i = 0; i < beats; i++) sim.step(); }
function play(id, actions, beats) {
  const sim = new Simulator(id);
  for (let beat = 0; beat < beats; beat++) {
    for (const [at, action] of actions) if (at === beat) sim.act(action);
    sim.step();
  }
  return sim;
}

for (const [id, model] of Object.entries(models)) {
  for (const kind of ['correct', 'wrong']) check(`${id}: ${kind} replay has its declared consequence`, () => {
    const sim = runReplay(id, kind);
    assert.equal(sim.state.status, model[kind].expected);
    if (kind === 'correct') {
      assert.equal(sim.rescued, sim.total);
      assert(sim.state.actors.filter(a => a.kind === 'human').every(a => a.status === 'rescued'));
    }
    assert.deepEqual(sim.state, runReplay(id, kind).state, 'replay must be deterministic');
  });
  check(`${id}: action and beat undo restore complete state; reset clears history`, () => {
    const sim = new Simulator(id), initial = structuredClone(sim.state);
    const action = sim.controls().find(c => !c.disabled);
    assert(action, 'at least one control is initially available');
    assert.equal(sim.act(action.id), true);
    const afterAction = structuredClone(sim.state);
    assert.equal(sim.step(), true);
    assert.equal(sim.undo(), true);
    assert.deepEqual(sim.state, afterAction);
    assert.equal(sim.undo(), true);
    assert.deepEqual(sim.state, initial);
    assert.equal(sim.undo(), false);
    sim.act(action.id); sim.step(); sim.reset();
    assert.deepEqual(sim.state, initial);
    assert.equal(sim.history.length, 0);
  });
  check(`${id}: unknown actions cannot change state or consume undo`, () => {
    const sim = new Simulator(id), initial = structuredClone(sim.state);
    assert.equal(sim.act('not-a-real-control'), false);
    assert.deepEqual(sim.state, initial);
    assert.equal(sim.history.length, 0);
  });
  check(`${id}: finished replay refuses additional actions and beats`, () => {
    const sim = runReplay(id, 'correct'), before = structuredClone(sim.state), depth = sim.history.length;
    assert.equal(sim.act(model.controls(sim.state)[0].id), false);
    assert.equal(sim.step(), false);
    assert.deepEqual(sim.state, before);
    assert.equal(sim.history.length, depth);
  });
}

for (const upper of [1, 2]) check(`balance: ${upper} upper / ${3-upper} lower is a valid alternative`, () => {
  const sim = new Simulator('balance');
  for (let i=0; i<upper; i++) sim.act('allocate');
  sim.act('launch'); advance(sim,6);
  assert.equal(sim.state.status,'won'); assert.equal(sim.rescued,3);
});
for (const upper of [0, 3]) check(`balance: ${upper} upper is blocked but recoverable without reset`, () => {
  const sim = new Simulator('balance');
  for (let i=0; i<upper; i++) sim.act('allocate');
  sim.act('launch'); advance(sim,2);
  assert.equal(sim.state.status,'blocked'); assert.equal(sim.rescued,0);
  assert(sim.state.actors.every(a=>a.status==='alive'));
  while (![1,2].includes(sim.state.upper)) sim.act('allocate');
  sim.act('launch'); advance(sim,6); assert.equal(sim.state.status,'won');
});

for (const release of [1,4,7]) check(`rhythm: release beat ${release} preserves the entire phase solution`,()=>{
  assert.equal(play('rhythm',[[release,'release']],release+6).state.status,'won');
});
for (const release of [0,2,3,5]) check(`rhythm: shifted release beat ${release} hits a closed shutter`,()=>{
  const sim=play('rhythm',[[release,'release']],release+6);
  assert.equal(sim.state.status,'failed'); assert.equal(sim.rescued,0);
  assert(sim.state.message.includes('phase'));
});

check('battery: removing live bridge power loses its occupant, undo restores that occupant',()=>{
  const sim = new Simulator('battery'); sim.act('A'); advance(sim,2);
  assert.equal(sim.state.actors[0].x,3);
  const occupied=structuredClone(sim.state);
  sim.act('B'); assert.equal(sim.state.status,'failed'); assert.equal(sim.state.actors[0].status,'lost');
  assert.equal(sim.undo(),true); assert.deepEqual(sim.state,occupied);
  sim.step(); assert.equal(sim.state.actors[0].x,4);
  sim.act('B'); advance(sim,2); sim.act('A'); advance(sim,3);
  assert.equal(sim.state.status,'won');
});
check('battery: reselecting current power never drops its occupant',()=>{
  const sim=new Simulator('battery');sim.act('A');advance(sim,2);sim.act('A');
  assert.equal(sim.state.actors[0].status,'alive');assert.equal(sim.state.power,'A');
});
check('linked: blocked parity attempt can be repaired using the same pair controls',()=>{
  const sim=runReplay('linked','wrong');assert.equal(sim.state.status,'blocked');
  sim.act('AB');advance(sim,2);sim.act('BC');advance(sim,5);
  assert.equal(sim.state.status,'won');
});
check('key: remote unlock and handoff cannot bypass the rendezvous',()=>{
  const sim=new Simulator('key');sim.act('unlock');sim.act('pass');
  assert.equal(sim.state.carrier,0);assert.deepEqual(sim.state.unlocked,[false,false]);
  advance(sim,2);sim.act('unlock');sim.step();sim.act('pass');
  assert.equal(sim.state.carrier,0);assert.deepEqual(sim.state.unlocked,[true,false]);
});
check('lure: the one-shot beacon refuses reuse without consuming undo',()=>{
  const sim=new Simulator('lure');sim.act('beacon');sim.step();
  const before=structuredClone(sim.state), depth=sim.history.length;
  assert.equal(sim.act('beacon'),false);assert.deepEqual(sim.state,before);assert.equal(sim.history.length,depth);
});
check('lure: delayed activation keeps the moving threat on the visible traversable floor',()=>{
  for (const delay of [0,1,2]) {
    const sim=new Simulator('lure');advance(sim,delay);sim.act('beacon');
    for (let beat=0;beat<6;beat++) {
      sim.step();const cells=new Set(sim.scene().tiles.map(t=>`${t.x},${t.y}`));
      for(const a of sim.state.actors)if(a.status==='alive')assert(cells.has(`${a.x},${a.y}`),`delay ${delay}: ${a.id} moved off the drawn floor to ${a.x},${a.y}`);
    }
  }
});
check('combo: omitting corridor rotation cannot send a person out of the playable world',()=>{
  const sim=new Simulator('combo');sim.act('hold');sim.act('beacon');
  for(let beat=0;beat<25;beat++) {
    sim.step();const cells=new Set(sim.scene().tiles.map(t=>`${t.x},${t.y}`));
    for(const a of sim.state.actors)if(a.status==='alive')assert(cells.has(`${a.x},${a.y}`),`${a.id} left the board at ${a.x},${a.y}`);
  }
  assert(['failed','blocked'].includes(sim.state.status),'dead end should have an explicit, recoverable consequence');
});

check('flood: split water is an explicit dead end; undo repairs the causal diversion',()=>{
  const sim=new Simulator('flood');sim.act('divert');sim.act('sluice');sim.step();
  sim.act('divert');sim.step();
  assert.equal(sim.state.remaining+sim.state.moat+sim.state.lane,2);
  assert.equal(sim.state.status,'blocked');assert.equal(sim.state.moat,1);assert.equal(sim.state.lane,1);
  assert(sim.state.message.includes('Undo'));
  sim.undo();sim.act('divert');sim.step();sim.act('release');advance(sim,6);
  assert.equal(sim.state.status,'won');assert.equal(sim.state.moat,2);assert.equal(sim.state.lane,0);
});
check('echo: undo restores the pending delayed event before its due beat',()=>{
  const sim=new Simulator('echo');sim.act('pulse');sim.step();
  assert.deepEqual(sim.state.queue,[2]);assert.equal(sim.state.barrier,false);
  const pending=structuredClone(sim.state);sim.step();assert.equal(sim.state.barrier,true);assert.deepEqual(sim.state.queue,[]);
  sim.undo();assert.deepEqual(sim.state,pending);sim.step();assert.equal(sim.state.barrier,true);
});
check('rotor: early rotation stalls safely and can be repaired through direct controls',()=>{
  const sim=new Simulator('rotor');sim.act('rotate');advance(sim,3);
  assert.equal(sim.state.actors[0].x,3);assert.equal(sim.state.actors[0].status,'alive');
  sim.act('rotate');sim.step();assert.equal(sim.state.actors[0].x,4);
  sim.act('rotate');advance(sim,3);assert.equal(sim.state.status,'won');
});

check('combo: the correct replay keeps the zombie on real corridor tiles after the beacon expires',()=>{
  const sim=new Simulator('combo'),script=models.combo.correct;
  for(let beat=0;beat<script.beats;beat++) {
    for(const event of script.actions)if(event.beat===beat)sim.act(event.action);
    const z=sim.state.actors.find(a=>a.kind==='zombie'),before=[z.x,z.y];
    sim.step();
    const tiles=new Set(sim.scene().tiles.map(t=>`${t.x},${t.y}`));
    assert(tiles.has(`${z.x},${z.y}`),`beat ${sim.state.beat}: zombie crossed a wall to ${z.x},${z.y}`);
    assert(Math.abs(z.x-before[0])+Math.abs(z.y-before[1])<=1,'one beat cannot skip a corridor bend');
  }
  assert.equal(sim.state.pulse,0);assert.equal(sim.state.status,'won');
});
check('lure: the correct replay leaves its zombie outside the human rescue pad',()=>{
  const sim=new Simulator('lure'),script=models.lure.correct;
  for(let beat=0;beat<script.beats;beat++) {
    for(const event of script.actions)if(event.beat===beat)sim.act(event.action);
    sim.step();
    const exits=new Set(sim.scene().tiles.filter(t=>t.kind==='exit').map(t=>`${t.x},${t.y}`));
    for(const z of sim.state.actors.filter(a=>a.kind==='zombie'))assert(!exits.has(`${z.x},${z.y}`),`beat ${sim.state.beat}: zombie entered the rescue pad`);
  }
  assert.equal(sim.state.status,'won');
  const human=sim.state.actors.find(a=>a.kind==='human'),zombie=sim.state.actors.find(a=>a.kind==='zombie');
  assert.notDeepEqual([zombie.x,zombie.y],[human.x,human.y]);
});

const failed=checks.filter(c=>!c.passed);
for(const result of checks) console.log(`${result.passed?'PASS':'FAIL'} ${result.name}${result.error?' — '+result.error:''}`);
console.log(`\n${checks.length-failed.length}/${checks.length} concept model checks passed.`);
if(failed.length)process.exitCode=1;
