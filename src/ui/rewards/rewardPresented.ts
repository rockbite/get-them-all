import type { Container } from 'pixi.js';

/** Pooled effects can keep updating while their owning HUD is hidden. */
export function rewardPresented(node: Container | null): boolean {
  if (!node) return false;
  for (let current: Container | null = node; current; current = current.parent) {
    if (!current.visible || !current.renderable || current.alpha <= 0) return false;
  }
  return true;
}
