import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import test from 'node:test';
import { followUsButtons } from '../../src/ui/player/FollowUs';

test('Settings → Follow us shows exactly the configured channels, in order, with their marks and links', () => {
  assert.deepEqual(followUsButtons(), [], 'No source-product social channels are exposed.');
  const config = [
    { platform: 'youtube', url: 'https://www.youtube.com/channel/test-channel' },
    { platform: 'tiktok', url: 'https://www.tiktok.com/@test-channel' },
    { platform: 'discord', url: 'https://discord.gg/test-channel' },
  ];
  assert.deepEqual(followUsButtons(config), [
    { platform: 'youtube', name: 'YouTube', icon: 'social-youtube', url: 'https://www.youtube.com/channel/test-channel' },
    { platform: 'tiktok', name: 'TikTok', icon: 'social-tiktok', url: 'https://www.tiktok.com/@test-channel' },
    { platform: 'discord', name: 'Discord', icon: 'social-discord', url: 'https://discord.gg/test-channel' },
  ]);
  for (const { icon } of followUsButtons(config))
    assert.ok(existsSync(new URL('../../assets/raw/hud/' + icon + '.png', import.meta.url)), 'Missing HUD mark ' + icon);
});

test('a Follow us config mistake fails loudly instead of showing a dead or wrong button', () => {
  const youtube = { platform: 'youtube', url: 'https://www.youtube.com/channel/test-channel' };
  assert.deepEqual(followUsButtons([]), []);
  assert.throws(() => followUsButtons([{ platform: 'discord' }]), /Discord has no URL/);
  assert.throws(() => followUsButtons([{ platform: 'tiktok', url: '' }]), /TikTok has no URL/);
  assert.throws(() => followUsButtons([{ platform: 'reddit', url: 'https://www.reddit.com/r/x' }]), /unknown platform "reddit"/);
  assert.throws(() => followUsButtons([youtube, youtube]), /"youtube" is listed twice/);
  assert.throws(() => followUsButtons([{ platform: 'youtube', url: 'http://www.youtube.com/channel/x' }]), /must be https/);
  assert.throws(() => followUsButtons([{ platform: 'discord', url: 'https://www.tiktok.com/@test-channel' }]), /Discord URL/);
  assert.throws(() => followUsButtons([{ platform: 'tiktok', url: 'not a url' }]), /TikTok URL/);
});
