/** Coordinates inside the reward illustration area, measured in the 390-wide event viewport. */
export interface OfferSlot {
  index: number;
  x: number;
  y: number;
  width: number;
  height: number;
  angle: number;
}
export function offerLayout(count: number, selected: number, cashIndex: number) {
  const indexes = Array.from({ length: count }, (_, i) => i);
  const chip = count === 4 && cashIndex >= 0 ? cashIndex : -1;
  const cards = indexes.filter(i => i !== chip);
  const page = Math.max(0, Math.floor(cards.indexOf(selected) / 6));
  const visible = cards.slice(page * 6, page * 6 + 6);
  const slots: OfferSlot[] = [];
  const slot = (index: number, x: number, y: number, width: number, height: number, angle = 0) =>
    slots.push({ index, x, y, width, height, angle });
  if (cards.length === 1) slot(cards[0], 195, 128, 155, 186);
  else if (cards.length === 2) {
    slot(cards[0], 107, 131, 145, 175, -3);
    slot(cards[1], 283, 131, 145, 175, 3);
  } else if (cards.length === 3) {
    const hero = Math.max(0, cards.indexOf(selected));
    // Figma "Contextual pack · Polished": 110 by 160 side cards tilted 8 degrees around a 134 by 174 hero.
    slot(cards[(hero + 2) % 3], 69, 136, 110, 160, -8);
    slot(cards[(hero + 1) % 3], 321, 136, 110, 160, 8);
    slot(cards[hero], 195, 126, 134, 174);
  } else {
    const columns = cards.length === 4 ? 2 : 3;
    const stride = columns === 2 ? 154 : 116;
    visible.forEach((index, position) => {
      const row = Math.floor(position / columns), column = position % columns;
      const rowLength = Math.min(columns, visible.length - row * columns);
      slot(index, 195 + (column - (rowLength - 1) / 2) * stride, 64 + row * 119, stride - 9, 112);
    });
  }
  return { slots, chip, pages: Math.ceil(cards.length / 6), page };
}
