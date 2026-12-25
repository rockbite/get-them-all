import type { DevicePreferences } from '../../accounts/DevicePreferences';
import { refreshSoundVolume } from '../../audio/GameSound';
import { availableLocales, currentLocale, localeRevision, setLocale, t } from '../../localization';
import { inlineX, rightToLeft } from '../../localization/direction';
import { HudKit, muted } from '../HudKit';
import { PlayerPanel } from '../player/PlayerPanel';
import { settingSlider } from '../player/SettingSlider';
import type { HomeFrame } from './HomeLayout';

/** Existing player-panel controls, with only this product's configured capabilities exposed. */
export class HomeSettings {
  private readonly panel: PlayerPanel;
  private page: 'settings' | 'language' = 'settings';
  private language = -1;
  private request = 0;
  private pending = false;
  private message = '';
  get root() { return this.panel.root; }

  constructor(kit: HudKit, private readonly device: DevicePreferences, private readonly applyDisplay: () => void) {
    this.panel = new PlayerPanel(kit);
    this.panel.cancel = () => {
      // A font/catalog load may finish after leaving this page or opening a new visit.
      ++this.request;
      this.pending = false;
      if (this.page === 'language') { this.page = 'settings'; this.draw(); this.panel.dialog.revealPage(); }
      else this.panel.close();
    };
  }

  open() {
    ++this.request;
    this.pending = false;
    this.page = 'settings';
    this.message = '';
    this.draw();
    this.panel.open();
  }

  private async chooseLanguage(id: string) {
    if (this.pending) return;
    const request = ++this.request;
    this.pending = true;
    this.message = '';
    try {
      await setLocale(id);
      if (this.root.destroyed || request !== this.request) return;
      this.page = 'settings';
    } catch {
      if (this.root.destroyed || request !== this.request) return;
      this.message = t('Could not load this language. Try again.');
    } finally {
      if (!this.root.destroyed && request === this.request) {
        this.pending = false;
        this.draw();
      }
    }
  }

  private draw() {
    this.language = localeRevision();
    const p = this.panel, { device } = this;
    if (this.page === 'language') {
      p.begin(105 + Math.ceil(availableLocales.length / 2) * 45, t('Language'));
      availableLocales.forEach((language, index) => {
        const column = rightToLeft() ? 1 - index % 2 : index % 2;
        p.languageTile('language-' + language.id, language, 17 + column * 156,
          76 + Math.floor(index / 2) * 45, 149, 38, () => void this.chooseLanguage(language.id), language.id === currentLocale());
      });
      if (this.message) p.text(this.message, 170, p.height - 15, 12, 306, false, muted);
      p.finish();
      return;
    }
    p.frame(340, 435, t('Settings'), 33);
    p.text(t('Sound & Music'), 170, 69, 15, 285, true);
    p.well(20, 83, 145, 48);
    p.well(175, 83, 145, 48);
    p.kit.icon(p.face, 'player-music', 45, 107, 22);
    p.kit.icon(p.face, 'player-sound', 200, 107, 22);
    settingSlider(p, 'Music volume', 73, 107, 77, device.music, 0, value => {
      device.music = value; refreshSoundVolume();
    });
    settingSlider(p, 'Sound volume', 228, 107, 76, device.sound, 0, value => {
      device.sound = value; refreshSoundVolume();
    });
    const qualities = ['Low', 'Medium', 'High'] as const;
    const qualityName = () => t(({ Low: 'Low Quality', Medium: 'Medium Quality', High: 'High Quality' } as const)[device.quality]);
    const quality = p.text(qualityName(), 92.5, 156, 14, 145, true);
    const fps = p.text(t('{rate} FPS', { rate: device.frameRate }), 247.5, 156, 14, 145, true);
    p.well(20, 169, 145, 48);
    p.well(175, 169, 145, 48);
    p.kit.icon(p.face, 'player-quality', 45, 193, 22);
    p.kit.icon(p.face, 'player-fps', 200, 193, 22);
    settingSlider(p, 'Graphics quality', 78, 193, 68, qualities.indexOf(device.quality) / 2, 3, value => {
      device.quality = qualities[Math.round(value * 2)];
      quality.text = qualityName(); this.applyDisplay();
    });
    settingSlider(p, 'Frame rate', 233, 193, 65, device.frameRate === 30 ? 0 : 1, 2, value => {
      device.frameRate = value ? 60 : 30;
      fps.text = t('{rate} FPS', { rate: device.frameRate }); this.applyDisplay();
    });
    p.line(236, 20);
    p.text(t('Vibration'), 170, 259, 15, 285, true);
    p.well(20, 273, 300, 46);
    p.kit.icon(p.face, 'player-vibration', inlineX(340, 127), 296, 23);
    p.tile('vibration', t('Vibration'), inlineX(340, 163, 68), 281, 68, 28, () => {
      device.vibration = !device.vibration;
      this.draw();
    }, { caption: t(device.vibration ? 'ON' : 'OFF'), clay: device.vibration ? 'blue' : 'gray' });
    p.line(332, 20);
    p.text(t('Language'), 170, 356, 15, 285, true);
    const language = availableLocales.find(value => value.id === currentLocale())!;
    p.languageTile('language', language, 95, 377, 150, 32, () => {
      this.page = 'language'; this.draw(); this.panel.dialog.revealPage();
    });
    p.finish();
  }

  update(dt: number, frame: HomeFrame) {
    if (!this.root.visible) return;
    if (this.language !== localeRevision()) this.draw();
    this.panel.layout(dt, frame.height, frame.top, frame.bottom);
  }

  destroy() { ++this.request; this.panel.destroy(); }
}
