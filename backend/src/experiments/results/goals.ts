import { AdminError, type Form } from '../../admin/occurrences';

export const HOUR = 3600000;
export const LOOK_HOURS = 6;
export const PREVIEW_HOURS = 1;
export const GRACE_HOURS = 2;
export const dueAt = (cutoff: number, to: number) => cutoff + (to + GRACE_HOURS) * HOUR;
export const retentionDays = [1, 2, 3, 7, 30];
export const horizons = [1, 6, 24, 72, 168];
export const baseGoals = [
  ...retentionDays.map((d) => [`retention_${d}`, `D${d} retention`, 'rate']),
  ['rpu', 'Total revenue per install', 'usd'],
  ['iap_rpu', 'IAP revenue per install', 'usd'],
  ['rppu', 'IAP revenue per paying install', 'usd'],
  ...['rewarded', 'interstitial'].flatMap((format) => {
    const label = format === 'rewarded' ? 'Rewarded video' : 'Interstitial';
    return [
      [format + '_rpu', label + ' revenue per install', 'usd'],
      [format + '_conversion', label + ' watcher conversion', 'rate'],
      [format + '_count', label + ' watches per install', 'count'],
      [format + '_frequency', label + ' watches per watcher', 'count'],
    ];
  }),
  ['iap_conversion', 'IAP payer conversion', 'rate'],
];
export function describe(key: string) {
  if (key.startsWith('install_retention_'))
    return { label: 'D' + key.slice('install_retention_'.length) + ' new-install retention', unit: 'rate' };
  const entry = baseGoals.find((g) => g[0] === key);
  if (entry) return { label: entry[1], unit: entry[2] };
  const [, level, basis] = key.split('_');
  return {
    label: basis === 'previous' ? `Level ${Number(level) - 1} → ${level}` : `Reach level ${level} from enrollment`,
    unit: 'rate',
  };
}
export function readGoals(form: Form) {
  const goals = baseGoals
    .filter(([key]) => form[key] === 'on')
    .map(([key]) => (form.retentionAnchor === 'install' && key.startsWith('retention_') ? 'install_' + key : key));
  for (const basis of ['install', 'previous']) {
    for (const level of (form[basis] || '')
      .trim()
      .split(/[,\s]+/)
      .filter(Boolean)) {
      if (!/^[1-9]\d{0,5}$/.test(level) || (basis === 'previous' && Number(level) < 2))
        throw new AdminError('Choose positive absolute level numbers. Previous-level funnels start at level 2.');
      goals.push(`level_${level}_${basis}`);
    }
  }
  const unique = [...new Set(goals)];
  const hours = Number(form.hours);
  if (!unique.length || unique.length > 32 || !horizons.includes(hours))
    throw new AdminError('Choose 1–32 goals and an observation window.');
  return { goals: unique, hours };
}
export function windows(goals: string[], hours: number) {
  const result = new Map<string, { from: number; to: number; goals: string[] }>();
  for (const goal of goals) {
    const day = Number(/retention_(\d+)$/.exec(goal)?.[1] ?? 0);
    const slack = goal.startsWith('install_retention_') ? 1 : 0;
    const from = day * 24 - slack,
      to = day ? (day + 1) * 24 + slack : hours;
    const key = from + '/' + to;
    const window = result.get(key) ?? { from, to, goals: [] };
    window.goals.push(goal);
    result.set(key, window);
  }
  const measured = [...result.values()].map((w) => ({ ...w, preliminary: false }));
  return measured.flatMap((w) => {
    const slack = w.goals[0].startsWith('install_retention_') ? 1 : 0;
    return [w, { ...w, to: w.from + PREVIEW_HOURS + 2 * slack, preliminary: true }];
  });
}
