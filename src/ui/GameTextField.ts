import { Container, Matrix, type FederatedPointerEvent } from 'pixi.js';
import type { HudKit } from './HudKit';
import { hudFontFamilies } from '../localization/hudFonts';

type FieldStyle = {
  label: string; placeholder: string; size: number; color: number; muted: number;
  bold?: boolean; centered?: boolean; fontFamily?: string;
  format?: (value: string) => string; normalize?: (value: string) => string;
};

/** Pixi owns the field and its opening tap. The focused native editor owns text
 * interaction, including the system's selection handles and clipboard menu. */
export class GameTextField {
  readonly root = new Container({ eventMode: 'none' });
  readonly input = document.createElement('input');
  private readonly label;
  private readonly events = new AbortController();
  private width = 1;
  private start = 0;
  private end = 0;
  private target?: Container;
  private positions: number[] = [];
  private readonly editorTransform = new Matrix();
  private readonly placedTransform = new Matrix();
  private placedWidth = 0;

  constructor(host: HTMLElement, kit: HudKit, private style: FieldStyle, private changed?: () => void) {
    this.label = kit.label(this.root, '', 0, 0, style.size, style.color, style.bold);
    if (style.fontFamily) this.label.style.fontFamily = style.fontFamily;
    const input = this.input;
    input.className = 'game-ime';
    input.type = input.inputMode = 'text';
    // Player IDs, transfer keys and console commands use a left-to-right editing coordinate system.
    input.dir = 'ltr';
    input.enterKeyHint = 'done';
    input.autocomplete = 'off';
    input.autocapitalize = 'off';
    input.spellcheck = false;
    input.setAttribute('autocorrect', 'off');
    input.setAttribute('aria-label', style.label);
    input.tabIndex = -1;
    input.placeholder = style.placeholder;
    input.style.fontFamily = style.fontFamily ? style.fontFamily + ', monospace' : hudFontFamilies().join(', ');
    input.style.fontWeight = style.bold ? '800' : '700';
    input.style.color = '#' + style.color.toString(16).padStart(6, '0');
    input.style.textAlign = style.centered ? 'center' : 'left';
    input.style.setProperty('--placeholder-color', '#' + style.muted.toString(16).padStart(6, '0'));
    host.append(input);
    this.root.onRender = this.placeEditor;
    const options = { signal: this.events.signal };
    // A tap on the Pixi canvas produces a compatibility mousedown after pointerup.
    // Its default focus change would dismiss the keyboard that the tap just opened.
    host.addEventListener('mousedown', event => {
      if (event.target instanceof HTMLCanvasElement && document.activeElement === input) event.preventDefault();
    }, options);
    input.addEventListener('input', event => this.edit((event as InputEvent).isComposing), options);
    input.addEventListener('compositionend', () => this.edit(false), options);
    for (const event of ['focus', 'blur', 'select', 'keyup', 'selectionchange']) {
      input.addEventListener(event, this.refresh, options);
    }
    document.addEventListener('selectionchange', () => {
      if (document.activeElement === input) this.refresh();
    }, options);
  }

  private edit(composing: boolean) {
    const { input, style } = this;
    if (!composing && style.normalize) {
      const value = input.value, clean = style.normalize(value);
      if (value !== clean) {
        const start = style.normalize(value.slice(0, input.selectionStart ?? 0)).length;
        const end = style.normalize(value.slice(0, input.selectionEnd ?? 0)).length;
        const direction = input.selectionDirection ?? 'none';
        input.value = clean;
        input.setSelectionRange(start, end, direction);
      }
    }
    this.refresh();
    this.changed?.();
  }

  focus(select = false) {
    if (!this.placeEditor()) return;
    this.input.focus({ preventScroll: true });
    if (select) this.input.select();
    this.refresh();
  }

  private readonly placeEditor = () => {
    const { input, target } = this;
    if (!target) return false;
    // A hidden, disabled or covered Pixi field must never leave a native target
    // intercepting gameplay above the canvas.
    let available = !input.disabled && !!target.parent;
    for (let node: Container | null = target; node && available; node = node.parent) {
      available = node.visible && node.renderable && node.eventMode !== 'none';
    }
    if (!available) {
      if (document.activeElement === input) input.blur();
      return false;
    }
    const matrix = this.root.getGlobalTransform(this.editorTransform);
    const height = Math.max(44, this.style.size * 2);
    if (this.placedWidth === this.width && matrix.equals(this.placedTransform)) return true;
    this.placedWidth = this.width;
    this.placedTransform.copyFrom(matrix);
    // HUD text fields are axis-aligned. Use actual layout bounds, not a CSS
    // transform: WebKit's native caret/handles can lag behind transformed inputs
    // while the keyboard changes the visual viewport.
    input.style.left = matrix.tx + 'px';
    input.style.top = (matrix.ty - matrix.d * height / 2) + 'px';
    input.style.width = this.width * matrix.a + 'px';
    input.style.height = height * matrix.d + 'px';
    // Keep the rendered font at least 16 CSS pixels to avoid iOS focus zoom.
    input.style.fontSize = Math.max(16, this.style.size * matrix.d) + 'px';
    return true;
  };

  place(x: number, y: number, width: number) {
    this.root.position.set(x, y);
    this.width = width;
    this.refresh();
  }

  private readonly refresh = () => {
    const { input, label, style, width } = this;
    const editing = document.activeElement === input;
    // Only the actual native editing text/handles are visible while focused;
    // the field art, surrounding UI and opening hit area stay in Pixi.
    label.visible = !editing;
    input.placeholder = style.placeholder;
    const value = input.value;
    const format = style.format ?? String;
    const from = input.selectionStart ?? 0, to = input.selectionEnd ?? from;
    const cursor = input.selectionDirection === 'backward' ? from : to;
    const measure = (text: string) => label.measureWidth(text);
    // Player fields fit their whole value. The console scrolls a window around the caret.
    let start = style.centered ? 0 : Math.max(0, cursor - 100);
    if (!style.centered) {
      while (start < cursor && measure(value.slice(start, cursor)) > width - 2) ++start;
    }
    this.start = start;
    let end = style.centered ? value.length : Math.min(value.length, start + 100);
    if (!style.centered) {
      while (end > cursor && measure(value.slice(start, end)) > width - 2) --end;
    }
    this.end = end;
    label.text = value ? format(value.slice(start, end)) : style.placeholder;
    label.tint = value ? style.color : style.muted;
    const textWidth = measure(label.text);
    const scale = Math.min(1, (width - 1) / Math.max(1, textWidth));
    label.scale.set(scale);
    label.x = style.centered ? (width - textWidth * scale) / 2 : 0;
    const textLeft = value ? label.x : style.centered ? width / 2 : 0;
    this.positions = [textLeft];
    for (let i = start + 1; i <= end; i++) {
      this.positions.push(textLeft + measure(format(value.slice(start, i))) * scale);
    }
  };

  bind(target: Container) {
    target.cursor = this.input.disabled ? 'default' : 'text';
    if (this.target === target) return;
    this.unbind();
    this.target = target;
    this.placeEditor();
    // Hand off after the opening tap. A remaining canvas drag must not rewrite
    // the native selection when the field moves for the keyboard.
    target.on('pointerdown', this.down);
  }

  private index(event: FederatedPointerEvent) {
    const x = event.getLocalPosition(this.root).x;
    for (let i = 1; i < this.positions.length; ++i) {
      if (x < (this.positions[i - 1] + this.positions[i]) / 2) return this.start + i - 1;
    }
    return this.end;
  }
  private readonly down = (event: FederatedPointerEvent) => {
    if (event.button || this.input.disabled) return;
    this.focus();
    const index = this.index(event);
    this.input.setSelectionRange(index, index);
    this.refresh();
  };
  private unbind() {
    this.target?.off('pointerdown', this.down);
  }

  destroy() {
    this.events.abort();
    this.unbind();
    this.input.remove();
    this.root.destroy({ children: true });
  }
}
