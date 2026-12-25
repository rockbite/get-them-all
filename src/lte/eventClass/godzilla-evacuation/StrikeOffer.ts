import type { PackageAction } from '../EventGameplay';

const silhouette = [
  0, -10, 2, -6, 2, -2, 9, 4, 9, 6, 2, 3, 2, 6, 5, 9, 1, 8, 0, 10, -1, 8, -5, 9, -2, 6, -2, 3, -9, 6, -9, 4, -2,
  -2, -2, -6,
];
const icon: PackageAction['icon'][number][] = [];
for (const [x, y, scale] of [
  [24, 15, 1.1],
  [11, 30, 0.85],
  [37, 30, 0.85],
]) {
  for (const [size, color] of [
    [1.13, 0x263b53],
    [0.87, 0x8ab9d3],
  ]) {
    icon.push({ color, points: silhouette.map((v, i) => (i % 2 ? y : x) + v * scale * size) });
  }
  icon.push({
    color: 0xf4cd7c,
    points: [x, y - 6 * scale, x + 1.6 * scale, y, x, y + 2 * scale, x - 1.6 * scale, y],
  });
}
export const strikeOffer: PackageAction = {
  title: 'Call in a strike',
  description: 'Drive the monster out of the city.',
  gemPrice: '19',
  hourlyIncome: true,
  icon,
};
