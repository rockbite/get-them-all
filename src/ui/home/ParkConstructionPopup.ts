import { Container } from 'pixi.js';
import { playSound } from '../../audio/GameSound';
import { parkAttraction } from '../../game/park/ParkCatalog';
import { formatRings } from '../../game-data/formatAmount';
import { localeRevision, t, tContent } from '../../localization';
import { inlineX } from '../../localization/direction';
import { HudDialog } from '../HudDialog';
import { HudKit, ink, muted, orange, shortOnLight, placeInline } from '../HudKit';
import type { BuildModel } from './BuildScreen';
import type { HomeFrame } from './HomeLayout';
import { TutorialFinger } from '../TutorialFinger';
import { ParkBuildProgress } from './ParkBuildProgress';
import { ParkGemShortfallDialog } from './ParkGemShortfallDialog';

/** The station card's preview, illustrated construction path and gem purchase treatment. */
export class ParkConstructionPopup {
  readonly dialog: HudDialog;
  private id = 0;
  private signature = '';
  private busy = false;
  private saveError = false;
  private tutorial = false;
  private readonly finger: TutorialFinger;
  private readonly shortfall: ParkGemShortfallDialog;
  get root() { return this.dialog.root; }
  get open() { return this.root.visible; }

  constructor(private readonly kit: HudKit, private readonly model: BuildModel,
    private readonly build: (id: number, part: string) => void, private readonly rescue: () => void) {
    this.dialog = new HudDialog(kit, 'Park construction', .22, () => this.dialog.close());
    this.finger = this.dialog.input.root.addChild(new TutorialFinger(kit));
    this.shortfall = new ParkGemShortfallDialog(kit, model, () => { this.close(); this.rescue(); });
    this.root.addChild(this.shortfall.root);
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
    const disabled = this.busy;
    const { kit, dialog } = this, face = dialog.face;
    for (const old of face.removeChildren()) old.destroy({ children: true });
    dialog.input.begin();
    kit.panel(face, 'panel', 0, 0, 340, 464);
    const label = (text: string, y: number, size: number, color = ink, room = 296) => {
      const node = kit.label(face, text, 170, y, size, color, true, .5);
      node.scale.set(Math.min(1, room / Math.max(1, node.width)));
      return node;
    };
    label(tContent('Build {attraction}', { attraction: tContent(ride.title) }), 32, 24, ink, 218);
    dialog.closeButton(inlineX(340, 302), 32, t('Close'), () => dialog.close());
    label(part ? tContent('PART {part} OF {total}', { part: count + 1, total: ride.parts.length })
      : tContent('Attraction ready!'), 69, 13, muted);
    kit.panel(face, 'well', 24, 88, 292, 112).tint = 0xf3e3ce;
    const preview = part ?? ride.parts[ride.parts.length - 1];
    kit.icon(face, preview.preview, 170, 144, 102, 0xffffff);
    if (!part) kit.icon(face, 'check', 268, 176, 28, orange);
    label(part ? tContent(part.title) : tContent(ride.title), 222, 24);
    const progress = face.addChild(new ParkBuildProgress(kit, count, ride.parts.length));
    progress.position.set(30, 244);
    const hint = this.saveError ? t('Could not save. Tap to retry.')
      : !part ? ''
      : !requirements ? tContent('Rescue {count} visitors first', { count: part.requiresPopulation })
      : !affordable ? tContent('Rescue to earn more gems') : '';
    const button = face.addChild(new Container());
    const plate = kit.clay(button, !part ? 'green' : disabled ? 'gray' : 'peach', 26, 368, 288, 58);
    if (part && !disabled) plate.tint = 0xffa130;
    const title = !part ? t('Continue') : t('Build');
    const titleNode = kit.label(button, title, 0, 0, 20, disabled ? muted : 0xffffff, true, .5);
    if (part) {
      const icon = kit.icon(button, ride.currency === 'gems' ? 'gem' : 'park-happiness', 0, 0, 24, 0xffffff);
      const amount = kit.label(button, formatRings(part.cost), 0, 0, 21, !affordable ? shortOnLight : 0xffffff, true);
      placeInline([titleNode, icon, amount], 170, 395, 12, .5);
    } else titleNode.position.set(170, 395);
    const target = dialog.input.set('park-build-action', { x: 24, y: 365, width: 292, height: 62 }, {
      label: part ? title + ' ' + tContent(part.title) + ': ' + formatRings(part.cost) + ' ' + t('Gems') : title,
      disabled: !!part && disabled || this.busy,
      press: down => { button.y = down ? 2 : 0; button.alpha = down ? .84 : 1; },
      activate: () => {
        if (!part) dialog.close();
        else if (this.saveError || affordable && requirements) this.build(ride.id, part.id);
        else {
          playSound('short');
          if (!affordable && ride.currency === 'gems') this.shortfall.show(part.cost);
        }
      },
    });
    this.finger.includeInHitArea(target);
    const footer = hint || tContent('Available: {amount}', { amount: formatRings(balance) + ' ' + t('Gems') });
    label(footer, 443, 13, this.saveError ? 0xa34230 : muted);
    if (part && !affordable && !this.saveError) dialog.input.set('construction-rescue', { x: 35, y: 429, width: 270, height: 32 }, {
      label: footer, activate: () => { dialog.closeImmediately(); this.rescue(); },
    });
    dialog.input.end();
  }

  update(dt: number, frame: HomeFrame) {
    if (!this.open) return;
    this.refresh();
    const inset = Math.max(frame.top + 8, frame.bottom + 10);
    this.dialog.layout(340, 464, frame.height, inset, inset);
    this.dialog.update(dt);
    this.shortfall.update(dt, frame);
    if (this.tutorial && !this.dialog.closing && this.dialog.input.available('park-build-action'))
      this.finger.pointAtControl(this.dialog.input.get('park-build-action')!, dt);
    else this.finger.visible = false;
  }

  setTutorial(value: boolean) { this.tutorial = value; if (!value) this.finger.visible = false; }
  get tutorialVisible() { return this.open && this.finger.visible; }
  close() { this.finger.visible = false; this.shortfall.close(); this.dialog.closeImmediately(); }

  inspect() {
    const action = this.dialog.input.get('park-build-action'), bounds = action?.getBounds();
    return { open: this.open, id: this.id, completed: this.id ? this.model.parkParts(this.id) : 0,
      shortfall: this.shortfall.inspect(),
      action: { label: action?.accessibleTitle, enabled: this.open && this.dialog.input.available('park-build-action'),
        bounds: bounds ? { x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height } : null } };
  }
  destroy() { this.shortfall.destroy(); this.dialog.destroy(); }
}
