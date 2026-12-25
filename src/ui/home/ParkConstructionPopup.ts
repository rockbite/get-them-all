import { Container } from 'pixi.js';
import { parkAttraction } from '../../game/park/ParkCatalog';
import { formatRings } from '../../game-data/formatAmount';
import { localeRevision, t, tContent } from '../../localization';
import { inlineX } from '../../localization/direction';
import { HudDialog } from '../HudDialog';
import { HudKit, ink, muted, orange, placeInline } from '../HudKit';
import type { BuildModel } from './BuildScreen';
import type { HomeFrame } from './HomeLayout';

/** The station card's cream well, segmented progression and gem purchase treatment, on HudDialog. */
export class ParkConstructionPopup {
  readonly dialog: HudDialog;
  private id = 0;
  private signature = '';
  private busy = false;
  private saveError = false;
  get root() { return this.dialog.root; }
  get open() { return this.root.visible; }

  constructor(private readonly kit: HudKit, private readonly model: BuildModel,
    private readonly build: (id: number, part: string) => void, private readonly rescue: () => void) {
    this.dialog = new HudDialog(kit, 'Park construction', .22, () => this.dialog.close());
  }

  show(id: number, source?: Container) {
    this.id = id; this.signature = ''; this.refresh(); this.dialog.open(source);
  }

  setState(busy: boolean, saveError: boolean) {
    this.busy = busy; this.saveError = saveError;
    if (this.id) this.refresh();
  }

  private refresh() {
    if (!this.id) return;
    const signature = [this.model.revision, localeRevision(), this.id, this.busy, this.saveError].join(':');
    if (signature === this.signature) return;
    this.signature = signature;
    const ride = parkAttraction(this.id), count = this.model.parkParts(ride.id), part = ride.parts[count];
    const balance = ride.currency === 'gems' ? this.model.gems : this.model.happiness;
    const affordable = !!part && balance.compareTo(part.cost) >= 0;
    const requirements = !!part && this.model.parkPopulation >= part.requiresPopulation;
    const disabled = this.busy || !this.saveError && (!affordable || !requirements);
    const { kit, dialog } = this, face = dialog.face;
    for (const old of face.removeChildren()) old.destroy({ children: true });
    dialog.input.begin();
    kit.panel(face, 'panel', 0, 0, 340, 464);
    const label = (text: string, y: number, size: number, color = ink, room = 296) => {
      const node = kit.label(face, text, 170, y, size, color, true, .5);
      node.scale.set(Math.min(1, room / Math.max(1, node.width)));
      return node;
    };
    label(tContent('Build {attraction}', { attraction: tContent(ride.title) }), 32, 24, ink, 240);
    dialog.closeButton(inlineX(340, 315), 30, t('Close'), () => dialog.close());
    label(part ? tContent('PART {part} OF {total}', { part: count + 1, total: ride.parts.length })
      : tContent('Attraction ready!'), 69, 13, muted);
    kit.panel(face, 'well', 24, 88, 292, 138).tint = 0xf3e3ce;
    const preview = part ?? ride.parts[ride.parts.length - 1];
    kit.icon(face, preview.preview, 170, 154, 122, 0xffffff);
    if (!part) kit.icon(face, 'check', 268, 188, 28, orange);
    label(part ? tContent(part.title) : tContent(ride.title), 249, 24);
    const total = ride.parts.length, gap = 7, width = (280 - gap * (total - 1)) / total;
    for (let i = 0; i < total; i++) {
      const x = inlineX(340, 30 + i * (width + gap), width), done = i < count, current = i === count;
      kit.pill(face, x, 278, width, 24).tint = done ? 0xe78c32 : current ? 0xffc268 : 0xd8cbbc;
      if (done) kit.icon(face, 'check', x + width / 2, 290, 13, 0xffffff);
      else kit.label(face, String(i + 1), x + width / 2, 290, 13, current ? ink : muted, true, .5);
    }
    label(tContent('{completed} of {total} parts completed', { completed: count, total }), 321, 14, muted);
    const hint = this.saveError ? t('Could not save. Tap to retry.')
      : !part ? tContent('Open for visitors')
      : !requirements ? tContent('Rescue {count} visitors first', { count: part.requiresPopulation })
      : !affordable ? tContent('Rescue to earn more gems') : tContent('Complete all parts to open');
    label(hint, 347, 13, this.saveError ? 0xa34230 : muted);
    const button = face.addChild(new Container());
    const plate = kit.clay(button, !part ? 'green' : disabled ? 'gray' : 'peach', 26, 368, 288, 58);
    if (part && !disabled) plate.tint = 0xffa130;
    const title = !part ? t('Continue') : t('Build');
    const titleNode = kit.label(button, title, 0, 0, 20, disabled ? muted : 0xffffff, true, .5);
    if (part) {
      const icon = kit.icon(button, ride.currency === 'gems' ? 'gem' : 'park-happiness', 0, 0, 24, 0xffffff);
      const amount = kit.label(button, formatRings(part.cost), 0, 0, 21, disabled ? muted : 0xffffff, true);
      placeInline([titleNode, icon, amount], 170, 395, 12, .5);
    } else titleNode.position.set(170, 395);
    dialog.input.set('park-build-action', { x: 24, y: 365, width: 292, height: 62 }, {
      label: part ? title + ' ' + tContent(part.title) + ': ' + formatRings(part.cost) + ' ' + t('Gems') : title,
      disabled: !!part && disabled || this.busy,
      press: down => { button.y = down ? 2 : 0; button.alpha = down ? .84 : 1; },
      activate: () => part ? this.build(ride.id, part.id) : dialog.close(),
    });
    const footer = part && !affordable ? t('Rescue')
      : tContent('Available: {amount}', { amount: formatRings(balance) + ' ' + t('Gems') });
    label(footer, 443, 13, muted);
    if (part && !affordable) dialog.input.set('construction-rescue', { x: 35, y: 429, width: 270, height: 32 }, {
      label: t('Rescue'), activate: () => { dialog.closeImmediately(); this.rescue(); },
    });
    dialog.input.end();
  }

  update(dt: number, frame: HomeFrame) {
    if (!this.open) return;
    this.refresh();
    this.dialog.layout(340, 464, frame.height, frame.top + 8, frame.bottom + 10, 1);
    this.dialog.update(dt);
  }

  close() { this.dialog.closeImmediately(); }
  complete() { if (this.id && this.model.parkUnlocked.includes(this.id)) this.dialog.close(); }

  inspect() {
    const action = this.dialog.input.get('park-build-action'), bounds = action?.getBounds();
    return { open: this.open, id: this.id, completed: this.id ? this.model.parkParts(this.id) : 0,
      action: { label: action?.accessibleTitle, enabled: this.open && this.dialog.input.available('park-build-action'),
        bounds: bounds ? { x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height } : null } };
  }
  destroy() { this.dialog.destroy(); }
}
