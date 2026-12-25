import type { onRouteHookHandler } from 'fastify';

const viewer = ['statistics.read', 'experiments.results.read', 'config.read', 'session.logout'] as const;
const editor = [
  ...viewer, 'statistics.preferences', 'config.write', 'experiments.manage',
  'events.manage', 'players.manage', 'players.export',
] as const;
const admin = [...editor, 'users.manage'] as const;
const grants = { viewer, editor, admin };

export type Role = keyof typeof grants;
export const roleLabel: Record<Role, string> = { viewer: 'Viewer', editor: 'Editor', admin: 'Admin' };
export type Permission = typeof admin[number];
type Policy = Permission | 'public';

declare module 'fastify' {
  interface FastifyContextConfig {
    permission?: Policy;
  }
}

export function can(role: Role, permission: Permission) {
  const permissions: readonly Permission[] = grants[role];
  return permissions.includes(permission);
}

export const dashboardHome = (role: Role) => can(role, 'events.manage') ? '/admin' : '/admin/statistics';

export const access = (permission: Policy) => ({ config: { permission } });

// Install at the application root so a new /admin route cannot bypass the
// dashboard hooks by registering in a sibling plugin.
export const checkAdminRoute: onRouteHookHandler = function ({ url, method, config }) {
  if (url !== '/admin' && !url.startsWith('/admin/')) return;
  const permission = config?.permission;
  if (!this.hasRequestDecorator('adminSession') || !permission)
    throw Error(`Missing dashboard authorization for ${method} ${url}`);

  const read = method === 'GET' || method === 'HEAD';
  if (permission === 'public') {
    if (read && (url.startsWith('/admin/assets/') || url === '/admin/login' || url === '/admin/auth/google')) return;
    if ((read || method === 'POST') && url === '/admin/auth/google/callback') return;
  } else if (permission === 'session.logout') {
    if (method === 'POST' && url === '/admin/logout') return;
  } else if (can('admin', permission) && (read || !can('viewer', permission))) return;
  throw Error(`Invalid dashboard permission ${permission} for ${method} ${url}`);
};
