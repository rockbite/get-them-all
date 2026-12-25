import { type Container, Graphics } from 'pixi.js';
import type { GameMarkerManager } from '../../game-markers/GameMarkerManager';

export function unreadBadge(markers: GameMarkerManager, id: 'settings' | 'support', parent: Container, x: number, y: number) {
  const dot = parent.addChild(new Graphics().circle(0, 0, 6).fill(0xfff5e9).circle(0, 0, 4.5).fill(0xe83f35));
  dot.position.set(x, y);
  dot.eventMode = 'none';
  dot.once('destroyed', markers.subscribe(id, count => { dot.visible = count > 0; }));
  return dot;
}
