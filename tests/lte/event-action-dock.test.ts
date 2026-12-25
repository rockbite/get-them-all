import assert from 'node:assert/strict';
import test from 'node:test';
import { hudColumns } from '../../src/ui/hud/hudColumns';
import { tileSize } from '../../src/ui/hud/HudTile';
import { EventDockLayout } from '../../src/ui/lte/eventDockLayout';

const { left, right, pitch } = hudColumns;

test('the event action offer sits in the left column, one slot above the event offers', () => {
  const dock = new EventDockLayout();
  for (const docked of [false, true]) for (const slots of [0, 1, 2, 3]) {
    dock.place(844, 0, 34, slots, true, false, docked);
    assert.equal(dock.actionLeft, true, `${slots} slots`);
    assert.equal(dock.actionX, left);
    assert.equal(dock.actionY, dock.offerTop - slots * pitch);
    // The Mini offer tops the stack, one slot above the action while it shows.
    assert.equal(dock.leftTop, dock.actionY - pitch);
    dock.placeAction(slots, false);
    assert.equal(dock.leftTop, dock.actionY);
  }
});

test('on a short screen full of offers the action falls back above Stations instead of leaving the screen', () => {
  const dock = new EventDockLayout();
  for (const height of [568, 585, 667, 844]) for (const slots of [0, 1, 2, 3, 4, 5]) {
    const top = 30;
    dock.place(height, top, 34, slots, true, true, false);
    assert.ok(dock.actionY >= top, `action at ${dock.actionY} on ${height} with ${slots} slots`);
    if (dock.actionLeft) assert.ok(dock.actionY >= dock.band + 60, 'the action stays below the balloon slot');
    else {
      assert.equal(dock.actionX, right);
      assert.equal(dock.actionY, dock.stationY - tileSize / 2 - pitch);
      // No left slot was taken, so the Mini offer keeps the slot above the offers.
      assert.equal(dock.leftTop, dock.offerTop - slots * pitch);
    }
  }
  dock.place(568, 30, 34, 4, true, true, false);
  assert.equal(dock.actionLeft, false);
});
