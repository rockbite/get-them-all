import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { ServiceContext } from '../module';
import { digest, matches } from './auth';
import { AdminError } from './occurrences';
import { can, type Role } from './permissions';
import { accessDeniedPage } from './views/accessDenied';

export const sessionKey = 'lte_admin';
// Browsers limit persistent cookies. Refresh the cookie while the dashboard is in use.
export const sessionCookieSeconds = 400 * 24 * 60 * 60;
// Throttle last-seen writes to one per operator every few minutes.
const seenEveryMs = 2 * 60_000;

interface Session {
  username: string;
  role: Role;
  csrf_token: string;
  email: string | null;
  display_name: string;
  picture_url: string;
  last_seen_at: Date | null;
  legacy: boolean;
}

declare module 'fastify' {
  interface FastifyRequest {
    adminSession?: Session | null;
  }
}

export const session = (req: FastifyRequest) => req.adminSession!;

export function registerAdminSessions(admin: FastifyInstance, ctx: ServiceContext) {
  admin.decorateRequest('adminSession', null);
  const options = {
    httpOnly: true,
    secure: ctx.config.env !== 'local',
    sameSite: 'strict' as const,
    path: '/admin',
  };
  admin.addHook('onRequest', async (req, reply) => {
    reply
      .header(
        'Content-Security-Policy',
        "default-src 'self'; img-src 'self' data: https://*.googleusercontent.com; frame-ancestors 'none'; form-action 'self'; base-uri 'none'"
      )
      .header('Cache-Control', 'no-store')
      .header('X-Content-Type-Options', 'nosniff');
    const { permission } = req.routeOptions.config;
    if (permission === 'public') return;
    const token = req.cookies[sessionKey];
    const row =
      token &&
      (
        await ctx.db.query<Session>(
          `SELECT s.username,s.csrf_token,s.expires_at < 'infinity' AS legacy,
                  u.role,u.email,u.display_name,u.picture_url,u.last_seen_at
           FROM admin_sessions s JOIN admin_users u USING(username)
           WHERE s.token_hash=$1 AND s.expires_at>$2 AND NOT u.disabled`,
          [digest(token), ctx.clock.now()]
        )
      ).rows[0];
    if (!row) {
      if (req.method !== 'GET' && req.method !== 'HEAD')
        return reply.code(403).type('text/plain').send('Access denied.');
      const next = req.method === 'GET' && req.routeOptions.url !== '/admin' ? '?next=' + encodeURIComponent(req.url) : '';
      return reply.code(303).redirect('/admin/login' + next);
    }
    if (!permission || !can(row.role, permission)) {
      if (req.routeOptions.url === '/admin' && can(row.role, 'statistics.read') && (req.method === 'GET' || req.method === 'HEAD'))
        return reply.code(303).redirect('/admin/statistics');
      const destination = req.headers['sec-fetch-dest'];
      const navigating = destination ? destination === 'document' : req.headers.accept?.includes('text/html');
      if (req.method !== 'HEAD' && navigating)
        return reply.code(403).type('text/html').send(accessDeniedPage(row.role, req.method === 'GET' ? 'page' : 'action'));
      return reply.code(403).type('text/plain').send('Access denied.');
    }
    req.adminSession = row;
  });

  // Check the parsed form before updating activity, extending sessions or running the handler.
  admin.addHook('preHandler', async (req, reply) => {
    const row = req.adminSession;
    if (!row) return; // Public routes only. The Google callback validates its own state.
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      const csrf = req.headers['x-csrf-token'] || (req.body as { csrf?: unknown } | undefined)?.csrf;
      if (typeof csrf !== 'string' || !matches(csrf, row.csrf_token))
        throw new AdminError('Invalid form token. Reload the page.', 403);
    }
    if (req.routeOptions.config.permission === 'session.logout') return;
    const now = ctx.clock.now();
    if (!row.last_seen_at || +now - +row.last_seen_at > seenEveryMs)
      await ctx.db.query('UPDATE admin_users SET last_seen_at=$2 WHERE username=$1', [row.username, now]);
    const token = req.cookies[sessionKey]!;
    if (row.legacy)
      await ctx.db.query("UPDATE admin_sessions SET expires_at='infinity' WHERE token_hash=$1", [digest(token)]);
    reply.setCookie(sessionKey, token, { ...options, maxAge: sessionCookieSeconds });
  });
  return options;
}
