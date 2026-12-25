import assert from 'node:assert/strict';
import test from 'node:test';
import { gameContext } from '../../src/analytics/GameContext';
import { RescuePuzzle } from '../../src/game/minigame/RescuePuzzle';
import { rvFunnelFixture } from '../platform/rvFunnelFixture';
import { analyticsFixture, maxedRun } from './analyticsFixture';

test('serialized puzzle rows join a playable attempt to its offer between campaign levels', async t => {
  const { game } = analyticsFixture({ levelIndex: 1, run: maxedRun(1), rings: '1e30' }, false);
  t.after(() => game.destroy());
  const { analytics, rows, advance } = rvFunnelFixture(t);
  analytics.setContextProvider(() => gameContext(game));
  game.bindAnalytics(analytics);
  assert.ok(game.finishLevel());
  const offer = game.puzzleOffer(1, 2)!;
  offer.available();
  advance();
  offer.choose(true, true);
  offer.introRequired();
  advance();
  const puzzle = new RescuePuzzle();
  assert.ok(puzzle.beginDrag(0));
  for (let i = 0; i < 50; i++) {
    offer.play(.02);
    const before = puzzle.moveCount;
    puzzle.drag(.01 * puzzle.crank.gearRatio, .02);
    puzzle.update(.02);
    if (before === 0 && puzzle.moveCount === 1) offer.firstMove();
  }
  puzzle.endDrag();
  offer.retryTap('playing');
  advance();
  offer.play(.25); // Canceling the replay resumes the same attempt.
  offer.end(puzzle, 'quit');
  game.continueToNextLevel();
  await analytics.flush();

  assert.deepEqual(rows.filter(r => r.name === 'puzzle' || r.name.startsWith('level'))
    .map(r => [r.name === 'puzzle' ? r.params.action : r.name, r.params.level]), [
    ['level_complete', 2], ['level', 3], ['available', 3], ['accept', 3], ['intro_required', 3],
    ['start', 3], ['first_move', 3], ['retry_tap', 3], ['end', 3], ['level_start', 3],
  ]);
  const events = rows.filter(r => r.name === 'puzzle');
  assert.equal(new Set(events.map(r => r.eventClientId)).size, 7);
  assert.ok(events.every((row, i) => i === 0 || row.time > events[i - 1].time));
  const [available, accept, intro, start, firstMove, retry, end] = events.map(r => r.params);
  const id = available.offer_instance_id;
  assert.match(String(id), /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i);
  for (const { params: p } of events) {
    assert.deepEqual([p.user_id, p.session_id, p.venue_id, p.completed_level, p.puzzle_id, p.offer_instance_id],
      ['installation', analytics.sessionId, 'level-3', 2, 1, id]);
  }
  for (const p of [available, accept, intro]) assert.equal(p.run_number, undefined);
  for (const p of [start, firstMove, retry, end]) {
    assert.deepEqual([p.run_number, p.attempt_number, p.start_type], [1, 1, 'fresh']);
  }
  assert.equal(accept.intro_required, true);
  assert.equal(firstMove.time_to_first_move_sec, .8);
  assert.equal(retry.source, 'playing');
  assert.deepEqual([end.outcome, end.duration_sec, end.move_count, end.gems_granted], ['quit', 1.25, 1, '0']);
  assert.deepEqual([end.survivors_total, end.survivors_rescued, end.survivors_killed, end.survivors_remaining], [12, 0, 0, 12]);
});
