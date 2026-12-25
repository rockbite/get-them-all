import { currentLocale, t } from '../../localization';
import { portrait } from '../managers/ManagerArt';
import { ink, muted } from '../HudKit';
import type { BackupChoice, PlayerAccount } from '../../accounts/PlayerAccount';
import type { PlayerPanel } from './PlayerPanel';

export function keyConfirmation(
  p: PlayerPanel,
  replacing: boolean,
  checked: boolean,
  busy: boolean,
  toggle: () => void,
  generate: () => void,
) {
  p.frame(360, 336, replacing ? t('Replace transfer key?') : t('Create transfer key'), 43);
  p.text(t('Anyone with this key can access your progress.'), 180, 86, 15, 322, true);
  p.text(replacing ? t('The previous key will stop working.') : t('Keep it private.'), 180, 107, 15, 315, true);
  p.checkbox('check-key', t('Only I can see this key'), 20, 179, checked, busy, toggle);
  p.text(t('Only I can see this key'), 67, 196, 15, 257, true, ink, 0);
  p.control('acknowledge-key', t('Only I can see this key'), 59, 173, 275, 46, toggle, undefined, busy);
  p.button('create', t('Save & generate key'), 18, 233, 324, 53, generate, busy || !checked, true);
}

export type DeviceProgress = { location: number; levelIndex: number; savedAt: number };

export function compareBackups(
  p: PlayerPanel,
  a: PlayerAccount,
  device: DeviceProgress,
  choice: BackupChoice,
  busy: boolean,
  useDevice: () => void,
  useCloud: () => void,
  later: () => void,
) {
  const cloud = choice.head, alternative = choice.localAlternative,
    same = !!choice.useDevice;
  const deviceProgress = alternative ?? { ...device, profile: a.profile };
  p.frame(
    360,
    496,
    choice.restarted ? t('Campaign restarted') : same ? t('Choose progress') : t('Restore this player?'),
    45,
  );
  p.text(
    choice.restarted ? t('Another device restarted this campaign.') : t('Choose which progress to keep.'),
    180,
    86,
    16,
    318,
    true,
  );
  p.text(
    choice.retainsPlayer ? t('Your current player stays on this device.') :
      same ? t('The other save will be replaced.') : t('Restoring replaces progress on this device.'),
    180,
    111,
    14,
    316,
  );
  const cards = [
    {
      title: alternative ? t('Saved on device') : t('This device'),
      ...deviceProgress,
      label: choice.restarted ? t('Later') : same ? t('Use device') : t('Keep device'),
      select: useDevice,
    },
    {
      title: choice.fromDevice ? t('Saved on device') : t('Cloud backup'),
      profile: cloud.profile,
      savedAt: cloud.savedAt,
      location: cloud.location,
      levelIndex: cloud.levelIndex,
      label: choice.fromDevice ? t('Switch player') : t('Use cloud'),
      select: useCloud,
    },
  ];
  cards.forEach((card, i) => {
    const x = 17 + 166 * i,
      center = x + 80;
    p.well(x, 151, 160, 255);
    if (i && !choice.fromDevice) p.kit.icon(p.face, 'player-cloud', center, 182, 37);
    else portrait(p.face, card.profile.avatar, center, 182, 43);
    p.text(card.title, center, 218, 17, 145, true);
    p.text(card.profile.name, center, 250, 16, 142, true);
    const date = card.savedAt
      ? new Date(card.savedAt).toLocaleString(currentLocale(), {
          month: 'short',
          day: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
        })
      : t('On this device');
    p.text(date, center, 277, 12, 143, false, muted);
    p.text(t('City {city} · Venue {venue}', { city: card.location + 1, venue: card.levelIndex + 1 }), center, 313, 14, 144, true);
    p.button('choose-' + i, card.label, x + 7, 344, 146, 48, card.select, busy, true);
  });
  p.tile('close', same ? t('Later') : t('Cancel'), 20, 423, 320, 40, later, { disabled: busy, clay: 'peach' });
}
