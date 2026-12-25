import assert from 'node:assert/strict';
import test from 'node:test';
import { TutorialCheatCommand } from '../../src/debug/TutorialCheatCommand';
import { readTutorialProgress, tutorialFeatures, type TutorialFeature } from '../../src/tutorial/FirstVisitTutorial';
import type { TutorialEvent } from '../../src/tutorial/TutorialEvents';
import { TutorialManager } from '../../src/tutorial/TutorialManager';

// The reveal order from architecture.md, written out again so a changed table is noticed.
const revealedBy: Record<TutorialFeature, TutorialEvent> = {
  quests: 'level-started', 'upgrade-dock': 'admission-quest-claimed', 'station-hint': 'station-affordable', gems: 'gem-earned',
  'general-upgrades': 'upgrade-affordable', 'income-boost': 'income-boost-available', 'balloon-offer': 'balloon-offer-available',
};
const features = Object.keys(revealedBy) as TutorialFeature[];
const events: TutorialEvent[] = ['level-started', 'people-admitted', 'admission-quest-claimed', 'wheel-turned', 'station-affordable', 'station-upgraded',
  'gem-earned', 'upgrade-affordable', 'income-boost-available', 'balloon-offer-available'];

function fixture(saved?: unknown) {
  const player = { tutorials: readTutorialProgress(saved, saved !== undefined) };
  const store = { stored: JSON.stringify(player.tutorials), saves: 0, failingSave: false };
  const save = () => {
    if (store.failingSave) throw Error('quota');
    store.stored = JSON.stringify(player.tutorials);
    store.saves++;
  };
  let tutorial = new TutorialManager(player, save);
  return { player, store, get tutorial() { return tutorial; },
    showing: () => features.filter(id => tutorial.isShowing(id)),
    reload() {
      player.tutorials = readTutorialProgress(JSON.parse(store.stored), true);
      tutorial = new TutorialManager(player, save);
    },
  };
}

test('the table names every feature once and a new player starts with none of them', () => {
  assert.deepEqual([...tutorialFeatures].sort(), [...features].sort());
  const f = fixture();
  for (const id of features) {
    assert.equal(f.tutorial.isRevealed(id), false);
    assert.equal(f.tutorial.isShowing(id), false);
  }
  assert.equal(f.tutorial.revision, 0);
});

test('each feature is revealed by its own event and by no other', () => {
  for (const feature of features) {
    const f = fixture();
    for (const event of events) if (event !== revealedBy[feature]) f.tutorial.events.emit(event);
    assert.equal(f.tutorial.isRevealed(feature), false, feature);
    f.tutorial.events.emit(revealedBy[feature]);
    assert.equal(f.tutorial.isRevealed(feature), true, feature);
  }
});

test('a new player has the quest cards from the level start, and the gems counter from the first gem', () => {
  const f = fixture();
  f.tutorial.events.emit('level-started');
  assert.deepEqual(f.showing(), ['quests']);
  // A gem counts whether a quest or a star paid it, and nothing else brings the counter.
  f.tutorial.events.emit('station-upgraded');
  assert.deepEqual(f.showing(), ['quests']);
  f.tutorial.events.emit('gem-earned');
  assert.deepEqual(f.showing(), ['quests', 'gems']);
  assert.equal(f.tutorial.revision, 2);
});

test('the door panel waits for the player to collect the admission quest', () => {
  const f = fixture();
  for (let i = 0; i < 4; i++) f.tutorial.events.emit('people-admitted');
  assert.deepEqual(f.showing(), []);
  assert.equal(f.store.saves, 0);
  f.tutorial.events.emit('admission-quest-claimed');
  assert.deepEqual(f.showing(), ['upgrade-dock']);
  f.tutorial.events.emit('admission-quest-claimed');
  assert.equal(f.tutorial.revision, 1);
  assert.equal(f.store.saves, 1);
});

test('the balloon waits for its own production milestone after the boost becomes available', () => {
  const f = fixture();
  f.tutorial.events.emit('level-started');
  assert.deepEqual(f.showing(), ['quests']);
  f.tutorial.events.emit('income-boost-available');
  assert.deepEqual(f.showing(), ['quests', 'income-boost']);
  f.tutorial.events.emit('level-started');
  assert.deepEqual(f.showing(), ['quests', 'income-boost']);
  f.tutorial.events.emit('balloon-offer-available');
  assert.deepEqual(f.showing(), ['quests', 'income-boost', 'balloon-offer']);
});

test('the station pointer is dismissed for good by the first station purchase', () => {
  const f = fixture();
  f.tutorial.events.emit('station-affordable');
  assert.equal(f.tutorial.isShowing('station-hint'), true);
  f.tutorial.events.emit('station-upgraded');
  assert.equal(f.tutorial.isRevealed('station-hint'), true);
  assert.equal(f.tutorial.isShowing('station-hint'), false);
  assert.equal(f.tutorial.revision, 2);
  f.tutorial.events.emit('station-affordable');
  f.tutorial.events.emit('station-upgraded');
  f.reload();
  f.tutorial.events.emit('station-affordable');
  assert.equal(f.tutorial.isShowing('station-hint'), false);
  assert.equal(f.store.saves, 2);

  const early = fixture();
  early.tutorial.events.emit('station-upgraded');
  early.tutorial.events.emit('station-affordable');
  assert.equal(early.tutorial.isShowing('station-hint'), false);
  assert.equal(early.tutorial.revision, 0);
  early.reload();
  assert.equal(early.tutorial.isShowing('station-hint'), false);
});

test('the event wake hint retires after ten manual wakes across visits and stays retired on reload', () => {
  const f = fixture({ revealed: [], dismissed: [] });
  for (let i = 0; i < 10; i++) {
    assert.equal(f.tutorial.needsEventStationWakeHint, true);
    f.tutorial.recordEventStationWake();
    f.reload();
  }
  assert.equal(f.tutorial.needsEventStationWakeHint, false);
  f.tutorial.recordEventStationWake();
  assert.equal(f.store.saves, 10);
  f.tutorial.reset();
  f.reload();
  assert.equal(f.tutorial.needsEventStationWakeHint, true);
});

test('events in any order reveal nothing early, and the revision moves only with what is showing', () => {
  let seed = 7;
  const random = (count: number) => {
    seed = Math.imul(seed, 1664525) + 1013904223 | 0;
    return Math.floor((seed >>> 0) / 4294967296 * count);
  };
  for (let run = 0; run < 300; run++) {
    const f = fixture();
    let purchased = false;
    for (let step = 0; step < 14; step++) {
      const event = events[random(events.length)];
      const before = features.filter(id => f.tutorial.isRevealed(id)), shown = f.showing(), revision = f.tutorial.revision;
      f.tutorial.events.emit(event);
      purchased ||= event === 'station-upgraded';
      for (const id of features) {
        if (before.includes(id) || !f.tutorial.isRevealed(id)) continue;
        assert.equal(event, revealedBy[id], id + ' revealed by ' + event);
      }
      if (purchased) assert.equal(f.tutorial.isShowing('station-hint'), false);
      assert.equal(f.tutorial.revision !== revision, f.showing().join() !== shown.join(), event);
    }
  }
});

test('reveals and dismissals are saved as they happen and survive a reload', () => {
  const f = fixture();
  for (const event of ['level-started', 'admission-quest-claimed', 'station-affordable', 'station-upgraded'] as const) {
    f.tutorial.events.emit(event);
  }
  assert.equal(f.store.saves, 4);
  assert.deepEqual(JSON.parse(f.store.stored), { revealed: ['quests', 'upgrade-dock', 'station-hint'], dismissed: ['station-hint'] });
  f.reload();
  assert.deepEqual(f.showing(), ['quests', 'upgrade-dock']);
  assert.equal(f.tutorial.isRevealed('station-hint'), true);
  f.tutorial.events.emit('level-started');
  assert.equal(f.store.saves, 4);
  assert.equal(f.tutorial.revision, 0);
});

test('a save keeps only the features this build knows, and a new game ignores the save', () => {
  const raw = { revealed: ['gems', 'arrival-board', 7, 'quests', 'gems'], dismissed: ['station-hint', 'nope'] };
  assert.deepEqual(readTutorialProgress(raw, true), { revealed: ['quests', 'gems'], dismissed: ['station-hint'] });
  assert.deepEqual(readTutorialProgress(raw, false), { revealed: [], dismissed: [] });
  assert.deepEqual(readTutorialProgress(undefined, false), { revealed: [], dismissed: [] });
});

test('a failed explicit reveal is rolled back and can be retried', () => {
  const f = fixture();
  f.store.failingSave = true;
  assert.throws(() => f.tutorial.reveal('income-boost'), /quota/);
  assert.equal(f.tutorial.isRevealed('income-boost'), false);
  assert.equal(f.tutorial.revision, 0);
  f.store.failingSave = false;
  f.tutorial.reveal('income-boost');
  f.tutorial.reveal('income-boost');
  assert.deepEqual(JSON.parse(f.store.stored).revealed, ['income-boost']);
  assert.equal(f.tutorial.revision, 1);
  assert.equal(f.store.saves, 1);
});

test('a failed save during an event reveal reaches the caller with the reveal kept', () => {
  const f = fixture();
  f.store.failingSave = true;
  assert.throws(() => f.tutorial.events.emit('level-started'), /quota/);
  assert.deepEqual(f.showing(), ['quests']);
  assert.equal(f.tutorial.revision, 1);
});

test('the tutorial command lists, reveals and resets so the flow can be replayed', () => {
  const f = fixture();
  const command = new TutorialCheatCommand(f.tutorial);
  const run = (...args: string[]) => {
    const lines: string[] = [];
    command.execute(args, { print: (message, tone) => lines.push(tone === 'error' ? 'error' : message),
      toggleFpsOverlay: () => false, resetSave() {} });
    return lines;
  };
  assert.deepEqual(run(), tutorialFeatures.map(id => id + ' hidden'));
  f.tutorial.events.emit('station-affordable');
  f.tutorial.events.emit('station-upgraded');
  assert.deepEqual(run('reveal', 'gems').filter(line => !line.endsWith(' hidden')), ['station-hint dismissed', 'gems showing']);
  for (const bad of [['reveal'], ['reveal', 'arrival-board'], ['reveal', 'gems', 'extra'], ['reset', 'gems'], ['hide']]) {
    assert.deepEqual(run(...bad), ['error']);
  }
  assert.deepEqual(f.showing(), ['gems']);

  const revision = f.tutorial.revision;
  assert.deepEqual(run('reset'), tutorialFeatures.map(id => id + ' hidden'));
  assert.equal(f.tutorial.revision, revision + 1);
  assert.deepEqual(JSON.parse(f.store.stored), { revealed: [], dismissed: [] });
  run('reset');
  assert.equal(f.tutorial.revision, revision + 1);
  f.tutorial.events.emit('admission-quest-claimed');
  f.tutorial.events.emit('station-affordable');
  assert.deepEqual(f.showing(), ['upgrade-dock', 'station-hint']);
});
