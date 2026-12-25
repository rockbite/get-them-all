import type { StorePlatform } from '../platform/client-status/storeUpdate';
import type { StoreUpdateDialog } from './StoreUpdateDialog';
import { Application, BitmapFontManager, Container, Graphics, Rectangle, Sprite, Texture } from 'pixi.js';
import copyIconUrl from '../../assets/raw/hud/player-copy.png?inline';
import { currentLocale, onLocaleChange, t } from '../localization';
import { hudFontFamilies, loadHudFace } from '../localization/hudFonts';
import { SessionVault } from '../lte/net/SessionVault';
import { CLIENT_VERSION } from '../shared/constants';
import { GameLabel } from './GameLabel';
import { LoadingLogo } from './LoadingLogo';
import { prepareCanvasUi } from './prepareCanvasUi';

const barWidth = 156;
const font = 'Gate loading';

// Embed just the existing profile icon so startup need not wait for the HUD atlas.
async function loadingTexture(url: string) {
  const image = new Image();
  image.src = url;
  await image.decode();
  return Texture.from(image);
}

/** Renders independently of Three, the HUD atlas and downloadable fonts. It waits briefly for the packaged
 * Latin HUD face so its first glyphs match the game; after that it draws with the system fallback. */
export class LoadingSplash {
  private dialog?: StoreUpdateDialog;
  private readonly footer = new Container();
  private readonly fill = new Graphics().roundRect(0, 0, barWidth, 5, 2.5).fill(0xeb842d);
  private readonly percentage = new GameLabel({ style: { fontFamily: font, fontSize: 15, fill: 0x50443a } });
  private readonly version = new GameLabel({ style: { fontFamily: font, fontSize: 11, fill: 0x7d7062 } });
  private readonly identity = new Container({ eventMode: 'static', cursor: 'pointer' });
  private readonly identityLabel = new GameLabel({ style: { fontFamily: font, fontSize: 11, fill: 0x7d7062 } });
  private readonly copyStatus = new GameLabel({ style: { fontFamily: font, fontSize: 13, fill: 0x7d7062 } });
  private pressed = false;
  private readonly copyFace = new Container({ eventMode: 'none' });
  private readonly playerId = new SessionVault(localStorage).playerId;
  private feedback: 'Copied' | 'Try again.' | null = null;
  private feedbackTimer = 0;
  private copying = false;
  private finishRequested = false;
  private disposed = false;
  private readonly resizeObserver = new ResizeObserver(() => this.layout());
  private readonly stopLocale: () => void;
  private numberFormat!: Intl.NumberFormat;
  private frame = 0;
  // The game module has no streaming byte count. Ease through its estimated share of startup.
  private target = .18;
  private shown = 0;
  private displayed = -1;
  private previous = performance.now();

  static async open(host: HTMLElement) {
    const logo = new LoadingLogo();
    const [, hudFaceReady] = await Promise.all([prepareCanvasUi(), Promise.race([
      loadHudFace().then(() => true, () => false),
      new Promise<false>(resolve => setTimeout(() => resolve(false), 400)),
    ])]);
    const app = new Application();
    const canvas = document.createElement('canvas');
    canvas.className = 'game-canvas';
    canvas.dataset.layer = 'loading';
    canvas.setAttribute('role', 'progressbar');
    await app.init({
      canvas, preference: ['canvas'], autoStart: false, background: 0xf8eddf,
      resolution: Math.min(devicePixelRatio || 1, 2), eventFeatures: { globalMove: false },
    });
    // Bitmap glyphs are cached on first use. Keep one face for this splash
    // even when the HUD font finishes loading after the startup deadline.
    const fontFamily = hudFaceReady ? hudFontFamilies() : ['Arial', 'sans-serif'];
    BitmapFontManager.install({ name: font, style: { fontFamily, fontSize: 24, fill: 'white',
      fontWeight: '700' }, resolution: 2, chars: '', skipKerning: true });
    return new LoadingSplash(host, app, logo, await loadingTexture(copyIconUrl));
  }

  private constructor(private readonly host: HTMLElement, private readonly app: Application,
    readonly logo: LoadingLogo, private readonly copyTexture: Texture) {
    this.percentage.anchor.set(.5, 1);
    this.percentage.position.set(barWidth / 2, -7);
    this.version.anchor.set(.5, 0);
    this.version.position.set(barWidth / 2, 14);
    this.footer.addChild(new Graphics().roundRect(0, 0, barWidth, 5, 2.5).fill(0xdbccb8),
      this.fill, this.percentage, this.version);
    this.identityLabel.anchor.set(1, .5);
    this.identityLabel.position.set(-48, 22);
    const copyIcon = new Sprite({ texture: copyTexture, tint: 0x352f2a });
    copyIcon.anchor.set(.5);
    copyIcon.position.set(-22, 21);
    copyIcon.scale.set(16 / Math.max(copyIcon.texture.width, copyIcon.texture.height));
    copyIcon.scale.x *= -1;
    this.copyFace.addChild(copyIcon);
    this.copyStatus.anchor.set(1, 0);
    this.copyStatus.position.set(-14, 44);
    this.identity.addChild(this.identityLabel, this.copyFace, this.copyStatus);
    this.identity.on('pointerdown', () => { this.pressed = true; this.copyFace.y = 2; this.copyFace.tint = 0xe4e0dc; });
    const release = () => {
      this.pressed = false;
      this.copyFace.y = 0;
      this.copyFace.tint = 0xffffff;
      // Pixi dispatches pointertap after pointerup. Give the accepted tap a chance to start copying.
      queueMicrotask(() => { if (this.finishRequested && !this.disposed) this.finish(); });
    };
    this.identity.on('pointerup', release).on('pointerupoutside', release)
      .on('pointercancel', release).on('pointerout', release);
    this.identity.visible = !!this.playerId;
    // Startup intentionally stays silent: the game's audio bank is not loaded yet.
    this.identity.on('pointertap', this.copyId);
    this.app.stage.addChild(this.logo.root, this.footer, this.identity);
    this.host.append(this.app.canvas);
    this.refreshLabels();
    this.stopLocale = onLocaleChange(this.refreshLabels);
    this.layout();
    this.resizeObserver.observe(host);
    host.addEventListener('hud-insets', this.layout);
    this.draw(performance.now());
  }

  async requireUpdate(platform: StorePlatform) {
    const [{ StoreUpdateDialog }, { loadHudKit }] = await Promise.all([import('./StoreUpdateDialog'), import('./HudKit')]);
    const kit = await loadHudKit();
    cancelAnimationFrame(this.frame);
    this.footer.visible = this.logo.root.visible = this.identity.visible = false;
    this.identity.eventMode = 'none';
    this.app.renderer.background.color = 0x82776b;
    this.dialog = new StoreUpdateDialog(kit, platform, () => this.app.render());
    this.app.stage.addChild(this.dialog.root);
    this.app.canvas.setAttribute('role', 'alertdialog');
    this.app.canvas.removeAttribute('aria-valuenow');
    this.app.canvas.setAttribute('aria-label', this.dialog.title + '. ' + this.dialog.action);
    this.layout();
  }

  advance(fraction: number) {
    this.target = Math.max(this.target, Math.min(.99, fraction));
  }

  private readonly refreshLabels = () => {
    this.numberFormat = new Intl.NumberFormat(currentLocale(), { style: 'percent' });
    this.displayed = -1;
    this.version.text = t('Version {version}', { version: CLIENT_VERSION });
    this.app.canvas.setAttribute('aria-label', t('Loading…'));
    this.layout();
  };

  private readonly layout = () => {
    const width = Math.max(1, this.host.clientWidth);
    const height = Math.max(1, this.host.clientHeight);
    this.app.renderer.resize(width, height);
    if (this.dialog) {
      this.dialog.layout(width, height);
      this.app.render();
      return;
    }
    const style = getComputedStyle(this.host);
    const bottom = parseFloat(style.getPropertyValue('--hud-bottom')) || 0;
    const top = parseFloat(style.getPropertyValue('--hud-top')) || 0;
    const right = parseFloat(style.getPropertyValue('--hud-right')) || 0;
    const left = parseFloat(style.getPropertyValue('--hud-left')) || 0;
    this.identity.position.set(width - right - 12, top + 4);
    if (this.playerId) {
      const available = Math.max(0, width - left - right - 78);
      let id = this.playerId;
      while (id.length > 1 && this.identityLabel.measureWidth(t('ID: {id}', { id: id === this.playerId ? id : id + '…' })) > Math.min(180, available))
        id = id.slice(0, -1);
      this.identityLabel.text = t('ID: {id}', { id: id === this.playerId ? id : id + '…' });
      this.copyStatus.visible = this.feedback !== null;
      this.copyStatus.text = this.feedback ? t(this.feedback) : '';
      this.copyStatus.style.fill = this.feedback === 'Copied' ? 0x7d7062 : 0xa32c21;
      this.identity.hitArea = new Rectangle(-Math.max(44, this.identityLabel.width + 56), 0,
        Math.max(44, this.identityLabel.width + 56), 44);
    }
    this.footer.position.set(Math.round((width - barWidth) / 2), Math.round(height - bottom - 52));
    this.logo.root.scale.set(Math.max(1, Math.min(width, 390, height - 2 * (bottom + 88))));
    this.logo.root.position.set(width / 2, height / 2);
  };

  private readonly copyId = async () => {
    if (!this.playerId || this.copying || this.disposed) return;
    this.copying = true;
    let feedback: 'Copied' | 'Try again.' = 'Copied';
    try { await navigator.clipboard.writeText(this.playerId); }
    catch { feedback = 'Try again.'; }
    if (this.disposed) return;
    this.copying = false;
    this.feedback = feedback;
    this.layout();
    window.clearTimeout(this.feedbackTimer);
    this.feedbackTimer = window.setTimeout(() => {
      this.feedback = null;
      this.layout();
      if (this.finishRequested) this.finish();
    }, 1500);
  };

  private readonly draw = (now: number) => {
    const elapsed = Math.min(100, now - this.previous);
    this.previous = now;
    this.logo.update(elapsed);
    const smoothingMs = this.target === .18 ? 1800 : 250;
    this.shown += (this.target - this.shown) * (1 - Math.exp(-elapsed / smoothingMs));
    this.paint();
    this.frame = requestAnimationFrame(this.draw);
  };

  private paint() {
    this.fill.scale.x = this.shown;
    const value = Math.round(this.shown * 100);
    if (this.displayed !== value) {
      this.displayed = value;
      this.percentage.text = this.numberFormat.format(value / 100);
      // Pixi Canvas rebuilds bitmap glyphs when collecting render instructions.
      // A transform-only update otherwise leaves the first percentage on screen.
      if (this.app.stage.renderGroup) this.app.stage.renderGroup.structureDidChange = true;
      this.app.canvas.setAttribute('aria-valuenow', String(value));
    }
    this.app.render();
  }

  finish() {
    this.finishRequested = true;
    // Let an accepted copy finish and keep its confirmation readable before removing the splash.
    if (this.pressed || this.copying || this.feedback) return;
    this.identity.eventMode = 'none';
    cancelAnimationFrame(this.frame);
    this.shown = 1;
    this.paint();
    // Give the completed bar a paint with the first playable frame already underneath it.
    this.frame = requestAnimationFrame(() => { this.frame = requestAnimationFrame(() => this.destroy()); });
  }

  destroy() {
    if (this.disposed) return;
    this.disposed = true;
    window.clearTimeout(this.feedbackTimer);
    cancelAnimationFrame(this.frame);
    this.logo.destroy();
    this.stopLocale();
    this.resizeObserver.disconnect();
    this.host.removeEventListener('hud-insets', this.layout);
    this.app.destroy({ removeView: true }, { children: true });
    this.copyTexture.destroy(true);
    BitmapFontManager.uninstall(font);
  }
}
