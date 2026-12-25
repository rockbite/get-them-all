import assert from 'node:assert/strict';
import test from 'node:test';
import { LeaderboardRowWindow } from '../../src/ui/campaign/LeaderboardRowWindow';

function board() {
  const rows: { index: number; visible: boolean; y: number }[] = [];
  const bindings: number[] = [];
  const view = new LeaderboardRowWindow(52, () => {
    const row = { index: -1, visible: false, y: 0 };
    rows.push(row);
    return row;
  }, (row, index) => {
    bindings.push(index);
    row.index = index;
  });
  const visible = () => rows.filter(r => r.visible).map(r => r.index).sort((a, b) => a - b);
  return { rows, bindings, view, visible };
}

test('overlapping rows keep their view and only entering ranks bind', () => {
  const { view, rows, bindings, visible } = board();
  view.update(1, 104, 600);
  const [first, second, third] = rows;
  assert.deepEqual(bindings, [0, 1, 2]);
  view.update(51, 104, 600);
  assert.deepEqual(bindings, [0, 1, 2]);
  view.update(53, 104, 600);
  assert.deepEqual(bindings, [0, 1, 2, 3]);
  assert.deepEqual([first.index, second.index, third.index], [3, 1, 2]);
  view.update(52, 104, 600);
  assert.deepEqual(visible(), [1, 2]);
  view.update(51, 104, 600);
  assert.equal(first.index, 0);
  assert.equal(rows.length, 3);
});

test('600 ranks, flicks, resizes and rubber-band offsets only expose intersecting rows', () => {
  const { view, rows, visible } = board();
  const list = Array.from({ length: 600 }, (_, index) => index);
  function check(offset: number, height: number, count = list.length) {
    view.update(offset, height, count);
    assert.deepEqual(visible(), list.slice(0, count).filter(index =>
      height > 0 && index * 52 < offset + height && (index + 1) * 52 > offset));
    for (const row of rows) if (row.visible) assert.equal(row.y, row.index * 52);
  }
  for (let y = -80; y <= 600 * 52; y += 83) check(y, 260);
  for (let y = 600 * 52 + 90; y > -260; y -= 461) check(y, 260);
  assert.equal(rows.length, 6);
  check(0, 520);
  check(17, 520);
  check(50, 100);
  check(50, 0);
  check(-75, 100, 1);
  check(100, 100, 0);
  assert.equal(rows.length, 11);
});
