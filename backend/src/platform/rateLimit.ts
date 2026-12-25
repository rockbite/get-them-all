import type { ServiceContext } from '../module';
import { ApiError } from './errors';
const script =
  "local c=redis.call('incr',KEYS[1]); if c==1 then redis.call('expire',KEYS[1],ARGV[1]) end; return {c,redis.call('ttl',KEYS[1])}";
let nextLog = 0;
export async function rateLimit(ctx: ServiceContext, key: string, limit: number, seconds: number) {
  try {
    const [count, ttl] = (await ctx.redis.eval(script, 1, ctx.config.redisPrefix + 'rl:' + key, seconds)) as [
      number,
      number,
    ];
    if (count > limit) throw new ApiError(429, 'rate_limited', 'Too many requests.', Math.max(1, ttl));
  } catch (error) {
    if (error instanceof ApiError) throw error;
    ctx.metrics?.cacheEvent('limiter_error');
    const now = ctx.clock.now().getTime();
    if (now >= nextLog) {
      ctx.log.warn({ err: error }, 'Rate limiter unavailable');
      nextLog = now + 60000;
    }
  }
}
