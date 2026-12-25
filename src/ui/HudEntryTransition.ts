import { Container } from 'pixi.js';
import type { GameSession } from '#rules/GameSession';

/** Fades venue entries as the level ends. Popup input is handled separately. */
export class HudEntryTransition extends Container {
  private readonly reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  private progress?: number;

  updateForLevel(game: Pick<GameSession, 'drainingLevel'>, dt: number) {
    const shown = !game.drainingLevel;
    const target = shown ? 1 : 0;
    this.interactiveChildren = shown;
    if (this.progress === target) return;
    if (this.progress === undefined || this.reducedMotion.matches) this.progress = target;
    else if (target === 1) this.progress = Math.min(1, this.progress + dt / 0.18);
    else this.progress = Math.max(0, this.progress - dt / 0.14);

    const p = this.progress;
    const eased = p * p * (3 - 2 * p);
    this.visible = p > 0;
    this.alpha = eased;
    this.pivot.y = (1 - eased) * 5;
  }
}
