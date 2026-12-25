import type { Container } from 'pixi.js';
import type { HudKit } from '../ui/HudKit';
import type { GameMarkerManager } from './GameMarkerManager';

/** Binds a retained, input-transparent atlas badge to a provider for the lifetime of its target. */
export function registerMarker(markers: GameMarkerManager, id: string, kit: HudKit, target: Container,
  x: number, y: number, size = 17, changed?: () => void) {
  const badge = kit.icon(target, 'upgrade-marker', x, y, size, 0xffffff);
  badge.eventMode = 'none';
  const unbind = markers.subscribe(id, count => { badge.visible = count > 0; changed?.(); });
  target.once('destroyed', unbind);
  badge.once('destroyed', () => {
    target.off('destroyed', unbind);
    unbind();
  });
  return badge;
}
