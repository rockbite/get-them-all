import { timingSafeEqual } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { BackendMetrics } from './metrics';

/** Only registered templates become labels, never raw URLs, IDs or query strings. */
export function registerMetrics(app: FastifyInstance, metrics: BackendMetrics, token: string) {
  const credential = Buffer.from('Bearer ' + token);
  const completed = new WeakSet<object>();
  app.addHook('onRequest', (req, reply, done) => {
    if (req.routeOptions.url === '/metrics') return done();
    metrics.beginRequest();
    reply.raw.once('close', () => {
      if (!completed.has(req)) {
        completed.add(req);
        metrics.endRequest();
        if (!reply.raw.writableFinished) metrics.abortRequest();
      }
    });
    done();
  });
  app.addHook('onResponse', (req, reply, done) => {
    if (req.routeOptions.url !== '/metrics') {
      if (!completed.has(req)) {
        completed.add(req);
        metrics.endRequest();
      }
      const method = ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'HEAD', 'OPTIONS'].includes(req.method) ? req.method : 'OTHER';
      metrics.http(method, req.routeOptions.url ?? '__unmatched__', reply.statusCode, reply.elapsedTime / 1000);
    }
    done();
  });
  app.get('/metrics', { logLevel: 'silent' }, (req, reply) => {
    const provided = Buffer.from(req.headers.authorization ?? '');
    reply.header('cache-control', 'no-store');
    if (provided.length !== credential.length || !timingSafeEqual(provided, credential))
      return reply.code(401).send({ error: 'unauthorized' });
    const snapshot = metrics.read();
    if (!snapshot) return reply.code(503).send({ error: 'metrics_unavailable' });
    return reply.type(metrics.contentType).send(snapshot);
  });
}
