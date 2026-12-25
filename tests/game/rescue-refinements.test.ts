import assert from 'node:assert/strict';
import test from 'node:test';
import { rescueLayouts } from '../../src/game/minigame/RescueLayout';
import { rescueWallPaths } from '../../src/game/minigame/RescueWallPaths';
import { rescueWallGeometry } from '../../src/game/minigame/RescueWallGeometry';
import { rescueMouthHalfAngle } from '../../src/game/minigame/RescueTraffic';
import { referenceSettings } from '../../src/game/settings';
import { readTutorialProgress } from '../../src/tutorial/FirstVisitTutorial';
import { TutorialManager } from '../../src/tutorial/TutorialManager';
import { RescuePuzzleFeedback } from '../../src/debug/RescuePuzzleFeedback';

test('all room and ring walls form one continuous outline with only the rescue exit left open', () => {
  for (const layout of rescueLayouts.filter(layout => !layout.wheels[0].outlets)) {
    const paths = rescueWallPaths(layout, referenceSettings);
    assert.equal(paths.length, 1, `Puzzle ${layout.id} has detached walls`);
    assert.equal(paths[0].closed, false);
    const root = layout.wheels.find(wheel => wheel.nextRoom === -1)!;
    const half = Math.sin(rescueMouthHalfAngle) * root.radius;
    const ends = [paths[0].points[0], paths[0].points.at(-1)!].sort((a, b) => a.x - b.x);
    ends.forEach((point, i) => {
      assert.ok(Math.abs(point.x - (layout.exit[0] + (i ? half : -half))) < 1e-5);
      assert.ok(Math.abs(point.z - (layout.exit[1] - layout.safeRadius - .15)) < 1e-5);
    });
    const geometry = rescueWallGeometry(paths, referenceSettings.wallThickness, referenceSettings.wallHeight);
    try {
      for (const part of [geometry.solid, geometry.shadow]) {
        const count = part.getAttribute('position').count;
        assert.ok(count > 0 && part.index!.count > 0);
        assert.ok(Array.from(part.index!.array).every(index => index >= 0 && index < count));
        for (const attribute of Object.values(part.attributes)) assert.ok(Array.from(attribute.array).every(Number.isFinite));
      }
      const vertices = geometry.solid.getAttribute('position');
      for (let i = 0; i < vertices.count; i++) assert.ok(vertices.getY(i) >= -1e-6 && vertices.getY(i) <= referenceSettings.wallHeight + 1e-6);
    } finally { geometry.solid.dispose(); geometry.shadow.dispose(); }
  }
});

test('two completed rescue introductions persist across sessions and tutorial reset permits teaching again', () => {
  let saved = '';
  const player = { tutorials: readTutorialProgress(undefined, false) };
  let manager = new TutorialManager(player, () => { saved = JSON.stringify(player.tutorials); });
  assert.ok(manager.needsRescueIntro);
  manager.recordRescueIntro();
  assert.equal(player.tutorials.rescueIntroViews, 1);
  player.tutorials = readTutorialProgress(JSON.parse(saved), true);
  manager = new TutorialManager(player, () => { saved = JSON.stringify(player.tutorials); });
  assert.ok(manager.needsRescueIntro);
  manager.recordRescueIntro(); manager.recordRescueIntro();
  assert.equal(player.tutorials.rescueIntroViews, 2);
  assert.equal(manager.needsRescueIntro, false);
  player.tutorials = readTutorialProgress(JSON.parse(saved), true);
  assert.equal(manager.needsRescueIntro, false);
  manager.reset(); assert.ok(manager.needsRescueIntro);
  assert.equal(JSON.parse(saved).rescueIntroViews, undefined);
});

test('failed tutorial saves do not consume a view and invalid counters do not bypass teaching', () => {
  const player = { tutorials: readTutorialProgress(undefined, false) };
  const manager = new TutorialManager(player, () => { throw Error('quota'); });
  assert.throws(() => manager.recordRescueIntro(), /quota/);
  assert.ok(manager.needsRescueIntro); assert.equal(player.tutorials.rescueIntroViews, undefined);
  for (const value of [-1, 1.5, '2', NaN]) assert.equal(readTutorialProgress({ rescueIntroViews: value }, true).rescueIntroViews, undefined);
  assert.equal(readTutorialProgress({ rescueIntroViews: 20 }, true).rescueIntroViews, 2);
  assert.equal(readTutorialProgress({ rescueIntroViews: 2 }, false).rescueIntroViews, undefined);
});

test('renumbering migrates ratings only for the three retained generated boards', () => {
  for (const version of [1, 2]) {
    const offset = version === 1 ? 3 : 0;
    const ratings = { [1 + offset]: 'easy', [4 + offset]: 'right', [91 + offset]: 'hard', [2 + offset]: 'hard', [100 + offset]: 'easy' };
    let saved = JSON.stringify({ version, ratings });
    const storage = { getItem: () => saved, setItem: (_key: string, value: string) => { saved = value; } };
    const feedback = new RescuePuzzleFeedback(storage);
    assert.deepEqual(feedback.export(), [{ id: 1, rating: 'easy' }, { id: 2, rating: 'right' }, { id: 3, rating: 'hard' }]);
    assert.equal(feedback.get(100), undefined);
    feedback.set(7, 'right');
    assert.equal(JSON.parse(saved).version, 3);
    assert.deepEqual(new RescuePuzzleFeedback(storage).export(), [...feedback.export()]);
  }
});
