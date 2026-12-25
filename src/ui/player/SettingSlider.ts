import { inlineX } from '../../localization/direction';
import { t, type Message } from '../../localization';
import { Graphics, type FederatedPointerEvent } from 'pixi.js';
import type { PlayerPanel } from './PlayerPanel';

/** Retain the handle while dragging. Keyboard activation advances one volume step or display stop. */
export function settingSlider(
  p: PlayerPanel,
  title: Message,
  x: number,
  y: number,
  w: number,
  initial: number,
  stops: number,
  change: (value: number) => void,
) {
  const g = p.face.addChild(new Graphics());
  let value = initial;
  const draw = (shown: number) => {
    // Figma Control/Slider: a translucent dark track with an orange (volume) or blue (display stop) fill and knob.
    const [fill, edge] = stops ? [0x52a1e5, 0x377cd7] : [0xfe790d, 0xd84100];
    g.clear()
      .roundRect(x, y - 4, w, 8, 4)
      .fill({ color: 0x0e0911, alpha: 0.24 });
    for (let i = 1; i < stops - 1; i++) g.rect(x + (i * w) / (stops - 1), y - 4, 1, 8).fill({ color: 0x0e0911, alpha: 0.3 });
    if (shown > 0) {
      const fillWidth = Math.max(8, w * shown);
      g.roundRect(x + inlineX(w, 0, fillWidth), y - 4, fillWidth, 8, 4)
        .fill(fill)
        .stroke({ width: 1.5, color: edge });
    }
    const knob = x + inlineX(w, w * shown);
    if (stops)
      g.roundRect(knob - 5, y - 10, 10, 20, 4)
        .fill(fill)
        .stroke({ width: 1.5, color: edge });
    else
      g.circle(knob, y, 9)
        .fill(fill)
        .stroke({ width: 1.5, color: edge });
  };
  const slide = p.motion('slider-' + title, initial, draw, stops ? 145 : 75);
  const apply = (fraction: number) => {
    const clamped = Math.max(0, Math.min(1, fraction));
    const next = stops ? Math.round(clamped * (stops - 1)) / (stops - 1) : Math.round(clamped * 100) / 100;
    if (value === next) return;
    value = next;
    slide(value);
    change(value);
  };
  let pointer: number | undefined,
    pointerTap = false;
  const node = p.dialog.input.set(
    'slider-' + title,
    { x: x - 8, y: y - 19, width: w + 16, height: 39 },
    {
      label: t(title),
      activate: () => {
        if (pointerTap) {
          pointerTap = false;
          return;
        }
        apply(value >= 1 ? 0 : value + 1 / (stops ? stops - 1 : 10));
      },
    },
  );
  const move = (e: FederatedPointerEvent) => {
    if (e.pointerId === pointer) apply(inlineX(w, e.getLocalPosition(p.face).x - x) / w);
  };
  let detach = () => {};
  const end = (e: FederatedPointerEvent) => {
    if (e.pointerId === pointer) {
      detach();
      // Pixi dispatches activation during pointerup. A cancelled drag has no activation to consume.
      queueMicrotask(() => {
        pointerTap = false;
      });
    }
  };
  const down = (e: FederatedPointerEvent) => {
    if (e.button !== 0 || !e.isPrimary) return;
    detach();
    pointer = e.pointerId;
    pointerTap = true;
    const bus = e.manager.dispatch;
    bus.on('pointermove', move);
    bus.on('pointerup', end);
    bus.on('pointerupoutside', end);
    bus.on('pointercancel', end);
    detach = () => {
      bus.off('pointermove', move);
      bus.off('pointerup', end);
      bus.off('pointerupoutside', end);
      bus.off('pointercancel', end);
      pointer = undefined;
      detach = () => {};
    };
    move(e);
  };
  node.on('pointerdown', down);
  g.once('destroyed', () => {
    detach();
    node.off('pointerdown', down);
  });
}
