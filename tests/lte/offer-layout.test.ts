import assert from 'node:assert/strict';
import test from 'node:test';
import { offerLayout } from '../../src/ui/lte/offerLayout';

test('every reward is reachable in compact, featured and paged packs', () => {
  for (const count of [1, 2, 3, 4, 5, 6, 7, 8, 12, 13, 37]) {
    for (const cash of [-1, 0, count - 1]) {
      const visited = new Set<number>();
      for (let selection = 0; selection < count; selection++) {
        const { slots, chip, pages, page } = offerLayout(count, selection, cash);
        assert.ok(page >= 0 && page < pages);
        assert.ok(slots.length <= 6);
        assert.equal(new Set(slots.map(s => s.index)).size, slots.length);
        assert.ok(selection === chip || slots.some(s => s.index === selection));
        for (const s of slots) {
          assert.ok(s.x - s.width / 2 >= 0 && s.x + s.width / 2 <= 390);
          visited.add(s.index);
        }
        if (chip >= 0) visited.add(chip);
      }
      assert.equal(visited.size, count);
    }
  }
});
