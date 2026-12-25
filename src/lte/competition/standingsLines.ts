import type { StandingEntry } from '../contract/competition';
export type StandingsLine = { kind: 'row'; row: StandingEntry } | { kind: 'gap' };
export function standingsLines(entries: readonly StandingEntry[]): StandingsLine[] {
  const lines: StandingsLine[] = [];
  let last = 0;
  for (const row of entries) {
    if (row.place > last + 1) lines.push({ kind: 'gap' });
    lines.push({ kind: 'row', row });
    last = row.place;
  }
  return lines;
}
