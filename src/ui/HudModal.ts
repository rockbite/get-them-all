import { playSound } from '../audio/GameSound';
import { Container, type EventBoundary, type FederatedPointerEvent } from 'pixi.js';
import { onInputInterrupted } from '#rules/GameActivity';

export interface HudTarget {
  node: Container;
  readonly keepPressedOnDrag: boolean;
  disabled(): boolean;
  press(): void;
  release(accepted: boolean): void;
}

function within(node: Container, root: Container) {
  for (let p: Container | null = node; p; p = p.parent) if (p === root) return true;
  return false;
}

/** One focus and press owner for the HUD, including temporarily stacked dialogs. */
class HudNavigation {
  private readonly targets = new Set<HudTarget>();
  private events?: AbortController;
  focus?: HudTarget;
  private pressed?: HudTarget;
  private pointerId?: number;
  private pointerSurface?: Container;
  private boundary?: EventBoundary;
  private key?: string;
  private x = 0;
  private y = 0;

  listen() {
    if (this.events) return;
    this.events = new AbortController();
    const { signal } = this.events;
    window.addEventListener('keydown', this.keyDown, { signal });
    window.addEventListener('keyup', this.keyUp, { signal });
    // Pixi does not dispatch the native pointercancel in all event backends.
    const cancelPointer = (event: PointerEvent) => this.pointerCancel(event.pointerId);
    window.addEventListener('pointercancel', cancelPointer, { signal, capture: true });
    window.addEventListener('lostpointercapture', cancelPointer, { signal, capture: true });
    window.addEventListener('touchcancel', () => this.cancel(), { signal, capture: true });
    onInputInterrupted(() => this.cancel(), signal);
  }

  stopIfEmpty() {
    if (this.targets.size || HudModal.active) return;
    this.events?.abort();
    this.events = undefined;
    this.focus = undefined;
  }

  add(target: HudTarget) {
    this.listen();
    this.targets.add(target);
    this.setScope(target);
  }

  remove(target: HudTarget) {
    this.cancel(target);
    if (this.focus === target) this.focus = undefined;
    this.targets.delete(target);
    this.stopIfEmpty();
  }

  setScope(target: HudTarget) {
    const top = HudModal.top;
    target.node.eventMode = !top || within(target.node, top.root) ? 'static' : 'none';
  }

  changeScope() {
    this.cancel();
    for (const target of this.targets) this.setScope(target);
  }

  available(target: HudTarget) {
    if (target.disabled() || !target.node.parent) return false;
    for (let p: Container | null = target.node; p; p = p.parent) {
      if (!p.visible || !p.renderable || p.eventMode === 'none' || (p !== target.node && !p.interactiveChildren)) return false;
    }
    return !HudModal.top || within(target.node, HudModal.top.root);
  }

  focusOn(target: HudTarget) {
    if (!this.available(target)) return;
    if (this.focus !== target) this.cancel();
    this.focus = target;
    target.node.emit('hudfocus');
  }

  cancel(target?: HudTarget) {
    if (target && target !== this.pressed) return;
    this.finish(false);
  }

  private finish(accept: boolean) {
    const current = this.pressed;
    this.pressed = undefined;
    this.boundary?.dispatch.off('pointermove', this.trackMove);
    this.boundary = undefined;
    this.pointerSurface = undefined;
    this.pointerId = this.key = undefined;
    current?.release(accept && this.available(current));
  }

  pointerDown(target: HudTarget, event: FederatedPointerEvent) {
    if (this.pressed || !this.available(target)) return;
    this.focus = target;
    this.pressed = target;
    this.pointerId = event.pointerId;
    this.pointerSurface = event.target;
    this.x = event.global.x;
    this.y = event.global.y;
    // A first touch move may land on the world before Pixi records a hover path.
    // The boundary sees that move even when the stage is passive and globalMove is off.
    if (!target.keepPressedOnDrag) {
      this.boundary = event.manager;
      this.boundary.dispatch.on('pointermove', this.trackMove);
    }
    if (event.target === target.node) target.press();
  }

  private readonly trackMove = (event: FederatedPointerEvent) => {
    if (event.pointerId !== this.pointerId) return;
    if (event.target !== this.pointerSurface) this.cancel();
    else this.pointerMove(event.pointerId, event.global.x, event.global.y);
  };

  private pointerMove(id: number, x: number, y: number) {
    if (id === this.pointerId && Math.hypot(x - this.x, y - this.y) > 8) this.cancel();
  }

  pointerUp(target: HudTarget, event: FederatedPointerEvent) {
    if (target !== this.pressed || event.pointerId !== this.pointerId) return;
    this.pointerMove(event.pointerId, event.global.x, event.global.y);
    this.finish(event.target === this.pointerSurface);
  }

  pointerCancel(id: number, target?: HudTarget) {
    if (id === this.pointerId) this.cancel(target);
  }

  tab(reverse: boolean) {
    const targets = Array.from(this.targets).filter(t => t.node.tabIndex !== -1 && this.available(t));
    if (!targets.length && !HudModal.active) return false;
    this.cancel();
    if (!targets.length) return true;
    const index = this.focus ? targets.indexOf(this.focus) : -1;
    const next = reverse ? (index <= 0 ? targets.length - 1 : index - 1) : (index + 1) % targets.length;
    this.focusOn(targets[next]);
    return true;
  }

  private readonly keyDown = (event: KeyboardEvent) => {
    if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || event.isComposing) return;
    if (event.target instanceof Element && event.target.closest('input,textarea,select,button,[contenteditable="true"],dialog[open]')) return;
    if (event.key === 'Escape' && HudModal.top) {
      event.preventDefault();
      this.cancel();
      if (!event.repeat) HudModal.top.dismiss();
      return;
    }
    if (event.key === 'Tab') {
      if (this.tab(event.shiftKey)) event.preventDefault();
      return;
    }
    if ((event.key !== ' ' && event.key !== 'Enter') || !this.focus || !this.available(this.focus)) return;
    event.preventDefault();
    if (this.pressed || event.repeat) return;
    this.key = event.key;
    this.pressed = this.focus;
    this.pressed.press();
  };

  private readonly keyUp = (event: KeyboardEvent) => {
    if (event.key !== this.key) return;
    event.preventDefault();
    this.finish(true);
  };
}

export const hudNavigation = new HudNavigation();

/** The shield receives even a tap outside the painted panel, at every viewport size. */
export class HudModal {
  private static readonly stack: HudModal[] = [];
  static get top() { return this.stack.at(-1); }
  static get active() { return this.stack.length > 0; }
  static get fullscreenActive() { return this.stack.some(modal => modal.presentation === 'fullscreen'); }
  private previousFocus?: HudTarget;
  readonly shield = new Container({ label: 'modal-shield', eventMode: 'static', hitArea: { contains: () => true } });

  constructor(readonly root: Container, private readonly cancel: () => void, private readonly presentation: 'panel' | 'fullscreen' = 'panel') {
    root.eventMode = 'none';
    root.addChildAt(this.shield, 0);
  }

  get open() { return HudModal.stack.includes(this); }

  showModal(audible = true) {
    if (this.open) return;
    hudNavigation.listen();
    this.previousFocus = hudNavigation.focus;
    hudNavigation.focus = undefined;
    HudModal.stack.push(this);
    if (audible) playSound('open');
    this.sync();
  }

  dismiss() { if (this === HudModal.top) this.cancel(); }

  close(audible = true) {
    const index = HudModal.stack.indexOf(this);
    if (index < 0) return;
    const next = HudModal.stack[index + 1];
    if (!next && audible) playSound('close');
    // A page can finish while another dialog is still open over it.
    if (next && next.previousFocus && within(next.previousFocus.node, this.root)) next.previousFocus = this.previousFocus;
    HudModal.stack.splice(index, 1);
    this.root.eventMode = 'none';
    this.sync();
    if (!next) hudNavigation.focus = this.previousFocus;
    this.previousFocus = undefined;
    hudNavigation.stopIfEmpty();
  }

  private sync() {
    const top = HudModal.top;
    for (const modal of HudModal.stack) {
      // A modal nested inside another still needs its ancestors for hit testing.
      modal.root.eventMode = top && within(top.root, modal.root) ? 'passive' : 'none';
    }
    hudNavigation.changeScope();
  }

  destroy() {
    this.close(false);
    this.shield.destroy();
  }
}
