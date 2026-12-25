import { Container } from 'pixi.js';
import type { BigNumber } from '../../game-data/BigNumber';
import { formatRings } from '../../game-data/formatAmount';
import { parkAttractions } from '../../game/park/ParkCatalog';
import { localeRevision, t, tContent } from '../../localization';
import { HudInput } from '../HudInput';
import { HudKit, ink, muted, orange, placeInline } from '../HudKit';
import type { HomeFrame } from './HomeLayout';

export interface BuildModel {
  readonly gems: BigNumber;
  readonly happiness: BigNumber;
  readonly parkUnlocked: readonly number[];
  readonly parkPopulation: number;
  readonly revision: number;
}

export interface BuildCallbacks {
  build(id: number): void;
  focusNext(): void;
  focusGate(): void;
}

/** Compact Pixi controls overlay the independently rendered, continuous 3D park. */
export class BuildScreen {
  readonly root = new Container({ label: 'Build park', visible: false });
  readonly surface = this.root.addChild(new Container({ label: 'Park camera input' }));
  private readonly dock = this.root.addChild(new Container({ label: 'Park construction' }));
  private readonly art = this.dock.addChild(new Container({ eventMode: 'none' }));
  private readonly input = new HudInput(this.dock);
  private readonly gate = this.root.addChild(new Container({ label: 'Return camera to gate' }));
  private readonly gateInput = new HudInput(this.gate);
  private readonly gateLabel;
  private language = -1;
  private revision = -1;
  private signature = '';
  private busy = false;
  private saveError = false;
  private actionName = '';
  private actionEnabled = false;
  private frame?: HomeFrame;

  constructor(private readonly kit: HudKit, private readonly model: BuildModel,
    private readonly callbacks: BuildCallbacks) {
    kit.pill(this.gate, 0, 0, 88, 34);
    kit.icon(this.gate, 'park-gate', 18, 17, 24, 0xffffff);
    this.gateLabel = kit.label(this.gate, tContent('Gate'), 59, 17, 14, ink, true, .5);
    this.gateInput.begin();
    this.gateInput.set('park-gate-focus', { x: 0, y: -4, width: 88, height: 42 }, {
      label: tContent('Gate'), activate: () => callbacks.focusGate(),
    });
    this.gateInput.end();
  }

  layout(frame: HomeFrame) {
    this.frame = frame;
    this.dock.position.set(0, frame.navigationY - 104);
    this.gate.position.set(288, frame.navigationY - 150);
    this.refresh(true);
  }

  setSceneBusy(value: boolean) {
    if (value === this.busy) return;
    this.busy = value;
    this.refresh(true);
  }

  setSaveError(value: boolean) {
    if (value === this.saveError) return;
    this.saveError = value;
    this.refresh(true);
  }

  private refresh(force = false) {
    const language = localeRevision();
    if (!force && this.revision === this.model.revision && this.language === language) return;
    this.revision = this.model.revision;
    const next = parkAttractions.find(ride => !this.model.parkUnlocked.includes(ride.id));
    const balance = next?.currency === 'gems' ? this.model.gems : this.model.happiness;
    const affordable = !!next && balance.compareTo(next.cost) >= 0;
    const signature = `${next?.id ?? 0}:${affordable}:${this.busy}:${this.saveError}`;
    if (!force && this.signature === signature && this.language === language) return;
    this.signature = signature;
    this.language = language;
    this.gateLabel.text = tContent('Gate');
    this.gateInput.describe('park-gate-focus', tContent('Gate'));
    this.dock.visible = !!next || this.saveError;
    if (this.frame) this.gate.y = this.frame.navigationY - (this.dock.visible ? 150 : 50);
    for (const child of this.art.removeChildren()) child.destroy({ children: true });
    this.input.begin();
    this.actionEnabled = false;
    if (!next) {
      if (this.saveError) {
        this.kit.panel(this.art, 'panel', 22, 0, 346, 96);
        this.kit.label(this.art, t('Could not save. Tap to retry.'), 195, 24, 14, ink, true, .5);
        this.kit.pill(this.art, 48, 43, 294, 40).tint = orange;
        this.kit.label(this.art, t('Continue'), 195, 63, 18, 0xffffff, true, .5);
        this.input.set('park-build-action', { x: 42, y: 39, width: 306, height: 48 }, {
          label: t('Could not save. Tap to retry.'), activate: () => this.callbacks.build(0),
        });
        this.actionEnabled = true;
      }
      this.input.end(); return;
    }
    const { kit } = this;
    kit.panel(this.art, 'panel', 22, 0, 346, 96);
    const title = kit.label(this.art, this.saveError ? t('Could not save. Tap to retry.') : tContent(next.title),
      195, 22, this.saveError ? 14 : 19, ink, true, .5);
    title.scale.set(Math.min(1, 310 / Math.max(1, title.width)));
    const disabled = this.busy || !affordable && !this.saveError;
    const face = this.art.addChild(new Container());
    kit.pill(face, 48, 43, 294, 40).tint = disabled ? 0xe2d5cf : orange;
    const label = kit.label(face, t('Build'), 0, 0, 18, disabled ? muted : 0xffffff, true);
    const icon = kit.icon(face, next.currency === 'gems' ? 'gem' : 'park-heart', 0, 0, 25, 0xffffff);
    icon.alpha = disabled ? .55 : 1;
    const amount = kit.label(face, formatRings(next.cost), 0, 0, 19, disabled ? muted : 0xffffff, true);
    placeInline([label, icon, amount], 195, 63, 10, .5);
    this.actionName = `${t('Build')} ${tContent(next.title)}: ${formatRings(next.cost)} ${tContent(next.currency === 'gems' ? 'Gems' : 'Happiness')}`;
    this.actionEnabled = !disabled;
    this.input.set('park-build-action', { x: 42, y: 39, width: 306, height: 48 }, {
      label: this.actionName, disabled,
      press: down => { face.y = down ? 2 : 0; face.alpha = down ? .84 : 1; },
      activate: () => this.callbacks.build(next.id),
    });
    this.input.set('park-focus-next', { x: 42, y: 1, width: 306, height: 35 }, {
      label: tContent(next.title), activate: () => this.callbacks.focusNext(),
    });
    this.input.end();
  }

  update(_dt: number) { if (this.root.visible) this.refresh(); }

  inspect() {
    const bounds = this.input.get('park-build-action')?.getBounds();
    return { visible: this.root.visible, unlocked: [...this.model.parkUnlocked], population: this.model.parkPopulation,
      busy: this.busy, saveError: this.saveError,
      action: { label: this.actionName, enabled: this.root.visible && this.actionEnabled,
        bounds: bounds ? { x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height } : null } };
  }

  destroy() {
    this.input.destroy(); this.gateInput.destroy();
    this.root.destroy({ children: true });
  }
}
