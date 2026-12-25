import type { ServiceContext } from './module';

export async function storeMinimums(ctx: ServiceContext) {
  const result = await ctx.db.query<{ revision: number; android: string | null; ios: string | null }>(
    'SELECT revision, android, ios FROM store_minimums ORDER BY revision DESC LIMIT 1',
  );
  return result.rows[0];
}
