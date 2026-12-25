import { GameLabel } from './GameLabel';
import { ensureHudFonts, hudFontFamilies } from '../localization/hudFonts';
import { onLocaleChange, t, type Message } from '../localization';
import { prepareCanvasUi } from './prepareCanvasUi';
import { Application, BitmapFontManager, Container, Graphics } from 'pixi.js';

const font = 'Get Them Out startup';

/** Available before the game renderer or HUD assets have loaded, including after GPU startup failures. */
export class StartupScreen {
  private readonly message: GameLabel;
  private readonly button: Container;
  private readonly retryLabel: GameLabel;
  private readonly stopLocale: () => void;
  private readonly resizeObserver = new ResizeObserver(() => this.draw());
  private retry?: () => void;

  static async open(host: HTMLElement, message: Message) {
    // Startup errors must stay readable even when a packaged font fails to load.
    await Promise.all([prepareCanvasUi(), ensureHudFonts().catch(error => {
      console.warn('Using system fonts for the startup screen', error);
    })]);
    const app = new Application();
    const canvas = document.createElement('canvas');
    canvas.className = 'game-canvas';
    canvas.dataset.layer = 'startup';
    await app.init({
      canvas, preference: ['canvas'], autoStart: false, background: 0x808080,
      resolution: Math.min(window.devicePixelRatio || 1, 2),
    });
    return new StartupScreen(host, canvas, app, message);
  }

  private constructor(private readonly host: HTMLElement, readonly canvas: HTMLCanvasElement,
    private readonly app: Application, private source: Message) {
    BitmapFontManager.install({
      name: font, style: { fontFamily: hudFontFamilies(), fontSize: 20, fontWeight: '700', fill: 0xffffff },
      chars: '', resolution: 2,
    });
    this.message = app.stage.addChild(new GameLabel({
      style: { fontFamily: font, fontSize: 18, fill: 0xffffff, align: 'center', wordWrap: true },
    }));
    this.message.anchor.set(.5);
    this.button = app.stage.addChild(new Container());
    this.button.addChild(new Graphics().roundRect(-52, -22, 104, 44, 10).fill(0xf4f4f4));
    this.retryLabel = this.button.addChild(new GameLabel({
      style: { fontFamily: font, fontSize: 17, fill: 0xffffff },
    }));
    this.retryLabel.tint = 0x272727;
    this.retryLabel.anchor.set(.5);
    this.button.eventMode = 'static';
    this.button.cursor = 'pointer';
    this.button.on('pointertap', () => this.retry?.());
    host.append(canvas);
    this.show(source);
    this.stopLocale = onLocaleChange(() => this.show(this.source, this.retry));
    this.resizeObserver.observe(host);
  }

  show(source: Message, retry?: () => void) {
    this.source = source;
    this.retry = retry;
    const message = t(source);
    this.message.text = message;
    this.retryLabel.text = t('Retry');
    this.retryLabel.scale.set(1);
    if (this.retryLabel.width > 92) this.retryLabel.scale.set(92 / this.retryLabel.width);
    this.button.visible = !!retry;
    this.canvas.setAttribute('role', retry ? 'button' : 'status');
    this.canvas.setAttribute('aria-label', retry ? message + ' ' + this.retryLabel.text : message);
    this.draw();
  }

  handleKeydown(event: KeyboardEvent) {
    if (!event.repeat && (event.key === 'Enter' || event.key === ' ')) this.retry?.();
  }

  private draw() {
    const width = Math.max(1, this.host.clientWidth);
    const height = Math.max(1, this.host.clientHeight);
    this.app.renderer.resize(width, height);
    this.message.style.wordWrapWidth = Math.max(1, width - 32);
    this.message.position.set(width / 2, height / 2 - (this.retry ? 28 : 0));
    this.button.position.set(width / 2, this.message.y + this.message.height / 2 + 38);
    this.app.render();
  }

  destroy() {
    this.stopLocale();
    this.resizeObserver.disconnect();
    this.app.destroy({ removeView: true }, { children: true });
    BitmapFontManager.uninstall(font);
  }
}
