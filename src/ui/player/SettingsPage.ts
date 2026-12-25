import { emailSupport } from '../../platform/support/SupportService';
import { unreadBadge } from './unreadBadge';
import publisher from '../../../config/publisher.json';
import { inlineX } from '../../localization/direction';
import { availableLocales, currentLocale, t } from '../../localization';
import { refreshSoundVolume } from '../../audio/GameSound';
import { premiumStarterPack } from '../../game/boxes/StarterPack';
import { CLIENT_VERSION } from '../../shared/constants';
import { Container, Graphics } from 'pixi.js';
import type { DevicePreferences } from '../../accounts/DevicePreferences';
import type { HudPlatform } from '../HudPlatform';
import { ink, muted } from '../HudKit';
import type { PlayerPanel } from './PlayerPanel';
import { settingSlider } from './SettingSlider';
import { followUsButtons } from './FollowUs';

export type SettingsDestination = 'notifications' | 'language';
export interface GoldenDoorSetting {
  readonly owned: boolean;
  readonly shown: boolean;
  toggle(): boolean;
}
export function settingsPage(
  p: PlayerPanel,
  device: DevicePreferences,
  platform: HudPlatform | undefined,
  applyDisplay: () => void,
  goldenDoor: GoldenDoorSetting,
  open: (page: SettingsDestination) => void,
  toggleNotifications: () => void,
  restorePurchases: () => void,
  pending: boolean,
) {
  const split = goldenDoor.owned;
  const belowDoor = split ? 21 : 0;
  p.frame(340, (platform?.billing ? 706 : 662) + belowDoor, t('Settings'), 33);
  const center = 170,
    left = 20,
    half = 145,
    right = 175;
  const heading = (title: string, y: number) => p.text(title, center, y, 15, 285, true);
  const icon = (alias: string, x: number, y: number, size = 22) => p.kit.icon(p.face, alias, x, y, size);
  const toggle = (name: 'Vibration' | 'Notifications' | 'Show Golden Door', x: number, y: number, read: () => boolean, act: () => void) => {
    const face = p.face.addChild(new Container()),
      g = face.addChild(new Graphics());
    g.roundRect(x, y, 50, 23, 11.5).fill(0x94877a);
    const active = face.addChild(new Graphics().roundRect(x, y, 50, 23, 11.5).fill(0x287ac1));
    const yes = p.kit.label(face, t('ON'), x + inlineX(50, 16), y + 11.5, 9, 0xffffff, true, 0.5);
    const no = p.kit.label(face, t('OFF'), x + inlineX(50, 34), y + 11.5, 9, 0x302923, true, 0.5);
    const knob = face.addChild(new Graphics().circle(0, 0, 8).fill(0xfff5e9));
    const slide = p.motion('switch-' + name, read() ? 1 : 0, (fraction) => {
      knob.position.set(x + inlineX(50, 11.5 + 27 * fraction), y + 11.5);
      active.alpha = fraction;
      yes.alpha = Math.max(0, 2 * fraction - 1);
      no.alpha = Math.max(0, 1 - 2 * fraction);
    });
    p.control(
      name,
      t(name),
      x - 10,
      y - 8,
      70,
      39,
      () => {
        act();
        slide(read() ? 1 : 0);
      },
      face,
    );
  };
  heading(t('Sound & Music'), 64);
  p.well(left, 77, half, 47);
  p.well(right, 77, half, 47);
  icon('player-music', 45, 100);
  icon('player-sound', 200, 100);
  settingSlider(p, 'Music volume', 73, 100, 77, device.music, 0, (v) => {
    device.music = v;
    refreshSoundVolume();
  });
  settingSlider(p, 'Sound volume', 228, 100, 76, device.sound, 0, (v) => {
    device.sound = v;
    refreshSoundVolume();
  });
  const qualityName = () => t(({ Low: 'Low Quality', Medium: 'Medium Quality', High: 'High Quality' } as const)[device.quality]);
  const fpsName = () => t('{rate} FPS', { rate: device.frameRate });
  const qualityTitle = p.text(qualityName(), left + half / 2, 143, 14, 145, true);
  const fpsTitle = p.text(fpsName(), right + half / 2, 143, 14, 145, true);
  p.well(left, 152, half, 48);
  p.well(right, 152, half, 48);
  icon('player-quality', 45, 175);
  icon('player-fps', 200, 175);
  const qualities = ['Low', 'Medium', 'High'] as const;
  settingSlider(p, 'Graphics quality', 78, 175, 68, qualities.indexOf(device.quality) / 2, 3, (v) => {
    device.quality = qualities[Math.round(v * 2)];
    qualityTitle.text = qualityName();
    applyDisplay();
  });
  settingSlider(p, 'Frame rate', 233, 175, 65, device.frameRate === 30 ? 0 : 1, 2, (v) => {
    device.frameRate = v ? 60 : 30;
    fpsTitle.text = fpsName();
    applyDisplay();
  });
  p.text(t('Vibration'), split ? left + half / 2 : center, 214, 15, split ? half : 285, true);
  p.well(left, 223, split ? half : 300, 43);
  icon('player-vibration', split ? 64 : 136, 244);
  if (split) {
    p.text(t('Show Golden Door'), right + half / 2, 214, 15, half, true);
    p.well(right, 223, half, 43);
    p.kit.icon(p.face, 'premium-door', right + 40, 244, 31, 0xffffff);
    const bonus = t('All profits ×{multiplier} · Always active', { multiplier: premiumStarterPack.profitMultiplier });
    const status = p.text(bonus, center, 278, 13, 293, true);
    toggle('Show Golden Door', right + 65, 233, () => goldenDoor.shown, () => {
      status.text = goldenDoor.toggle() ? bonus : t('Could not save. Tap to retry.');
    });
  }
  toggle(
    'Vibration',
    split ? 89 : 173,
    233,
    () => device.vibration,
    () => {
      device.vibration = !device.vibration;
    },
  );
  p.line(272 + belowDoor, 20);
  heading(t('Notifications'), 292 + belowDoor);
  p.well(left, 300 + belowDoor, half, 44);
  icon('player-notifications', 61, 322 + belowDoor);
  toggle('Notifications', 99, 311 + belowDoor, () => !!platform?.notifications?.enabled, toggleNotifications);
  p.tile('notification-options', t('More Settings'), right + 2, 302 + belowDoor, half - 4, 36, () =>
    open('notifications'), { clay: 'peach' },
  );
  p.line(350 + belowDoor, 20);
  heading(t('Language'), 368 + belowDoor);
  p.well(left, 376 + belowDoor, 300, 45);
  const language = availableLocales.find(({ id }) => id === currentLocale())!;
  p.languageTile('language', language, 98, 385 + belowDoor, 144, 27, () => open('language'));
  p.line(428 + belowDoor, 20);
  if (platform?.billing) {
    p.line(503 + belowDoor, 20);
    p.tile('restore-purchases', t('Restore purchases'), left, 511 + belowDoor, 300, 32, restorePurchases, { disabled: pending });
  }
  // Keep the footer below these tiles free for the version label.
  const supportY = (platform?.billing ? 555 : 511) + belowDoor;
  const support = platform?.support;
  p.tile('support', t('Support'), left, supportY, 300, 34, () => {
    if (support) void support.show('faq');
    else emailSupport();
  }, { clay: 'peach' });
  if (support) unreadBadge(support.markers, 'support', p.face, inlineX(340, 304), supportY + 10);
  const legalY = supportY + 46;
  p.tile('privacy-policy', t('Privacy Policy'), left, legalY, half, 48, () =>
    window.open(publisher.privacyPolicyUrl, '_blank', 'noopener,noreferrer'),
  );
  p.tile('terms-of-service', t('Terms of Service'), right, legalY, half, 48, () =>
    window.open(publisher.termsOfServiceUrl, '_blank', 'noopener,noreferrer'),
  );
  heading(t('Follow us!'), 446 + belowDoor);
  const channels = followUsButtons();
  channels.forEach(({ platform, name, icon: alias, url }, i) => {
    const x = center + (i - (channels.length - 1) / 2) * 48;
    const face = p.face.addChild(new Container());
    face.addChild(new Graphics().circle(x, 477 + belowDoor, 17).fill(0xccb7a3).circle(x, 475 + belowDoor, 17).fill(0xfff3e3));
    p.kit.icon(face, alias, x, 475 + belowDoor, 18, ink);
    p.control(
      'social-' + platform,
      t('Follow us on {platform}', { platform: name }),
      x - 19,
      456 + belowDoor,
      38,
      39,
      () => window.open(url, '_blank', 'noopener,noreferrer'),
      face,
    );
  });
  const version = t('Version {version}', { version: CLIENT_VERSION });
  p.text(version, center, p.height - 22, 12, 300, false, muted);
  if (!platform?.showAdsDebugger) return;
  // This closure belongs to this Settings page; rebuilding/reopening starts a fresh sequence.
  let taps = 0, lastTapAt = 0;
  const versionTarget = p.dialog.input.set('settings-version',
    { x: left, y: p.height - 38, width: 300, height: 32 }, {
      label: version,
      activate: () => {
        const now = performance.now();
        // Every tap must follow the previous one quickly, including the tenth.
        if (now - lastTapAt > 500) taps = 0;
        lastTapAt = now;
        if (++taps < 10) return;
        taps = 0;
        platform?.showAdsDebugger?.();
      },
    });
  // Hidden tap target: no focus stop, click sound, cursor hint or press animation.
  versionTarget.tabIndex = -1;
  versionTarget.cursor = 'default';
}
