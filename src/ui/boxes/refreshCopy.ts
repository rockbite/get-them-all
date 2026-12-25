import type { GameLabel } from '../GameLabel';
import type { Container } from 'pixi.js';
import { onLocaleChange } from '../../localization';

/** Keep a retained label and its fit current for the lifetime of its Pixi object. */
export function refreshLabel(label: GameLabel, read: () => string, width: number) {
  const draw = () => {
    label.text = read();
    label.scale.set(Math.min(1, width / Math.max(1, label.getLocalBounds().width)));
  };
  refreshCopy(label, draw);
}

export function refreshCopy(owner: Container, draw: () => void) {
  draw();
  owner.once('destroyed', onLocaleChange(draw));
}
