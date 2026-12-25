import { currentLocale } from './index';

export function rightToLeft() { return currentLocale() === 'ar'; }

/** Convert a distance from the reading edge into the physical x of a point or rectangle. */
export function inlineX(width: number, start: number, extent = 0) {
  return rightToLeft() ? width - start - extent : start;
}
