import { Transform } from 'node:stream';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Pool, QueryResultRow } from 'pg';
import type { BackendMetrics } from './metrics';
import { databaseCall } from './database';

export type BackupPhase = 'before_body' | 'body_and_parse' | 'body_incomplete' | 'pool' | 'write' | 'total'
  | 'body_first_byte' | 'body_transfer' | 'body_parse' | 'body_first_byte_incomplete' | 'body_transfer_incomplete'
  | 'body_max_gap' | 'body_max_gap_incomplete';
interface Observation {
  started: number;
  bodyStarted?: number;
  firstByteAt?: number;
  lastByteAt?: number;
  bodyEndedAt?: number;
  declaredBytes?: number;
  railwayRequestId?: string;
  chunks: number;
  maxGapMs: number;
  bytesBeforeMaxGap: number;
  bytes: number;
  bodyComplete: boolean;
  finished: boolean;
  version: string;
  platform: string;
  stages: Partial<Record<BackupPhase, number>>;
  metrics: BackendMetrics;
}
const requests = new WeakMap<FastifyRequest, Observation>();
function phase(state: Observation, name: BackupPhase, started: number, ended = performance.now()) {
  const seconds = (ended - started) / 1000;
  state.stages[name] = seconds;
  state.metrics.backupPhase(state.version, state.platform, name, seconds);
}

/** Measures only backup uploads; never records the save, credentials or player identity. */
export function registerBackupMonitoring(app: FastifyInstance, metrics: BackendMetrics) {
  function finish(req: FastifyRequest, outcome: string) {
    const state = requests.get(req);
    if (!state || state.finished) return;
    state.finished = true;
    const ended = performance.now();
    if (state.lastByteAt !== undefined) {
      // An unfinished final gap matters even when no next chunk ever arrives.
      if (state.bodyEndedAt === undefined && ended - state.lastByteAt > state.maxGapMs) {
        state.maxGapMs = ended - state.lastByteAt;
        state.bytesBeforeMaxGap = state.bytes;
      }
      const name = state.bodyEndedAt === undefined ? 'body_max_gap_incomplete' : 'body_max_gap';
      phase(state, name, 0, state.maxGapMs);
    }
    if (!state.bodyComplete && state.bodyStarted !== undefined) phase(state, 'body_incomplete', state.bodyStarted);
    if (state.bodyStarted !== undefined && state.bodyEndedAt === undefined) {
      if (state.firstByteAt === undefined) phase(state, 'body_first_byte_incomplete', state.bodyStarted);
      else phase(state, 'body_transfer_incomplete', state.firstByteAt);
    }
    phase(state, 'total', state.started);
    metrics.backupFinished(state.version, state.platform, outcome, state.stages.total!, state.bytes, state.bodyComplete);
    if (state.stages.total! >= 1 || outcome !== '2xx') {
      req.log.info({ backup: { clientVersion: state.version, platform: state.platform, outcome,
        railwayRequestId: state.railwayRequestId, declaredBytes: state.declaredBytes, chunks: state.chunks,
        bytesBeforeMaxGap: state.bytesBeforeMaxGap,
        lastByteAfterBodyStartSeconds: state.lastByteAt === undefined ? undefined : (state.lastByteAt - state.bodyStarted!) / 1000,
        receivedBytes: state.bytes, bodyComplete: state.bodyComplete,
        bodyReceived: state.bodyEndedAt !== undefined, seconds: state.stages } }, 'Backup upload diagnostic');
    }
  }
  app.addHook('onRequest', (req, reply, done) => {
    if (req.method === 'PUT' && req.routeOptions.url === '/v1/account/backup') {
      const version = metrics.backupVersion(req.headers['x-client-version']);
      const header = String(req.headers['x-client-platform']);
      const platform = ['android', 'ios', 'web'].includes(header) ? header : 'unknown';
      const state: Observation = { started: performance.now(), bytes: 0, bodyComplete: false,
        finished: false, version, platform, stages: {}, metrics, chunks: 0, maxGapMs: 0, bytesBeforeMaxGap: 0 };
      requests.set(req, state);
      const length = Number(req.headers['content-length']);
      state.declaredBytes = Number.isSafeInteger(length) && length >= 0 ? length : undefined;
      const railwayId = req.headers['x-railway-request-id'];
      state.railwayRequestId = typeof railwayId === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(railwayId) ? railwayId : undefined;
      metrics.backupStarted(version, platform, state.declaredBytes);
      reply.raw.once('close', () => { if (!reply.raw.writableFinished) finish(req, 'aborted'); });
    }
    done();
  });
  app.addHook('preParsing', (req, _reply, payload, done) => {
    const state = requests.get(req);
    if (!state) return done(null, payload);
    phase(state, 'before_body', state.started);
    state.bodyStarted = performance.now();
    // A forwarding stream preserves backpressure and Fastify's body-limit checks.
    // Listening to raw 'data' before the parser attaches could consume bytes.
    const meter = new Transform({ transform(chunk, _encoding, callback) {
      if (!state.finished && chunk.length > 0) {
        const now = performance.now();
        if (state.firstByteAt === undefined) {
          state.firstByteAt = now;
          phase(state, 'body_first_byte', state.bodyStarted!, now);
        }
        if (state.lastByteAt !== undefined && now - state.lastByteAt > state.maxGapMs) {
          state.maxGapMs = now - state.lastByteAt;
          state.bytesBeforeMaxGap = state.bytes;
        }
        state.lastByteAt = now;
        state.chunks++;
      }
      state.bytes += chunk.length;
      meter.receivedEncodedLength += chunk.length;
      callback(null, chunk);
    } }) as Transform & { receivedEncodedLength: number };
    meter.receivedEncodedLength = 0;
    // Register before Fastify's parser: end means all bytes have been forwarded.
    // This does not replace the parser or consume data ahead of it.
    meter.once('end', () => {
      if (state.finished) return;
      state.bodyEndedAt = performance.now();
      if (state.firstByteAt !== undefined) phase(state, 'body_transfer', state.firstByteAt, state.bodyEndedAt);
    });
    payload.once('error', error => meter.destroy(error));
    done(null, payload.pipe(meter));
  });
  app.addHook('preValidation', (req, _reply, done) => {
    const state = requests.get(req);
    if (state) {
      state.bodyComplete = true;
      phase(state, 'body_and_parse', state.bodyStarted!);
      if (state.bodyEndedAt !== undefined) phase(state, 'body_parse', state.bodyEndedAt);
      const body = req.body as { snapshot?: { campaign?: { analytics?: { pending?: unknown } } } } | null;
      const pending = body?.snapshot?.campaign?.analytics?.pending;
      metrics.backupPendingAnalytics(state.version, state.platform, Array.isArray(pending) ? pending.length : 0);
    }
    done();
  });
  app.addHook('onError', (req, _reply, _error, done) => {
    const state = requests.get(req);
    // Include rejected JSON without confusing a truncated body with slow parsing.
    // This interval includes final buffer assembly and parser/hook dispatch.
    if (state && !state.finished && state.bodyEndedAt !== undefined && state.stages.body_parse === undefined) {
      phase(state, 'body_parse', state.bodyEndedAt);
    }
    done();
  });
  app.addHook('onResponse', (req, reply, done) => {
    finish(req, `${Math.floor(reply.statusCode / 100)}xx`);
    done();
  });
  app.addHook('onTimeout', (req, _reply, done) => { finish(req, 'timeout'); done(); });
  app.addHook('onRequestAbort', (req, done) => { finish(req, 'aborted'); done(); });
}

/** Separate checkout from the existing write; retain exactly one SQL statement. */
export async function backupWriteQuery<R extends QueryResultRow = QueryResultRow>(
  db: Pool, req: FastifyRequest, sql: string, values: unknown[],
) {
  const state = requests.get(req);
  if (!state) return db.query<R>(sql, values);
  const started = performance.now();
  const client = await databaseCall(db, 'save', 'pool', () => db.connect()).finally(() => phase(state, 'pool', started));
  const writing = performance.now();
  try { return await databaseCall(db, 'save', 'query', () => client.query<R>(sql, values),
    (client as typeof client & { processID?: number }).processID); }
  finally { client.release(); phase(state, 'write', writing); }
}
