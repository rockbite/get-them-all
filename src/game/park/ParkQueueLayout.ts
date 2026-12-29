import type { ParkAttraction, ParkPoint } from './ParkCatalog';

/** A queue mark in world space. Vertical queues keep their width when the crowd grows. */
export function parkQueuePoint(a: ParkAttraction, index: number, out: ParkPoint) {
  const q = a.queue, spacing = q.spacing, block = q.columns * q.rows;
  let row: number, column: number;
  if (q.vertical || index < block) {
    row = Math.floor(index / q.columns);
    const headAtLeft = a.entry.x < q.origin.x - (q.columns - 1) * spacing / 2;
    const reverse = row % 2 === 0 ? headAtLeft : !headAtLeft;
    column = reverse ? q.columns - 1 - index % q.columns : index % q.columns;
  } else {
    const extra = index - block, extraColumn = Math.floor(extra / q.overflowRows);
    column = q.columns + extraColumn;
    row = extraColumn % 2 === 0 ? extra % q.overflowRows : q.overflowRows - 1 - extra % q.overflowRows;
  }
  const overflowOffset = !q.vertical && index >= block && q.overflowX !== undefined
    ? q.overflowX - (q.origin.x - q.columns * spacing) : 0;
  out.x = a.position.x + q.origin.x - column * spacing + overflowOffset;
  out.z = a.position.z + q.origin.z + row * spacing;
  return out;
}

/** The clear aisle beside the queue, one row behind the next available place. */
export function parkQueueApproach(a: ParkAttraction, count: number, out: ParkPoint) {
  parkQueuePoint(a, count, out);
  out.x = a.position.x + a.queue.origin.x + a.queue.spacing;
  out.z += a.queue.spacing;
  return out;
}
