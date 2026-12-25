import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import test from 'node:test';
import { issueConfig, supportArticle, SupportService, type SupportPlugin } from '../../src/platform/support/SupportService';

test('standalone native config ignores ambient source-product support credentials', () => {
  function read(domain: string, android: string, ios: string) {
    const output = execFileSync(process.execPath, ['-p', 'JSON.stringify(require("./capacitor.config.js").plugins.RockbiteHelpshift)'], {
      encoding: 'utf8', env: { ...process.env, HELPSHIFT_DOMAIN: domain, HELPSHIFT_ANDROID_PLATFORM_ID: android, HELPSHIFT_IOS_PLATFORM_ID: ios },
    });
    return JSON.parse(output);
  }
  assert.deepEqual(read('', 'YOUR_PLATFORM_ID', 'placeholder'), {});
  assert.deepEqual(read(' qa.example ', ' android-test ', 'ios-test'), {},
    'Dedicated external services must be explicitly activated before accepting ambient SDK settings.');
});

const context = { platform: 'ios', level: 12, city: 2, payer: true } as const;
test('support fields use the current player, platform and optional attribution, without invented spending or account IDs', () => {
  assert.deepEqual(issueConfig('p1', context, false), {
    cifs: {
      application: { type: 'dropdown', value: 'Get Them Out' },
      support_id: { type: 'singleline', value: 'p1' },
      platforms: { type: 'dropdown', value: 'iOS' },
    },
    customMetadata: { level: '12', location: '2', is_payer: 'true' },
  });
  const chat = issueConfig('p2', { ...context, platform: 'android', appsFlyerId: 'af' }, true);
  assert.equal(chat.cifs.platforms.value, 'Android');
  assert.deepEqual(chat.cifs.appsflyer_id, { type: 'singleline', value: 'af' });
  assert.deepEqual(chat.tags, ['rate_us']);
});

test('support links accept only one published FAQ number on our support route', () => {
  assert.equal(supportArticle('getthemout://support/123?source=mail'), '123');
  for (const url of ['getthemout://support/0', 'getthemout://support/1/2', 'getthemout://other/123',
    'https://support/123', 'getthemout://support/', 'getthemout://support/../123'])
    assert.equal(supportArticle(url), undefined);
});

function setup(configured: boolean) {
  const actions: string[] = [];
  let player: string | undefined;
  let unread!: (data: { count: number }) => void;
  const plugin: SupportPlugin = {
    async login({ userId, appVersion }) {
      if (!configured) throw Error('Unavailable');
      actions.push('login ' + userId + ' ' + appVersion);
    },
    async logout() { actions.push('logout'); },
    async setLanguage({ language }) { actions.push(language); },
    async requestUnreadCount() { actions.push('count'); },
    async open({ destination, faqId }) { actions.push(faqId ?? destination); },
    async addListener(event: string, callback: (data: { count: number }) => void) {
      if (event === 'unread') unread = callback;
      return { async remove() {} };
    },
  };
  const service = new SupportService(plugin, '1.2', () => player, () => context, () => 'es', () => actions.push('email'));
  return { service, actions, setPlayer(id: string) { player = id; service.syncPlayer(); }, reply() { unread({ count: 3 }); } };
}

test('email covers both entry points with an unavailable SDK or missing player', async () => {
  const f = setup(false);
  await f.service.show('faq');
  f.setPlayer('p1');
  await f.service.show('faq');
  await f.service.show('chat');
  assert.deepEqual(f.actions, ['email', 'email', 'email']);
  f.service.dispose();
});

test('login precedes an article, unread events reach both badges and account changes clear the old session', async () => {
  const f = setup(true);
  f.setPlayer('p1');
  await f.service.show('article', '123');
  assert.deepEqual(f.actions, ['login p1 1.2', 'es', 'count', '123']);
  f.reply();
  await Promise.resolve();
  for (const id of ['support', 'settings']) assert.equal(f.service.markers.state(id).count, 3);
  await f.service.show('chat');
  assert.equal(f.service.markers.state('settings').count, 0);
  f.reply();
  f.setPlayer('p2');
  await f.service.show('faq');
  assert.deepEqual(f.actions.slice(-5), ['logout', 'login p2 1.2', 'es', 'count', 'faq']);
  assert.equal(f.service.markers.state('support').count, 0);
  f.service.dispose();
});
