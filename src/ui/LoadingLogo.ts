import { Container, Sprite, Texture, TextureSource } from 'pixi.js';
import introUrl from '../../assets/runtime/splash/intro.mp4';
import stillUrl from '../../assets/runtime/splash/logo.webp';

/** The detached decoder supplies pixels directly to the splash's Pixi Canvas renderer. */
export class LoadingLogo {
  readonly root = new Container();
  private readonly sprite = this.root.addChild(new Sprite());
  private readonly video = document.createElement('video');
  private readonly events = new AbortController();
  private resolve!: () => void;
  readonly finished = new Promise<void>(resolve => { this.resolve = resolve; });
  private started = false;
  private complete = false;
  private lastTime = 0;
  private stalledMs = 0;

  constructor() {
    this.sprite.anchor.set(.5);
    const video = this.video;
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
      this.useStill();
      return;
    }
    video.muted = true;
    video.playsInline = true;
    video.preload = 'auto';
    const { signal } = this.events;
    video.addEventListener('error', this.useStill, { signal });
    video.addEventListener('playing', () => {
      if (!this.complete) this.show(video);
    }, { signal, once: true });
    video.addEventListener('ended', () => {
      if (this.complete) return;
      this.complete = true;
      this.resolve();
    }, { signal });
    video.src = introUrl;
  }

  private show(resource: HTMLVideoElement | HTMLImageElement) {
    this.sprite.texture = new Texture({ source: new TextureSource({ resource }) });
    this.sprite.setSize(1, 1);
  }

  private readonly useStill = () => {
    if (this.complete || this.events.signal.aborted) return;
    this.complete = true;
    this.video.pause();
    const image = new Image();
    image.addEventListener('load', () => {
      if (this.sprite.texture !== Texture.EMPTY) this.sprite.texture.destroy(true);
      this.show(image);
    }, { signal: this.events.signal, once: true });
    image.src = stillUrl;
    // A missing fallback must never lock the player out of the game.
    this.resolve();
  };

  /** Start only once the native launch image is out of the way. */
  play() {
    if (this.complete) return;
    this.started = true;
    document.addEventListener('visibilitychange', this.syncVisibility, { signal: this.events.signal });
    this.syncVisibility();
  }

  private readonly syncVisibility = () => {
    if (this.complete) return;
    if (document.hidden) this.video.pause();
    else void this.video.play().catch(error => {
      if (error.name !== 'AbortError') this.useStill();
    });
  };

  update(elapsedMs: number) {
    if (!this.started || this.complete || document.hidden) return;
    // Count only visible time with no decoding progress. Slow boot itself has no deadline.
    if (this.video.currentTime !== this.lastTime) {
      this.lastTime = this.video.currentTime;
      this.stalledMs = 0;
    } else if ((this.stalledMs += elapsedMs) >= 2000) this.useStill();
  }

  destroy() {
    this.events.abort();
    this.video.pause();
    this.video.removeAttribute('src');
    this.video.load();
    if (this.sprite.texture !== Texture.EMPTY) this.sprite.texture.destroy(true);
    this.resolve();
  }
}
