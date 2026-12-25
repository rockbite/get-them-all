import { t } from '../../localization';
import type { EventDialog } from '../lte/EventDialog';
import { GameTextField } from '../GameTextField';
import { ink, muted } from '../HudKit';
import { hudNavigation } from '../HudModal';

export class PlayerTextEntry {
  private field?: GameTextField;
  private key = false;
  private busy = false;

  constructor(private host: HTMLElement, private p: EventDialog, private redraw: () => void,
    private submit: (text: string) => void) {}

  start(mode: 'name' | 'key', value = '') {
    this.stop();
    this.key = mode === 'key';
    const field = this.field = new GameTextField(this.host, this.p.kit, {
      label: this.key ? t('Transfer key') : t('Username'),
      get placeholder() { return mode === 'key' ? 'XXXXX-XXXXX-XXXXX-XXXXX' : t('Username'); },
      size: 18, bold: true, centered: true, color: ink, muted,
      format: this.key ? value => value.match(/.{1,5}/g)?.join('-') ?? '' : undefined,
      normalize: this.key
        ? value => value.replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 20)
        : value => value.replace(/[^A-Za-z0-9 _-]/g, '').slice(0, 20),
    }, this.redraw);
    field.input.value = value;
    field.input.autocapitalize = this.key ? 'characters' : 'off';
    field.input.onkeydown = e => {
      e.stopPropagation();
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key === 'Enter' || e.key === 'Escape' || e.key === 'Tab') {
        e.preventDefault();
        if (e.repeat) return;
        if (e.key === 'Escape') this.p.cancel();
        else if (e.key === 'Enter') this.accept();
        else {
          this.p.dialog.input.focus('text-entry');
          field.input.blur();
          hudNavigation.tab(e.shiftKey);
        }
      }
    };
  }

  focus() {
    this.p.dialog.finishEntrance();
    this.p.dialog.input.focus('text-entry');
    this.field?.focus(!this.key);
  }

  stop() {
    this.field?.destroy();
    this.field = undefined;
  }

  private get ready() {
    const value = this.field?.input.value.trim() ?? '';
    return this.key ? value.length === 20 : !!value;
  }

  private accept() {
    if (!this.busy && this.ready) this.submit(this.field!.input.value.trim());
  }

  draw(busy: boolean, message: string) {
    const field = this.field!;
    const p = this.p;
    this.busy = field.input.disabled = busy;
    field.input.setAttribute('aria-label', this.key ? t('Transfer key') : t('Username'));
    field.root.removeFromParent();
    p.begin(224, this.key ? t('Enter transfer key') : t('Edit username'));
    p.kit.panel(p.face, 'quiet', 16, 76, 308, 50);
    p.face.addChild(field.root);
    field.place(28, 100, 284);
    const target = p.dialog.input.set('text-entry', { x: 16, y: 76, width: 308, height: 50 }, {
      label: this.key ? t('Transfer key') : t('Username'), disabled: busy,
      activate: () => field.focus(), focus: () => field.focus(),
    });
    field.bind(target);
    p.text(message || (this.key ? t('Enter the key from your other device.') : t('1 to 20 characters')),
      170, 143, 13, 285, false, muted);
    p.button('submit', busy ? t('Checking...') : this.key ? t('Find backup') : t('Save name'),
      24, 163, 292, 45, () => this.accept(), busy || !this.ready, true);
  }
}
