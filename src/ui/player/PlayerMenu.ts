import { CountryPicker } from './CountryPicker';
import { availableLocales, currentLocale, onLocaleChange, setLocale, t, tContent } from '../../localization';
import { HudModal } from '../HudModal';
import { AccountActionPage } from './AccountActionPage';
import { compareBackups, keyConfirmation, type DeviceProgress } from './BackupPages';
import { Container } from 'pixi.js';
import { avatars } from '../../accounts/PlayerBackup';
import { PlayerAccount, type BackupChoice } from '../../accounts/PlayerAccount';
import type { DevicePreferences } from '../../accounts/DevicePreferences';
import { LteError } from '../../lte/net/LteHttp';
import type { HudPlatform } from '../HudPlatform';
import { HudKit, ink, muted } from '../HudKit';
import { PlayerPanel } from './PlayerPanel';
import { settingsPage, type GoldenDoorSetting, type SettingsDestination } from './SettingsPage';
import { profilePage, providerName, linkedLabel, backupPage, type ProfileAction } from './ProfilePage';
import { portrait } from '../managers/ManagerArt';
import { LocalPlayersPage } from './LocalPlayersPage';
import { PlayerDropdown } from './PlayerDropdown';
import { KeyboardViewport } from '../KeyboardViewport';
import { PlayerTextEntry } from './PlayerTextEntry';

type Page =
  | 'profile'
  | 'reminder-offer'
  | 'settings'
  | 'country'
  | 'avatars'
  | 'name'
  | 'backup'
  | 'generate'
  | 'key'
  | 'recover'
  | 'compare'
  | 'local-players'
  | 'signin'
  | 'how'
  | 'link'
  | 'stats'
  | 'promo'
  | 'start-over'
  | 'delete'
  | SettingsDestination;
const avatarNames = ['Conductor', 'Medic', 'Pilot', 'Captain', 'Astronaut', 'Builder'] as const;
export class PlayerMenu {
  readonly root = new Container();
  private readonly stopLocale: () => void;
  private readonly pages = new Map<PlayerPanel, Page>();
  private languageRequest = 0;
  private dropdown: PlayerDropdown;
  private readonly base: PlayerPanel;
  private readonly keyPanel: PlayerPanel;
  private keyAcknowledged = false;
  private readonly accountAction = new AccountActionPage();
  private readonly detail: PlayerPanel;
  private get panel() {
    if (['generate', 'key', 'start-over', 'delete'].includes(this.page)) return this.keyPanel;
    return this.page === 'settings' || this.page === 'profile' ? this.base : this.detail;
  }
  private readonly flags = new CountryPicker();
  private get country() { return this.account.profile.country ?? this.platform?.detectedCountry; }
  private entry: PlayerTextEntry;
  private readonly keyboard: KeyboardViewport;
  private keyboardBottom = 0;
  private page: Page = 'profile';
  private pending = false;
  private reminderOffer = false;
  private reminderStatus = '';
  private returnToStandings?: (confirmed: boolean) => void;
  private message = '';
  private key = '';
  private candidate?: BackupChoice;
  private readonly localPlayers = new LocalPlayersPage();
  private recoveryMethods: PlayerAccount['methods'] = [];
  private frame = { top: 0, bottom: 0, height: 844 };
  constructor(
    host: HTMLElement,
    kit: HudKit,
    private account: PlayerAccount,
    private device: DevicePreferences,
    private applyDisplay: () => void,
    private statistics: () => string[],
    private progress: () => DeviceProgress,
    private goldenDoor: GoldenDoorSetting,
    private platform?: HudPlatform,
  ) {
    this.base = new PlayerPanel(kit);
    this.detail = new PlayerPanel(kit);
    this.keyPanel = new PlayerPanel(kit);
    this.dropdown = new PlayerDropdown(kit, (page) => {
      this.show(page);
      this.panel.open();
      if (page === 'profile' && account.onlineCapable) {
        void account
          .refresh()
          .then(() => this.refreshProfile())
          .catch(() => this.refreshProfile('Offline · Saved on this device'));
      }
    }, platform?.support?.markers);
    this.root.addChild(this.dropdown.root, this.base.root, this.detail.root, this.keyPanel.root);
    this.base.cancel = this.keyPanel.cancel = this.detail.cancel = () => this.back();
    this.keyboard = new KeyboardViewport(host, () => { this.keyboardBottom = this.keyboard.bottom; });
    this.entry = new PlayerTextEntry(
      host,
      this.detail,
      () => this.draw(),
      (value) => {
        if (this.pending) return;
        if (this.page === 'name') {
          this.editProfile({ name: value });
        } else void this.run(async () => this.compare(await account.recover(value)));
      },
    );
    this.stopLocale = onLocaleChange(() => {
      for (const [panel, page] of this.pages) {
        if (panel.root.visible && !panel.dialog.closing) this.draw(page, panel);
      }
    });
  }
  private async chooseLanguage(id: (typeof availableLocales)[number]['id']) {
    const request = ++this.languageRequest;
    this.message = '';
    try {
      await setLocale(id);
      if (!this.root.destroyed && this.page === 'language' && request === this.languageRequest) {
        this.show('settings');
      }
    } catch {
      if (!this.root.destroyed && this.page === 'language' && request === this.languageRequest) {
        this.message = 'Could not load this language. Try again.';
        this.draw();
      }
    }
  }
  private editProfile(profile: Partial<Pick<PlayerAccount['profile'], 'name' | 'avatar' | 'country'>>) {
    this.account.edit(profile);
    this.show('profile');
    if (!this.account.onlineCapable) return;
    void this.run(() => this.account.syncPublicProfile());
  }
  private refreshProfile(status = '') {
    if (
      this.root.destroyed ||
      this.pending ||
      !this.panel.root.visible ||
      !['profile', 'link'].includes(this.page)
    )
      return;
    this.message = status;
    this.draw();
  }
  syncPublicProfile() { return this.account.syncPublicProfile(); }
  showBackupConflict(beforeShow: () => void) {
    const choice = this.account.conflictChoice();
    if (!choice) return false;
    beforeShow();
    this.compare(choice);
    return true;
  }
  showStandingsProfile(firstVisit: boolean, self: import('../../lte/contract/competition').StandingsResponse['self'] | undefined, done: (confirmed: boolean) => void) {
    if (this.open) return true;
    if (self?.avatar && typeof self.introduced === 'boolean')
      this.account.receiveProfile({ ...this.account.profile, name: self.displayName, avatar: self.avatar, introduced: self.introduced });
    if (firstVisit && this.account.profile.introduced) return false;
    this.returnToStandings = done;
    this.raise();
    this.show('profile');
    this.base.open();
    return true;
  }
  get open() {
    return this.dropdown.root.visible || this.panel.root.visible;
  }
  private raise() {
    const parent = this.root.parent;
    // Changing the index also schedules a z-order sort for the tap layer above the menu.
    if (parent) parent.setChildIndex(this.root, parent.children.length - 1);
  }
  toggle() {
    if (this.open) return;
    this.raise();
    this.dropdown.open(this.frame.top);
  }
  offerReminders() { this.reminderOffer = true; }
  update(dt: number, height: number, top: number, bottom: number) {
    this.frame = { height, top, bottom };
    if (this.reminderOffer && !HudModal.active && !this.open && !document.hidden) {
      this.reminderOffer = false;
      this.raise();
      this.show('reminder-offer');
    }
    if (this.panel.root.visible && (this.page === 'settings' || this.page === 'notifications')) {
      const state = String(this.platform?.notifications?.available) + '/' + this.platform?.notifications?.enabled + '/' + this.goldenDoor.owned;
      if (this.reminderStatus !== state) { this.reminderStatus = state; this.draw(); }
    }
    this.dropdown.update(dt, top);
    if (this.page === 'delete' && !this.pending)
      this.accountAction.update(() => this.submitAccountAction('delete'));
    if (this.keyPanel.root.visible) this.keyPanel.layout(dt, height, top, bottom);
    if (this.base.root.visible) this.base.layout(dt, height, top, bottom);
    if (this.detail.root.visible) this.detail.layout(dt, height, top,
      this.page === 'name' || this.page === 'recover' ? Math.max(bottom, this.keyboardBottom) : bottom);
  }
  private show(page: Page) {
    const previous = this.panel,
      changed = page !== this.page;
    if (changed) this.languageRequest++;
    this.entry.stop();
    if (page !== 'key') this.key = '';
    if (changed) this.accountAction.reset();
    this.page = page;
    if (page === 'generate') this.keyAcknowledged = false;
    if (this.panel !== this.keyPanel) this.keyPanel.close();
    if (this.panel === this.base) this.detail.close();
    this.message = '';
    if (page === 'name' || page === 'recover')
      this.entry.start(page === 'name' ? 'name' : 'key', page === 'name' ? this.account.profile.name : '');
    this.draw();
    this.keyboardBottom = this.keyboard.bottom;
    this.panel.layout(0, this.frame.height, this.frame.top,
      page === 'name' || page === 'recover' ? Math.max(this.frame.bottom, this.keyboardBottom) : this.frame.bottom);
    if (this.panel === previous && changed && this.panel.root.visible) this.panel.dialog.revealPage();
    else if (this.panel !== this.base) this.panel.open();
    if (page === 'name' || page === 'recover') this.entry.focus();
    if (page === 'language') this.panel.dialog.input.focus('language-' + currentLocale());
  }
  private closeStandingsProfile(confirmed: boolean) {
    if (confirmed && !this.account.profile.introduced) this.account.edit({});
    const done = this.returnToStandings;
    this.returnToStandings = undefined;
    this.base.close();
    done?.(confirmed);
  }
  private back() {
    if (this.pending) return;
    if (this.page === 'profile' && this.returnToStandings) return this.closeStandingsProfile(false);
    if (this.page === 'reminder-offer' || this.page === 'profile' || this.page === 'settings') this.panel.close();
    else if (['notifications', 'language'].includes(this.page)) this.show('settings');
    else if (
      ['key', 'generate', 'local-players', 'signin', 'recover', 'compare', 'how', 'start-over', 'delete'].includes(this.page)
    ) {
      this.candidate?.cancel?.();
      this.candidate = undefined;
      this.show('backup');
    } else this.show('profile');
  }
  private async run(work: () => Promise<void>) {
    if (this.pending) return;
    this.pending = true;
    this.message = '';
    this.draw();
    try {
      await work();
    } catch (err) {
      if (
        err instanceof LteError &&
        ['save_conflict', 'progress_reset', 'reward_conflict', 'claim_rejected'].includes(err.code) &&
        this.account.conflict
      )
        this.compare(this.account.conflictChoice()!);
      else if (err instanceof LteError && err.code === 'invalid_challenge')
        this.message = 'Sign in with your provider again.';
      else
        this.message =
          (err instanceof LteError && err.status >= 500) ||
          err instanceof TypeError ||
          err instanceof DOMException
            ? 'Could not connect. Try again.'
            : err instanceof Error
              ? err.message
              : 'Try again.';
    } finally {
      this.pending = false;
      if (!this.root.destroyed && this.panel.root.visible) this.draw();
    }
  }
  private openRecovery() {
    if (!this.account.hasProviderLogin && !this.account.localPlayers.length) { this.show('recover'); return; }
    this.recoveryMethods = [];
    this.show('signin');
    const request = this.languageRequest;
    this.message = 'Checking...';
    this.draw();
    // The transfer-key button remains available while provider discovery is in flight.
    const update = (methods: PlayerAccount['methods'], message: string) => {
      if (this.root.destroyed || !this.panel.root.visible || this.page !== 'signin' || request !== this.languageRequest) return;
      this.recoveryMethods = methods;
      this.message = message;
      this.draw();
    };
    void this.account.discoverRecoveryMethods().then(methods => update(methods, ''))
      .catch(() => update([], 'Could not connect. Try again.'));
  }
  private compare(backup: BackupChoice) {
    this.candidate = backup;
    this.show('compare');
  }
  private action = (id: ProfileAction) => {
    if (this.pending) return;
    if (id === 'country') {
      this.flags.firstPage();
      this.show('country');
    } else if (id === 'avatar') this.show('avatars');
    else if (id === 'copy')
      void this.run(async () => {
        if (!this.account.playerId) throw Error('Player ID is available after connecting.');
        await navigator.clipboard.writeText(this.account.playerId);
      });
    else if (id === 'save') void this.run(() => this.account.save());
    else this.show(id);
  };
  private submitAccountAction(kind: 'start-over' | 'delete') {
    void this.run(() => this.account.changeAccount(kind));
  }
  private draw(page = this.page, p = this.panel) {
    this.pages.set(p, page);
    const a = this.account;
    const button = (id: string, title: string, y: number, act: () => void, primary = false) =>
      p.button(id, title, 20, y, 300, 44, act, this.pending, primary);
    switch (page) {
      case 'profile':
        profilePage(p, a, this.pending, this.action, this.country, this.returnToStandings && (() => this.closeStandingsProfile(true)));
        break;
      case 'country':
        this.flags.draw(p, this.country, code => this.editProfile({ country: code }), () => this.draw());
        break;
      case 'avatars': {
        p.begin(324, t('Choose avatar'));
        avatars.forEach((id, i) => {
          const x = 18 + (i % 3) * 104,
            y = 79 + Math.floor(i / 3) * 114,
            chosen = a.profile.avatar === id;
          const card = p.face.addChild(new Container());
          const tile = p.kit.panel(card, 'quiet', x, y, 96, 106);
          if (chosen) tile.tint = 0xffcf94;
          portrait(card, id, x + 48, y + 42, 64);
          p.kit.label(card, t(avatarNames[i]), x + 48, y + 83, 14, ink, true, 0.5);
          if (chosen) p.kit.icon(card, 'check', x + 80, y + 17, 14);
          p.control(
            id,
            t(avatarNames[i]),
            x,
            y,
            96,
            106,
            () => this.editProfile({ avatar: id }),
            card,
          );
        });
        break;
      }
      case 'settings':
        settingsPage(
          p,
          this.device,
          this.platform,
          this.applyDisplay,
          this.goldenDoor,
          (page) => this.show(page),
          () => {
            if (!this.platform?.notifications?.available) {
              this.show('notifications');
              return;
            }
            void this.run(async () => {
              await this.platform?.notifications?.toggle();
            });
          },
          () => void this.run(async () => {
            const billing = this.platform?.billing;
            if (!billing) return;
            try {
              await billing.restore();
              this.message = 'Purchase check complete.';
            } catch {
              this.message = 'Store unavailable. Please try again later.';
            }
          }),
          this.pending,
        );
        break;
      case 'reminder-offer':
        p.begin(246, t('Game reminders'));
        p.text(t('Remind me when my offline earnings are ready?'), 170, 88, 16, 305);
        button('enable', t('Turn on reminders'), 112, () => void this.run(async () => {
          await this.platform?.notifications?.toggle();
          this.panel.close();
        }), true);
        button('later', t('Later'), 163, () => this.panel.close());
        break;
      case 'notifications':
        p.begin(this.platform?.privacyRequired ? 250 : 218, t('Notifications'));
        p.text(
          this.platform?.notifications?.available ? t('Game reminders') : t('Reminders are unavailable here.'),
          170,
          100,
          15,
          300,
        );
        if (this.platform?.notifications?.available)
          button(
            'reminders',
            this.platform.notifications.enabled ? t('Reminders on') : t('Reminders off'),
            120,
            () =>
              void this.run(async () => {
                await this.platform?.notifications?.toggle();
              }),
          );
        if (this.platform?.privacyRequired)
          button(
            'privacy',
            t('Ad privacy'),
            164,
            () =>
              void this.run(async () => {
                await this.platform?.openPrivacy?.();
              }),
          );
        break;
      case 'language':
        const columns = 2;
        p.begin(105 + Math.ceil(availableLocales.length / columns) * 45, t('Language'));
        availableLocales.forEach((language, index) => {
          const col = currentLocale() === 'ar' ? 1 - index % columns : index % columns;
          p.languageTile('language-' + language.id, language, 17 + col * 156,
            76 + Math.floor(index / columns) * 45, 149, 38,
            () => void this.chooseLanguage(language.id), language.id === currentLocale());
        });
        break;
      case 'start-over':
      case 'delete': {
        const kind = page;
        this.accountAction.draw(
          p,
          kind,
          this.pending,
          () => this.draw(),
          () => this.submitAccountAction(kind),
        );
        break;
      }
      case 'promo': {
        p.begin(200, t('Promo code'));
        p.text(t('This feature is not available yet.'), 170, 103, 15, 300);
        button('return', t('Back'), 132, () => this.back());
        break;
      }
      case 'stats':
        p.begin(283, t('Statistics'));
        this.statistics().forEach((line, i) => {
          p.well(19, 77 + i * 46, 302, 43);
          p.text(line, 170, 97 + i * 46, 15, 282, true);
        });
        break;
      case 'name':
      case 'recover':
        this.entry.draw(this.pending, tContent(this.message));
        break;
      case 'backup':
        backupPage(p, this.pending, page => page === 'restore' ? this.openRecovery() : this.show(page));
        break;
      case 'link': {
        const unlinked = a.methods.filter(method => !a.linkedMethods.includes(method));
        p.begin(255 + unlinked.length * 48, t('Link account'));
        p.text(
          linkedLabel(a) ?? t('Keep your player on another device.'),
          170,
          98,
          15,
          310,
          true,
        );
        unlinked.forEach((m, i) =>
          button(
            m,
            t('Link with {provider}', { provider: providerName(m) }),
            123 + i * 48,
            () =>
              void this.run(async () => {
                await a.link(m);
                this.show('profile');
              }),
          ),
        );
        button(
          'transfer',
          t('Use a transfer key'),
          131 + unlinked.length * 48,
          () => this.show('backup'),
          true,
        );
        button('restore', t('Restore a backup'), 183 + unlinked.length * 48, () =>
          this.openRecovery(),
        );
        break;
      }
      case 'how':
        p.begin(292, t('How to change account'));
        p.text(t('1. Generate a key on your original device.'), 170, 98, 15, 305, true);
        p.text(t('2. Open Account settings on the new device.'), 170, 134, 14, 307);
        p.text(t('3. Enter the key and choose your cloud save.'), 170, 165, 14, 307);
        button(
          'restore',
          t('Restore a backup'),
          208,
          () => this.openRecovery(),
          true,
        );
        break;
      case 'generate':
        keyConfirmation(
          p,
          !!a.head?.hasKey,
          this.keyAcknowledged,
          this.pending,
          () => {
            this.keyAcknowledged = !this.keyAcknowledged;
            this.draw();
          },
          () =>
            void this.run(async () => {
              this.key = await a.generate();
              this.show('key');
            }),
        );
        break;
      case 'key':
        p.begin(305, t('Your transfer key'));
        p.text(t('Keep this key to restore your progress.'), 170, 98, 15, 300, true);
        p.kit.panel(p.face, 'quiet', 16, 117, 308, 56);
        p.text(this.key, 170, 143, 19, 286, true);
        button(
          'copy',
          t('Copy key'),
          182,
          () =>
            void this.run(async () => {
              await navigator.clipboard.writeText(this.key);
              this.message = 'Key copied.';
            }),
        );
        button('done', t('Done'), 232, () => this.show('backup'), true);
        break;
      case 'local-players':
        this.localPlayers.draw(p, a.localPlayers, this.pending,
          player => void this.run(async () => this.compare(await a.chooseLocalPlayer(player))), () => this.draw());
        break;
      case 'signin': {
        const local = a.localPlayers.length > 0;
        p.begin(195 + (this.recoveryMethods.length + Number(local)) * 48, t('Restore a backup'));
        button('enter-key', t('Enter transfer key'), 87, () => this.show('recover'), true);
        this.recoveryMethods.forEach((m, i) =>
          button(
            m,
            t('Sign in with {provider}', { provider: providerName(m) }),
            138 + i * 48,
            () => void this.run(async () => {
              const choice = await a.recoverWith(m);
              if (choice) this.compare(choice);
            }),
          ),
        );
        if (local) button('local-players', t('Players on this device'), 138 + this.recoveryMethods.length * 48,
          () => { this.localPlayers.firstPage(); this.show('local-players'); });
        break;
      }
      case 'compare': {
        const choice = this.candidate!;
        compareBackups(
          p,
          a,
          this.progress(),
          choice,
          this.pending,
          () => {
            if (!choice.useDevice) {
              this.back();
              return;
            }
            void this.run(async () => {
              await choice.useDevice!();
              this.candidate = undefined;
              this.show('profile');
            });
          },
          () => void this.run(() => choice.restore()),
          () => this.back(),
        );
        break;
      }
    }
    let footer = this.pending ? t('Please wait...') : tContent(this.message);
    if (page === 'backup' && !footer)
      footer = a.playerId ? t('ID: {id}', { id: a.playerId }) : t('On this device');
    if (p === this.panel && footer && page !== 'profile' && page !== 'recover' && page !== 'name')
      p.text(footer, p.width / 2, p.height - 19, 12, 303, false, this.message ? ink : muted);
    p.finish(page !== 'compare');
  }
  destroy() {
    this.candidate?.cancel?.();
    this.stopLocale();
    this.keyboard.destroy();
    this.entry.stop();
    this.dropdown.destroy();
    this.keyPanel.destroy();
    this.detail.destroy();
    this.base.destroy();
    this.root.destroy();
  }
}
