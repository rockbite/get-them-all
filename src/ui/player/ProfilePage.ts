import { countryFlag } from './countryFlag';
import { currentLocale, t } from '../../localization';
import { Graphics } from 'pixi.js';
import type { PlayerAccount } from '../../accounts/PlayerAccount';
import { portrait } from '../managers/ManagerArt';
import { ink, muted } from '../HudKit';
import type { PlayerPanel } from './PlayerPanel';
import { dataDeletionUrl } from '../../../config/publisher.json';

export type ProfileAction = 'country' | 'avatar' | 'name' | 'copy' | 'link' | 'save' | 'stats' | 'backup' | 'promo';
const providerNames = new Map([
  ['google', 'Google'],
  ['apple', 'Apple'],
  ['facebook', 'Facebook'],
]);

export function providerName(id: string) {
  return providerNames.get(id) ?? id;
}
export function linkedLabel(account: PlayerAccount) {
  if (!account.linkedMethods.length) return;
  const providers = new Intl.ListFormat(currentLocale(), { style: 'short', type: 'conjunction' })
    .format(account.linkedMethods.map(providerName));
  return t('Linked with {provider}', { provider: providers });
}

export function profilePage(
  p: PlayerPanel,
  a: PlayerAccount,
  busy: boolean,
  act: (id: ProfileAction) => void,
  country: string | undefined,
  viewStandings?: () => void,
) {
  p.frame(368, viewStandings ? 219 : 459, viewStandings ? t('Your leaderboard profile') : t('Player Profile'), 37);
  const { kit, face } = p,
    profile = a.profile;
  p.well(18, 62, 88, 90);
  portrait(face, profile.avatar, 61, 102, 77);
  p.tile('avatar-edit', t('Choose avatar'), 76, 122, 27, 26, () => act('avatar'), {
    icon: 'player-edit',
    caption: '',
    glyphSize: 15,
    disabled: busy,
  });
  p.control('avatar', t('Choose avatar'), 18, 62, 87, 88, () => act('avatar'), undefined, busy);
  p.kit.panel(face, 'panel', 15, 119, 37, 31);
  countryFlag(p.kit, face, country, 33, 133, 23);
  p.control('country', t('Choose flag'), 13, 112, 43, 43, () => act('country'), undefined, busy);
  p.well(114, 63, 237, 43);
  if (!viewStandings) p.well(114, 112, 237, 43);
  p.text(profile.name, 127, 84, 17, 168, true, ink, 0);
  p.tile('name', t('Edit username'), 311, 69, 32, 31, () => act('name'), {
    icon: 'player-edit',
    caption: '',
    glyphSize: 16,
    disabled: busy,
  });
  if (viewStandings) {
    p.control('edit-profile-name', t('Edit username'), 114, 63, 186, 43, () => act('name'), undefined, busy);
    p.button('view-standings', t('View leaderboard'), 18, 162, 332, 44, viewStandings, busy, true);
    return;
  }
  p.text(t('ID: {id}', { id: a.playerId ?? t('On this device') }), 127, 133, 13, 173, true, ink, 0);
  p.tile('copy-id', t('Copy player ID'), 311, 118, 32, 31, () => act('copy'), {
    icon: 'player-copy',
    caption: '',
    glyphSize: 20,
    disabled: busy,
  });
  p.line(164);
  p.well(17, 174, 334, 64);
  p.tile('link-icon', t('Link account'), 29, 184, 45, 44, () => act('link'), {
    icon: 'player-link',
    caption: '',
    glyphSize: 24,
    disabled: busy,
  });
  p.text(linkedLabel(a) ?? t('Link account'), 90, 206, 17, 244, true, ink, 0);
  p.control('link', t('Link account'), 82, 178, 264, 54, () => act('link'), undefined, busy);
  p.well(17, 247, 334, 64);
  p.tile('cloud', t('Save now'), 29, 256, 45, 44, () => act('save'), {
    icon: 'player-cloud',
    caption: '',
    glyphSize: 24,
    disabled: busy,
  });
  p.text(a.pendingProfile ? t('Saved on device') : t('Last synced'), 89, 267, 15, 162, true, ink, 0);
  const time = a.head?.savedAt;
  const formatted = time
    ? new Date(time).toLocaleString(currentLocale(), {
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      })
    : t('No cloud save yet');
  p.text(a.pendingProfile ? t('Waiting for cloud sync') : formatted, 89, 288, 13, 193, false, muted, 0);
  const save = kit.finishButton(face, '', 291, 255, 50, 46, 14);
  kit.icon(save.face, 'player-cloud', 316, 277, 26, 0xffffff);
  kit.icon(save.face, 'arrow-up', 316, 278, 12, 0x3388cf);
  p.dialog.input.set(
    'save',
    { x: 288, y: 249, width: 57, height: 58 },
    { label: t('Save now'), disabled: busy, press: save.press, activate: () => act('save') },
  );
  p.tile('stats', t('Statistics'), 20, 326, 160, 41, () => act('stats'), { icon: 'player-stats', clay: 'peach' });
  p.tile('account-settings', t('Account settings'), 188, 326, 160, 41, () => act('backup'), { icon: 'gear', clay: 'peach' });
  p.line(388);
  p.tile('promo', t('Tap to enter promo'), 20, 403, 328, 40, () => act('promo'), {
    icon: 'player-promo-ticket',
    clay: 'peach',
    glyphSize: 30,
  });
}

export function backupPage(
  p: PlayerPanel,
  busy: boolean,
  action: (name: 'generate' | 'how' | 'restore' | 'start-over' | 'delete') => void,
) {
  p.frame(362, 597, t('Account settings'), 43);
  p.alignment = 0.6;
  p.paragraph(t('Use this key to transfer your progress to another device.'), 181, 94, 15, 319, true);
  p.well(16, 124, 330, 47);
  const mask = p.face.addChild(new Graphics());
  for (let i = 0; i < 16; i++) mask.circle(181 + (i - 7.5) * 7, 147.5, 2.2).fill(ink);
  p.text(t('Keep your key private.'), 181, 190, 14, 317, true, muted);
  p.button('generate', t('Generate transfer key'), 17, 207, 328, 49, () => action('generate'), busy, true);
  p.line(273);
  p.tile('restore', t('Restore a backup'), 18, 286, 326, 45, () => action('restore'), {
    icon: 'player-cloud',
    clay: 'peach',
    disabled: busy,
  });
  p.tile('how', t('How to change account'), 18, 342, 326, 45, () => action('how'), {
    icon: 'player-instructions',
    clay: 'peach',
    disabled: busy,
  });
  p.tile('start-over', t('Start over'), 18, 398, 326, 45, () => action('start-over'), {
    icon: 'player-restart',
    clay: 'peach',
    disabled: busy,
  });
  p.tile('delete-account', t('Delete account'), 18, 454, 326, 45, () => action('delete'), {
    icon: 'player-delete',
    clay: 'red',
    disabled: busy,
  });
  p.tile('data-deletion-request', t('Data deletion request'), 18, 510, 326, 45,
    () => window.open(dataDeletionUrl, '_blank', 'noopener,noreferrer'), {
      icon: 'player-link',
      clay: 'peach',
      disabled: busy,
    });
}
