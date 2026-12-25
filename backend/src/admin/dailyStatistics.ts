import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { validCountry } from '../../../src/shared/countries';
import { clientVersionPattern } from '../platform/clientVersion';
import { AdminError, type Form } from './occurrences';
import type { ServiceContext } from '../module';

const revenue = z.number().nonnegative();
const count = z.int().nonnegative();
const lifetime = z.object({ revenue, users: count });
const versionList = z.array(z.string().regex(clientVersionPattern)).max(2048);
const countryList = z.array(z.string().refine(validCountry)).max(250);
export const defaultExclusions = ['0.1.3'];
const numericOrder = (a: string, b: string) => a.localeCompare(b, 'en', { numeric: true });
const snapshot = z.object({
  versions: versionList.optional(),
  excluded: versionList.optional(),
  checked: z.int().positive(),
  countries: countryList.optional(),
  matureUsers24h: count.optional(),
  retentionUtc: z.array(z.object({ day: count, users: z.int().min(120), retained: count })
    .refine(p => p.retained <= p.users)).optional(),
  ltvUtc: z.array(z.object({ day: count, users: z.int().min(140), revenue })).optional(),
  days: z.array(z.object({ day: z.iso.date(), revenue, installs: count, dau: count, lifetime: lifetime.optional() })).min(1).max(36500),
  forecast: z.object({ revenue: revenue.nullable(), installs: count.nullable(), dau: count.nullable(),
    lifetime: z.object({ revenue: revenue.nullable(), users: count.nullable() }).optional() }),
});
export type DailyStatistics = z.infer<typeof snapshot>;
const key = (ctx: ServiceContext) => ctx.config.redisPrefix + 'admin:daily-statistics';

function snapshotKey(ctx: ServiceContext, excluded: string[], countries: string[]) {
  if (countries.length) return key(ctx) + ':geo:' + countries.join(',') + ':versions:' + excluded.join(',');
  return excluded.length === 1 && excluded[0] === defaultExclusions[0]
    ? key(ctx) : key(ctx) + ':selection:' + excluded.join(',');
}

export async function readDailyStatistics(ctx: ServiceContext, excluded = defaultExclusions, countries: string[] = []): Promise<DailyStatistics | null> {
  const value = await ctx.redis.hget(snapshotKey(ctx, excluded, countries), 'snapshot');
  return value ? JSON.parse(value) : null;
}

export interface StatisticsFilter { versions: string[]; excluded: string[]; countries: string[] }

function selectedCountries(value?: string) {
  const geo = countryList.safeParse(value ? value.split(',') : []);
  if (!geo.success) throw new AdminError('Choose countries from the list.');
  return [...new Set(geo.data)].sort();
}

export async function operatorStatistics(ctx: ServiceContext, username: string | undefined, query: URLSearchParams) {
  const base = await readDailyStatistics(ctx);
  const versions = base?.versions ?? [];
  let excluded = defaultExclusions;
  let countries: string[] = [];
  // Shared links override saved preferences for this request only. Viewers
  // never read or update preferences left over from a previous role.
  if (query.has('version') || query.has('countries')) {
    if (query.has('version')) {
      const selected = versionList.safeParse(query.getAll('version').filter(Boolean));
      if (!selected.success || selected.data.some(v => !versions.includes(v)))
        throw new AdminError('Choose an available app version.');
      excluded = versions.filter(v => !selected.data.includes(v)).sort(numericOrder);
    }
    if (query.getAll('countries').length > 1) throw new AdminError('Choose countries from the list.');
    countries = selectedCountries(query.get('countries') ?? '');
  } else if (username) {
    const { rows: [saved] } = await ctx.db.query<{ excluded_versions: string[]; countries: string[] }>(
      'SELECT excluded_versions,countries FROM admin_statistics_preferences WHERE username=$1', [username]);
    excluded = saved?.excluded_versions ?? defaultExclusions;
    countries = saved?.countries ?? [];
  }
  const filter: StatisticsFilter = { versions, excluded, countries };
  if (versions.length && versions.every(v => excluded.includes(v))) return { report: null, filter };
  if (snapshotKey(ctx, excluded, countries) === key(ctx)) return { report: base, filter };
  if (!versions.length) return { report: null, filter };
  const report = await readDailyStatistics(ctx, excluded, countries);
  if (!report || (base && report.checked < base.checked))
    await ctx.redis.sadd(key(ctx) + (countries.length ? ':pending-geo' : ':pending'), JSON.stringify(countries.length ? { excluded, countries } : excluded));
  return { report, filter };
}

export async function saveStatisticsFilter(ctx: ServiceContext, username: string, form: Form) {
  const catalog = (await readDailyStatistics(ctx))?.versions;
  const shown = versionList.safeParse(form.versions?.split(','));
  if (!catalog || !shown.success || !shown.data.length || shown.data.some(v => !catalog.includes(v)))
    throw new AdminError('The available versions changed. Reload Statistics and try again.', 409);
  const excluded = [...new Set(shown.data.filter(v => form['version_' + v] !== 'on'))].sort(numericOrder);
  await ctx.db.query(`INSERT INTO admin_statistics_preferences (username,excluded_versions,countries) VALUES ($1,$2,$3)
    ON CONFLICT (username) DO UPDATE SET excluded_versions=excluded.excluded_versions,countries=excluded.countries`, [username, excluded, selectedCountries(form.countries)]);
}

export function registerDailyStatisticsPublisher(bridge: FastifyInstance, ctx: ServiceContext) {
  bridge.post('/daily-statistics-filters', async req => {
    const jobs = await ctx.redis.srandmember(key(ctx) + ':pending', 16);
    if ((req.body as {geo?: boolean} | null)?.geo) jobs.push(...await ctx.redis.srandmember(key(ctx) + ':pending-geo', 16));
    return jobs.map(job => JSON.parse(job));
  });
  bridge.post('/daily-statistics', async (req, reply) => {
    const data = snapshot.safeParse(req.body);
    if (!data.success) return reply.code(400).send({ error: 'Invalid daily statistics' });
    const { checked, days } = data.data;
    const lastDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Yerevan' }).format(checked);
    if (checked > +ctx.clock.now() || days.at(-1)!.day !== lastDay ||
        days.some((day, i) => i > 0 && Date.parse(day.day) - Date.parse(days[i - 1]!.day) !== 86400000))
      return reply.code(400).send({ error: 'Invalid statistics dates' });
    const excluded = [...new Set(data.data.excluded ?? defaultExclusions)].sort(numericOrder);
    const countries = [...new Set(data.data.countries ?? [])].sort();
    const destination = snapshotKey(ctx, excluded, countries);
    // Preserve the last complete snapshot if an older job finishes late.
    await ctx.redis.eval(`
      local previous = redis.call('HGET', KEYS[1], 'checked')
      if not previous or tonumber(previous) < tonumber(ARGV[1]) then
        redis.call('HSET', KEYS[1], 'checked', ARGV[1], 'snapshot', ARGV[2])
      end
      if ARGV[3] == 'custom' then
        redis.call('EXPIRE', KEYS[1], 604800)
        redis.call('SREM', KEYS[2], ARGV[4])
      end
      return 1`, 2, destination, key(ctx) + (countries.length ? ':pending-geo' : ':pending'), checked, JSON.stringify(data.data),
      destination === key(ctx) ? 'default' : 'custom', JSON.stringify(countries.length ? { excluded, countries } : excluded));
    return reply.code(204).send();
  });
}
