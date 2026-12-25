import target from './target.json';
export { target };

/** Deliberately no arbitrary target URL or production override. */
export function assertPerformanceEnvironment(env: NodeJS.ProcessEnv) {
  if (env.RAILWAY_PROJECT_ID !== target.projectId || env.RAILWAY_ENVIRONMENT_ID !== target.environmentId ||
      env.RAILWAY_SERVICE_ID !== target.runnerServiceId || env.LTE_ENV !== 'staging' ||
      env.LTE_REDIS_PREFIX !== target.redisPrefix) throw Error('Refusing to run outside the dedicated performance runner.');
  const db = new URL(env.DATABASE_URL ?? ''), redis = new URL(env.REDIS_URL ?? '');
  if (!['postgres:', 'postgresql:'].includes(db.protocol) || db.hostname !== 'postgres.railway.internal' ||
      db.pathname !== '/lte_perf' || redis.protocol !== 'redis:' || redis.hostname !== 'redis.railway.internal')
    throw Error('Performance database/cache identity does not match.');
}

export const scenarios = ['lte-mixed', 'joins', 'scores', 'hot-bucket', 'standings', 'cold-standings',
  'milestones-claims', 'finalization', 'saves', 'campaign', 'downloads', 'account-calendar'] as const;
export type Scenario = typeof scenarios[number];
export interface Options {
  scenario: Scenario; rates: number[]; seconds: number; players: number; maxInflight: number;
  p95Ms: number; maxErrorFraction: number; saveBytes: number; publicEdge: boolean;
}
export function options(args: string[]): Options {
  const pairs = new Map<string, string>();
  const allowed = new Set(['scenario', 'rates', 'seconds', 'players', 'max-inflight', 'p95-ms', 'max-error-fraction', 'save-bytes', 'public-edge']);
  for (let i = 0; i < args.length; i += 2) {
    const key = args[i]?.replace(/^--/, '');
    if (!args[i]?.startsWith('--') || !allowed.has(key) || !args[i + 1] || pairs.has(key)) throw Error('Invalid or duplicate option: ' + args[i]);
    pairs.set(key, args[i + 1]);
  }
  function value(key: string, fallback: number, min: number, max: number, integer = true) {
    const n = Number(pairs.get(key) ?? fallback);
    if (!Number.isFinite(n) || (integer && !Number.isInteger(n)) || n < min || n > max) throw Error('Invalid --' + key);
    return n;
  }
  const scenario = pairs.get('scenario') ?? 'lte-mixed';
  if (!scenarios.includes(scenario as Scenario)) throw Error('Unknown scenario: ' + scenario);
  const rates = (pairs.get('rates') ?? '25,50,100,250,500,1000').split(',').map(Number);
  if (!rates.length || rates.length > 12 || rates.some((n, i) => !Number.isInteger(n) || n < 1 || n > 20000 || (i > 0 && n <= rates[i - 1])))
    throw Error('Rates must be strictly increasing integers from 1 to 20000.');
  const edge = pairs.get('public-edge') ?? 'false';
  if (!['true', 'false'].includes(edge)) throw Error('Invalid --public-edge');
  const result: Options = { scenario: scenario as Scenario, rates, seconds: value('seconds', 120, 5, 3600),
    players: value('players', 20000, 200, 1000000), maxInflight: value('max-inflight', 512, 1, 4096),
    p95Ms: value('p95-ms', 1000, 1, 60000), maxErrorFraction: value('max-error-fraction', .01, 0, 1, false),
    saveBytes: value('save-bytes', 8192, 0, 1048576), publicEdge: edge === 'true' };
  if (['joins', 'milestones-claims'].includes(scenario) && rates.reduce((a, b) => a + b, 0) * result.seconds > result.players)
    throw Error('One-shot scenarios need --players >= sum(rates) * seconds; do not silently recycle joins or claims.');
  if (rates.length * result.seconds > 21600) throw Error('A single run is limited to six hours.');
  if (scenario === 'finalization' && rates.length !== 1) throw Error('Finalization needs one rate per run so each run measures a fresh event ending.');
  return result;
}
