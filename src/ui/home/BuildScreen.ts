import { Container } from 'pixi.js';
import type { BigNumber } from '../../game-data/BigNumber';
import { parkAttractions } from '../../game/park/ParkCatalog';
import { localeRevision, t, tContent } from '../../localization';
import { HudInput } from '../HudInput';
import { HudKit, ink, orange } from '../HudKit';
import type { HomeFrame } from './HomeLayout';
import { ParkConstructionPopup } from './ParkConstructionPopup';
import { ParkBuildTutorial, type ParkBuildTutorialStep } from '../../tutorial/ParkBuildTutorial';
import { TutorialFinger } from '../TutorialFinger';

export interface BuildModel {
  readonly gems: BigNumber;
  readonly happiness: BigNumber;
  readonly parkUnlocked: readonly number[];
  readonly parkPopulation: number;
  readonly revision: number;
  readonly parkBuildTutorial: ParkBuildTutorialStep;
  parkParts(id: number): number;
}
export interface BuildCallbacks {
  build(id: number, part: string): void;
  rescue(): void;
}

/** The primary park has one Rescue action and one world-anchored construction marker. */
export class BuildScreen {
  readonly root = new Container({ label: 'Build park', visible: false });
  readonly surface = this.root.addChild(new Container({ label: 'Park camera input' }));
  private readonly dock = this.root.addChild(new Container({ label: 'Rescue button' }));
  private readonly dockArt = this.dock.addChild(new Container({ eventMode: 'none' }));
  private readonly input = new HudInput(this.dock);
  private readonly marker = this.root.addChild(new Container({ label: 'Build attraction marker' }));
  private readonly markerArt = this.marker.addChild(new Container({ eventMode: 'none' }));
  private readonly markerInput = new HudInput(this.marker);
  private readonly popup: ParkConstructionPopup;
  private readonly tutorial: ParkBuildTutorial;
  private readonly finger: TutorialFinger;
  private revision = -1;
  private language = -1;
  private busy = false;
  private saveError = false;
  private nextId = 0;
  private clock = 0;
  /** 0 = docked, 1 = out of the way below the screen. */
  private dockAway = 0;
  private readonly calm = window.matchMedia('(prefers-reduced-motion: reduce)');
  private frame?: HomeFrame;

  constructor(private readonly kit: HudKit, private readonly model: BuildModel, private readonly callbacks: BuildCallbacks) {
    this.tutorial = new ParkBuildTutorial(model);
    this.finger = this.marker.addChild(new TutorialFinger(kit));
    this.popup = new ParkConstructionPopup(kit, model, callbacks.build, callbacks.rescue);
    this.root.addChild(this.popup.root);
    this.refresh();
  }

  get modalOpen() { return this.popup.open; }
  get upcomingId() { return this.nextId; }
  get tutorialActive() { return this.model.parkBuildTutorial === 'arriving' || this.tutorial.target(this.modalOpen) !== null; }

  layout(frame: HomeFrame) {
    this.frame = frame; this.placeDock(0);
    this.popup.update(0, frame);
  }

  /** Rescue leaves the stage while a ride builds itself, and stays away until the next part's card closes. */
  private placeDock(dt: number) {
    if (!this.frame) return;
    // The save retry lives on the dock, so a failed save always brings it back.
    const target = this.saveError ? 0 : this.busy ? 1 : this.modalOpen ? Math.round(this.dockAway) : 0;
    const step = this.calm.matches ? 1 : dt / .28;
    this.dockAway += Math.max(-step, Math.min(step, target - this.dockAway));
    const t = this.dockAway, room = this.frame.height - this.frame.navigationY + 12;
    this.dock.position.set(0, this.frame.navigationY + room * t * t * (3 - 2 * t));
    this.dock.visible = t < 1; this.dock.interactiveChildren = target === 0;
  }

  private refresh(force = false) {
    if (!force && this.revision === this.model.revision && this.language === localeRevision()) return;
    this.revision = this.model.revision; this.language = localeRevision();
    this.nextId = parkAttractions.find(a => !this.model.parkUnlocked.includes(a.id))?.id ?? 0;
    for (const child of this.dockArt.removeChildren()) child.destroy({ children: true });
    for (const child of this.markerArt.removeChildren()) child.destroy({ children: true });
    this.input.begin(); this.markerInput.begin();
    const { kit } = this;
    kit.clay(this.dockArt, 'peach', 51, 0, 288, 62).tint = 0xffa130;
    kit.icon(this.dockArt, 'people', 101, 28, 30, 0xffffff);
    kit.label(this.dockArt, t('Rescue'), 210, 28, 26, 0xffffff, true, .5);
    this.input.set('park-rescue', { x: 48, y: -3, width: 294, height: 67 }, {
      label: t('Rescue'), press: down => { this.dockArt.y = down ? 2 : 0; },
      activate: () => this.callbacks.rescue(),
    });
    if (this.saveError) {
      kit.pill(this.dockArt, 35, -39, 320, 30);
      kit.label(this.dockArt, t('Could not save. Tap to retry.'), 195, -24, 13, ink, true, .5);
      this.input.set('park-save-retry', { x: 35, y: -41, width: 320, height: 34 }, {
        label: t('Could not save. Tap to retry.'), activate: () => this.callbacks.build(0, ''),
      });
    }
    if (this.nextId) {
      const next = parkAttractions[this.nextId - 1];
      kit.pill(this.markerArt, -36, -37, 72, 72).tint = orange;
      kit.icon(this.markerArt, 'park-build', 0, -5, 42, 0xffffff);
      kit.pill(this.markerArt, -31, 23, 62, 23);
      kit.label(this.markerArt, t('Build'), 0, 34, 14, ink, true, .5);
      const target = this.markerInput.set('park-build-marker', { x: -40, y: -41, width: 80, height: 92 }, {
        label: tContent('Build {attraction}', { attraction: tContent(next.title) }), disabled: this.busy,
        press: down => { this.markerArt.scale.set(down ? .94 : 1); },
        activate: () => this.openConstruction(next.id),
      });
      this.finger.includeInHitArea(target);
    }
    this.input.end(); this.markerInput.end();
    this.popup.setState(this.busy, this.saveError);
  }

  openConstruction(id: number) {
    if (id !== this.nextId || this.busy || this.model.parkBuildTutorial === 'arriving') return;
    this.popup.show(id, this.marker);
    this.finger.visible = false;
    if (this.frame) this.popup.update(0, this.frame);
  }

  placeMarker(x: number, y: number, visible: boolean) {
    this.marker.visible = !!this.nextId && !this.busy && !this.modalOpen && visible && this.model.parkBuildTutorial !== 'arriving';
    this.marker.position.set(x, y - 40 + Math.sin(this.clock * 2.5) * 3);
  }
  setSceneBusy(value: boolean) { this.busy = value; this.refresh(true); }
  setSaveError(value: boolean) { if (this.saveError !== value) { this.saveError = value; this.refresh(true); } }
  closePopup() { this.popup.close(); }

  update(dt: number) {
    if (!this.root.visible) return;
    this.clock += dt; this.refresh(); this.placeDock(dt);
    if (this.tutorial.target(this.modalOpen) === 'marker' && this.markerInput.available('park-build-marker'))
      this.finger.pointAtControl(this.markerInput.get('park-build-marker')!, dt);
    else this.finger.visible = false;
    this.popup.setTutorial(this.tutorial.target(this.modalOpen) === 'purchase');
    if (this.frame) this.popup.update(dt, this.frame);
  }

  inspect() {
    const bounds = this.markerInput.get('park-build-marker')?.getBounds();
    return { visible: this.root.visible, unlocked: [...this.model.parkUnlocked], population: this.model.parkPopulation,
      busy: this.busy, rescueVisible: this.dock.visible, saveError: this.saveError, upcoming: this.nextId,
      tutorial: { step: this.model.parkBuildTutorial,
        target: this.finger.visible && this.marker.visible ? 'marker' : this.popup.tutorialVisible ? 'purchase' : null },
      marker: { visible: this.marker.visible, bounds: bounds ? { x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height } : null },
      construction: this.popup.inspect(), action: this.popup.inspect().action };
  }
  destroy() { this.popup.destroy(); this.input.destroy(); this.markerInput.destroy(); this.root.destroy({ children: true }); }
}
