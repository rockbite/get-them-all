import type { FastifyInstance, FastifyBaseLogger } from 'fastify';
import type { CalendarResponse } from '../../src/lte/contract/calendar';
import type { Pool, PoolClient } from 'pg';
import type { Redis } from 'ioredis';
import type { Config } from './config';
import type { BackendMetrics } from './monitoring/metrics';
import type { CalendarApi } from './calendar/window';
import type { ContentApi } from './content/repo';
export type Queryable = Pool | PoolClient;
export interface ServerClock {
  now(): Date;
}
export interface ServiceContext {
  metrics?: BackendMetrics;
  config: Config;
  db: Pool;
  redis: Redis;
  clock: ServerClock;
  log: FastifyBaseLogger;
  content: ContentApi;
  calendar: CalendarApi;
}
export type PlayerModule<T> = (v1: FastifyInstance, context: ServiceContext) => T;
export interface MembershipReader {
  joinedOccurrenceIds(playerId: string, limit: number): Promise<readonly string[]>;
  joinedCount(occurrenceId: string): Promise<number>;
}
export interface AwardsReader {
  summary(playerId: string, now: Date): Promise<CalendarResponse['awards']>;
}
declare module 'fastify' {
  interface FastifyRequest {
    player: { id: string; createdAt: Date };
  }
}
