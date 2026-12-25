import { activateWithSound } from '../audio/GameSound';
import { Container, Rectangle, type FederatedPointerEvent } from 'pixi.js';
import { hudNavigation, type HudTarget } from './HudModal';
import type { UpgradeHold } from './UpgradeHold';

type Region = { x: number; y: number; width: number; height: number };
type Control = {
  label: string;
  keepPressedOnDrag?: boolean;
  sound?: 'button' | 'tab';
  disabled?: boolean;
  press?: (down: boolean) => void;
  focus?: () => void;
} & ({ activate: (source: Container) => void; hold?: never } | { activate: () => boolean; hold: UpgradeHold });

function bindPointer(node: Container, target: () => HudTarget | undefined) {
  node.on('pointerdown', (e: FederatedPointerEvent) => {
    const button = target();
    if (button && e.button === 0 && e.isPrimary) hudNavigation.pointerDown(button, e);
  });
  node.on('pointerup', (e: FederatedPointerEvent) => {
    const button = target();
    if (button && e.button === 0) hudNavigation.pointerUp(button, e);
  });
  const cancel = (e: FederatedPointerEvent) => {
    const button = target();
    if (button) hudNavigation.pointerCancel(e.pointerId, button);
  };
  node.on('pointerupoutside', cancel).on('pointercancel', cancel);
  node.on('pointerleave', (e: FederatedPointerEvent) => {
    if (!target()?.keepPressedOnDrag) cancel(e);
  });
}

class Button implements HudTarget {
  readonly node: Container;
  readonly area = new Rectangle();

  constructor(id: string, public control: Control) {
    const node = this.node = new Container({ label: id, hitArea: this.area, boundsArea: this.area });
    node.interactiveChildren = false;
    node.tabIndex = id === 'panel-surface' ? -1 : 0;
    node.on('hudfocus', () => this.control.focus?.());
    bindPointer(node, () => this);
  }

  disabled() { return !!this.control.disabled; }
  get keepPressedOnDrag() { return !!this.control.keepPressedOnDrag; }

  private readonly purchase = () => {
    if (!hudNavigation.available(this)) {
      hudNavigation.cancel(this);
      return false;
    }
    return this.control.hold ? this.control.activate() : false;
  };
  press() {
    this.control.press?.(true);
    this.control.hold?.start(this.purchase);
  }

  release(accepted: boolean) {
    this.control.press?.(false);
    if (this.control.hold) {
      if (accepted) this.control.hold.release();
      else this.control.hold.cancel();
    } else if (accepted) {
      const { activate, sound = 'button' } = this.control;
      if (this.node.tabIndex === -1) activate(this.node);
      else activateWithSound(() => activate(this.node), sound);
    }
  }
}

/** Retained Pixi hit areas, in the same local coordinates as their artwork. */
export class HudInput {
  readonly root = new Container({ label: 'hud-input', eventMode: 'passive' });
  private readonly entries = new Map<string, Button>();
  private readonly visible = new Set<string>();

  constructor(parent: Container) { parent.addChild(this.root); }

  begin(_scale?: number) { this.visible.clear(); }

  set(id: string, rect: Region, control: Control) {
    let entry = this.entries.get(id);
    if (!entry) {
      entry = new Button(id, control);
      this.entries.set(id, entry);
      this.root.addChild(entry.node);
      hudNavigation.add(entry);
    }
    if (control.disabled || entry.control.hold !== control.hold) hudNavigation.cancel(entry);
    entry.control = control;
    const { node, area } = entry;
    node.hitArea = area;
    node.accessibleTitle = control.label;
    node.cursor = control.disabled || node.tabIndex === -1 ? 'default' : 'pointer';
    node.position.set(rect.x, rect.y);
    area.width = rect.width;
    area.height = rect.height;
    node.visible = true;
    this.visible.add(id);
    return node;
  }

  /** Route a backdrop tap through the same visible, enabled control as a direct tap. */
  bindBackdrop(surface: Container, id: string) {
    bindPointer(surface, () => this.entries.get(id));
  }

  get(id: string) { return this.entries.get(id)?.node; }
  available(id: string) {
    const entry = this.entries.get(id);
    return !!entry && hudNavigation.available(entry);
  }
  focus(id: string) {
    const entry = this.entries.get(id);
    if (entry) hudNavigation.focusOn(entry);
  }
  describe(id: string, label: string) {
    const node = this.get(id);
    if (node) node.accessibleTitle = label;
  }
  placeX(id: string, left: number) {
    const node = this.get(id);
    if (node) node.x = left;
  }

  /** Clip a control's hit span to the part of it a scrolled row shows. */
  span(id: string, left: number, width: number) {
    const entry = this.entries.get(id);
    if (!entry) return;
    entry.node.x = left;
    entry.area.width = width;
  }

  end() {
    for (const [id, entry] of this.entries) if (!this.visible.has(id)) {
      hudNavigation.cancel(entry);
      entry.node.visible = false;
    }
  }

  destroy() {
    for (const entry of this.entries.values()) hudNavigation.remove(entry);
    this.entries.clear();
    this.root.destroy({ children: true });
  }
}
