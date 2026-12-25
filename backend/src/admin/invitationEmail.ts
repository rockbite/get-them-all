import type { Config } from '../config';
import { roleLabel, type Role } from './permissions';
import { html } from './views/html';

const sender = 'Get Them Out <getthemout@mail.rockbitegames.com>';
const production = 'https://get-them-out-api-production.up.railway.app/admin';

// Never derive an invitation link from request headers.
function dashboardUrl(config: Config) {
  if (config.env === 'production') return production;
  const url = config.adminDashboardUrl?.replace(/\/$/, '') ||
    (config.env === 'local' ? 'http://127.0.0.1:' + config.port + '/admin' : '');
  if (!URL.canParse(url)) return;
  const parsed = new URL(url);
  if (url !== parsed.origin + '/admin' || parsed.hostname === new URL(production).hostname) return;
  if (parsed.protocol === 'https:' || (config.env === 'local' && parsed.protocol === 'http:' &&
      ['localhost', '127.0.0.1'].includes(parsed.hostname))) return url;
}

export interface InvitationSend {
  email: string;
  role: Role;
  attempt: string;
  proof: string;
}

export async function sendInvitation(config: Config, send: InvitationSend) {
  const dashboard = dashboardUrl(config);
  if (!dashboard || !config.resendApiKey || config.emailFrom !== sender || !config.googleClientId)
    return { error: 'configuration' };
  const url = dashboard + '/login#invite=' + send.proof;
  const title = 'You’re invited to the Get Them Out dashboard as ' + roleLabel[send.role] + '.';
  const instructions = 'Open the dashboard and choose Continue with Google. Sign in with ' + send.email + '.';
  try {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(8000),
      headers: {
        Authorization: 'Bearer ' + config.resendApiKey,
        'Content-Type': 'application/json',
        'Idempotency-Key': 'dashboard-invite/' + send.attempt,
      },
      body: JSON.stringify({
        from: sender, to: [send.email], subject: 'Get Them Out dashboard invitation',
        text: [title, instructions, url].join('\n\n'),
        html: html`<p>${title}</p><p>${instructions}</p><p><a href="${url}">Open dashboard</a></p>`.value,
      }),
    });
    if (!response.ok) {
      await response.body?.cancel();
      return { error: 'http_' + response.status };
    }
    const { id } = await response.json() as { id?: string };
    return typeof id === 'string' && id.trim() ? { id } : { error: 'unknown' };
  } catch {
    // Never persist raw provider bodies, request headers or network exceptions.
    return { error: 'unknown' };
  }
}
