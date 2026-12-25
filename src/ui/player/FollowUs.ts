import channels from '../../../config/follow-us.json';

/**
 * Settings → Follow us. `config/follow-us.json` lists the game's channels in display order; this
 * module pairs each with its platform's name, HUD mark and the host its link must point to.
 * A config mistake throws when Settings opens, so a missing or wrong link never ships as a dead button.
 */
const platforms = {
  youtube: { name: 'YouTube', icon: 'social-youtube', host: 'www.youtube.com' },
  tiktok: { name: 'TikTok', icon: 'social-tiktok', host: 'www.tiktok.com' },
  discord: { name: 'Discord', icon: 'social-discord', host: 'discord.gg' },
} as const;

export type FollowUsPlatform = keyof typeof platforms;
export interface FollowUsButton {
  readonly platform: FollowUsPlatform;
  /** The platform's brand name, used unchanged in every language. */
  readonly name: string;
  readonly icon: string;
  readonly url: string;
}
export interface FollowUsChannel {
  readonly platform: string;
  readonly url?: string;
}

export function followUsButtons(config: readonly FollowUsChannel[] = channels): FollowUsButton[] {
  // An empty catalog intentionally hides social destinations in the standalone prototype.
  if (!config.length) return [];
  const seen = new Set<string>();
  return config.map(({ platform, url }) => {
    if (!Object.hasOwn(platforms, platform)) throw Error('Follow us: unknown platform "' + platform + '"');
    if (seen.has(platform)) throw Error('Follow us: "' + platform + '" is listed twice');
    seen.add(platform);
    const { name, icon, host } = platforms[platform as FollowUsPlatform];
    if (!url) throw Error('Follow us: ' + name + ' has no URL');
    let link: URL | undefined;
    try {
      link = new URL(url);
    } catch {
      // Reported as an invalid URL just below.
    }
    if (link?.protocol !== 'https:' || link.host !== host)
      throw Error('Follow us: ' + name + ' URL must be https://' + host + '/…, got "' + url + '"');
    return { platform: platform as FollowUsPlatform, name, icon, url };
  });
}
