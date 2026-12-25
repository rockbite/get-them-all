import assert from 'node:assert/strict';
import test from 'node:test';
import { createHarness } from './harness';
import { dashboardQa } from './dashboardQa';
import { signInWithGoogle, testClientId } from './googleOperator';

test('local QA exercises real permissions, sample reports, failed invitations and restricted retries', async t => {
  const admin = 'tester@rockbitegames.com', guest = 'qa-guest@gmail.com', other = 'qa-other@gmail.com';
  const { app, ctx, clock, close } = await createHarness(undefined, {
    googleClientId: testClientId, resendApiKey: 'fake', emailFrom: 'Get Them Out <getthemout@mail.rockbitegames.com>',
  }, undefined, dashboardQa(admin));
  t.after(close);
  const realFetch = globalThis.fetch;
  const sent: string[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string, init?: RequestInit) => {
    if (url === 'https://www.googleapis.com/oauth2/v3/certs') return realFetch(url, init);
    assert.equal(url, 'https://api.resend.com/emails');
    sent.push(...JSON.parse(String(init?.body)).to);
    return Response.json({ id: 'sample-message' });
  });

  const page = (cookies: Record<string, string>, url = '/admin/qa') => app.inject({ url, cookies });
  const post = (cookies: Record<string, string>, url: string, payload: Record<string, string>) =>
    app.inject({ method: 'POST', url, cookies, payload });
  const field = (body: string, name: string) => body.match(new RegExp('name="' + name + '" value="([^"]+)"'))![1];
  const login = async (email: string) => {
    const cookies = {};
    const res = await signInWithGoogle(app, cookies, clock.now(), { email, hd: email.endsWith('@gmail.com') ? undefined : ctx.config.googleDomain });
    assert.equal(res.statusCode, 303, res.body);
    return cookies;
  };
  assert.equal((await page({})).statusCode, 303);
  const editor = await login('teammate@rockbitegames.com');
  const owner = await login(admin), csrf = field((await page(owner)).body, 'csrf');
  const setMode = (mode: string) => post(owner, '/admin/qa/mail', { csrf, first: guest, mode });
  assert.equal((await setMode('fail')).statusCode, 303);
  assert.equal((await post(owner, '/admin/users', { csrf, action: 'invite', username: guest })).statusCode, 303);
  const failed = (await page(owner, '/admin/users')).body;
  assert.match(failed, /Send failed/);
  assert.deepEqual(sent, []);
  assert.equal((await setMode('live')).statusCode, 303);
  assert.equal((await post(owner, '/admin/users', { csrf, action: 'invite', username: other })).statusCode, 403);
  const attempt = field(failed, 'attempt');
  assert.equal((await post(owner, '/admin/users', { csrf, action: 'resend', username: guest, attempt })).statusCode, 303);
  assert.deepEqual(sent, [guest]);

  const viewer = await login(guest);
  const qa = (await page(viewer)).body;
  assert.match(qa, /Signed in as viewer/);
  assert.doesNotMatch(qa, /Enable test delivery|qa-guest@gmail.com|qa\/mail/);
  const token = field(qa, 'csrf');
  assert.equal((await post(viewer, '/admin/qa/mail', { csrf: token, mode: 'live', first: other })).statusCode, 403);
  const urls = [...qa.matchAll(/href="(\/admin\/[^"]+)"/g)].map(m => m[1]);
  const reports = urls.filter(u => u.endsWith('/results'));
  assert.equal(reports.length, 2);
  for (const url of reports) assert.match((await page(viewer, url)).body, /IAP payer conversion/);
  assert.match((await page(viewer, '/admin/statistics')).body, /statistics-plot/);
  const denied = urls.filter(u => /players|users|\/edit$/.test(u));
  assert.equal(denied.length, 5);
  for (const url of denied) assert.equal((await page(viewer, url)).statusCode, 403, url);
  assert.equal((await page(editor, denied.find(u => u.endsWith('/edit'))!)).statusCode, 200);
  const save = async (cookies: Record<string, string>, value: string) => {
    const form = (await page(cookies)).body;
    const data = Object.fromEntries(['key', 'revision', 'kind', 'csrf'].map(k => [k, field(form, k)]));
    return post(cookies, '/admin/remote-config/save', { ...data, value });
  };
  assert.equal((await save(viewer, '20')).statusCode, 403);
  assert.equal(field((await page(viewer)).body, 'revision'), field(qa, 'revision'));
  for (const value of ['20', '10']) {
    assert.equal((await save(editor, value)).statusCode, 303);
    assert.ok((await page(viewer)).body.includes('<b>' + value + '</b>'));
  }
});
