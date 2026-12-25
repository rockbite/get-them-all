import assert from 'node:assert/strict';
import test from 'node:test';
import { doorDockTop } from '../../src/ui/hud/doorDockArt';
import { hudColumns } from '../../src/ui/hud/hudColumns';
import { tileSize } from '../../src/ui/hud/HudTile';
import { EventDockLayout, offerHeight, offerPages, offerSlot, offerWidth } from '../../src/ui/lte/eventDockLayout';

const { left, right, pitch } = hudColumns;

test('offers stack up the left column above the boost and leave the other tiles in place', () => {
  const dock = new EventDockLayout();
  dock.place(844, 30, 34, 0, true, false);
  const empty = { ...dock };
  // Figma "Event HUD" on the 844 reference: the lowest slots, the boost's larger tile and the first offer slot.
  assert.deepEqual([dock.shopX, dock.shopY, dock.managerY, dock.stationY, dock.boostBottom, dock.offerTop, dock.band],
    [left, 665, 689, 625, 656, 537, 188]);
  for (const slots of [1, 2, 3]) {
    dock.place(844, 30, 34, slots, true, false);
    for (const key of ['shopY', 'boostBottom', 'offerTop', 'managerY', 'stationY', 'offerRoom'] as const) assert.equal(dock[key], empty[key]);
    assert.deepEqual(offerSlot(slots - 1), { x: left, y: -(slots - 1) * pitch });
    assert.equal(dock.actionLeft, true);
    assert.equal(dock.actionY, dock.offerTop - slots * pitch);
  }
  dock.place(844, 30, 34, 0, true, false);
  assert.deepEqual({ ...dock }, empty);
});

test('a docked boost frees its slot and lines up with the lowest tiles', () => {
  const dock = new EventDockLayout();
  for (const wheel of [false, true]) for (const slots of [0, 1, 3]) {
    dock.place(844, 30, 34, slots, wheel, false);
    const side = { ...dock };
    dock.place(844, 30, 34, slots, wheel, false, true);
    assert.equal(dock.boostBottom, (wheel ? doorDockTop(844, 34) : 844 - 34) - 3);
    assert.equal(dock.shopY, side.shopY);
    assert.equal(dock.offerTop, side.shopY - pitch, 'the offers drop into the slot the boost left');
    const docked = { ...dock };
    dock.place(844, 30, 34, slots, wheel, true, true);
    assert.deepEqual({ ...dock }, docked, 'a running boost changes nothing once it is docked');
  }
});

test('offer pages shrink to the free slots, and the closing sale takes a page when nothing else fits', () => {
  assert.deepEqual(offerPages(Infinity, 7, true), { size: 3, closingPaged: false });
  assert.deepEqual(offerPages(4, 3, false), { size: 3, closingPaged: false });
  assert.deepEqual(offerPages(4, 4, false), { size: 3, closingPaged: false });
  assert.deepEqual(offerPages(4, 4, true), { size: 2, closingPaged: false });
  assert.deepEqual(offerPages(2, 2, false), { size: 3, closingPaged: false });
  assert.deepEqual(offerPages(2, 3, false), { size: 1, closingPaged: false });
  assert.deepEqual(offerPages(2, 1, true), { size: 3, closingPaged: false });
  assert.deepEqual(offerPages(2, 2, true), { size: 1, closingPaged: true });
  assert.deepEqual(offerPages(2, 0, true), { size: 3, closingPaged: false });
});

// Logical height with the top and bottom safe insets: 16:9 phones with and without a status bar, an 18:9 phone,
// and notched phones at the 844 reference and taller.
const phones = [[693, 0, 0], [693, 20, 0], [780, 24, 0], [844, 30, 34], [844, 47, 34], [900, 47, 34]];

test('on every phone the columns stay on screen and clear of the balloon, the band tiles and each other', () => {
  const dock = new EventDockLayout();
  for (const [height, top, bottom] of phones) for (const docked of [false, true]) for (const boosted of [false, true])
  for (const offers of [0, 1, 2, 3, 5, 7]) for (const closing of [false, true]) for (const action of [false, true]) for (const mini of [false, true]) {
    const state = `${height}/${top}/${bottom} docked=${docked} boosted=${boosted} offers=${offers} closing=${closing} action=${action} mini=${mini}`;
    dock.place(height, top, bottom, 0, true, boosted, docked);
    assert.ok(dock.offerRoom >= 2, 'room for an offer and the pager: ' + state);
    // The slots EventOfferHud fills: one page of offers, the pager, and the closing sale unless it is paged.
    const { size, closingPaged } = offerPages(dock.offerRoom, offers, closing);
    const paged = offers + (closingPaged ? 1 : 0) > size;
    const slots = Math.min(offers, size) + (paged ? 1 : 0) + (closing && !closingPaged ? 1 : 0);
    assert.ok(slots <= dock.offerRoom, state);
    dock.placeAction(slots, action);
    const boostHeight = 62 + (boosted ? 22 : 0);
    const boxes: [string, number, number, number, number][] = [
      // The balloon's art: its capsule from x = 14, the balloon overhanging it and the timer pill under it.
      ['balloon', 12, dock.band + 60, 120, 73],
      ['rank', right, dock.band, tileSize, tileSize],
      ['home', right, dock.band + hudColumns.eventDrop, tileSize, tileSize],
      ['shop', dock.shopX, dock.shopY, tileSize, tileSize],
      ['managers', dock.managerX - tileSize / 2, dock.managerY - tileSize / 2, tileSize, tileSize],
      ['stations', dock.stationX - tileSize / 2, dock.stationY - tileSize / 2, tileSize, tileSize],
      ...docked ? [] : [['boost', dock.boostX, dock.boostBottom - boostHeight, 62, boostHeight] as [string, number, number, number, number]],
      ...Array.from({ length: slots }, (_, slot): [string, number, number, number, number] =>
        ['offer ' + slot, offerSlot(slot).x, dock.offerTop + offerSlot(slot).y, offerWidth, offerHeight]),
      ...action ? [['action', dock.actionX, dock.actionY, tileSize, tileSize] as [string, number, number, number, number]] : [],
      // The Mini offer waits while its slot is taken.
      ...mini && dock.miniFits ? [['mini', left, dock.leftTop, tileSize, offerHeight] as [string, number, number, number, number]] : [],
    ];
    const floor = doorDockTop(height, bottom);
    for (const [name, x, y, w, h] of boxes)
      assert.ok(x >= 0 && x + w <= 390 && y >= top && y + h <= floor, name + ' leaves the screen: ' + state);
    for (const [i, [name, x, y, w, h]] of boxes.entries()) for (const [other, bx, by, bw, bh] of boxes.slice(i + 1))
      assert.ok(x + w <= bx || bx + bw <= x || y + h <= by || by + bh <= y, `${name} covers ${other}: ${state}`);
  }
});

test('the Mini offer waits only when its slot would reach the balloon', () => {
  const dock = new EventDockLayout();
  dock.place(844, 30, 34, 2, true, false);
  dock.placeAction(2, true);
  assert.equal(dock.miniFits, true);
  assert.equal(dock.leftTop, dock.actionY - pitch);
  dock.placeAction(3, true);
  assert.equal(dock.actionLeft, true);
  assert.equal(dock.miniFits, false, 'three offers and the action fill the column');
  dock.placeAction(3, false);
  assert.equal(dock.miniFits, true, 'without the action the Mini offer takes its slot');
});
