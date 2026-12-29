import { Container, type Renderer } from 'pixi.js';
import preferred from '../../game/preferred.json';
import type { DevicePreferences } from '../../accounts/DevicePreferences';
import { formatRings } from '../../game-data/formatAmount';
import { GameMarkerManager } from '../../game-markers/GameMarkerManager';
import { localeRevision, t } from '../../localization';
import { inlineX } from '../../localization/direction';
import { HudInput } from '../HudInput';
import { HudKit, ink } from '../HudKit';
import { HomeBuild } from './HomeBuild';
import type { SceneSettings } from '../../game/settings';
import type { WebGPURenderer } from 'three/webgpu';
import type { GameLabel } from '../GameLabel';
import { homeFrame, type HomeFrame } from './HomeLayout';
import type { HomeCallbacks, HomeModel } from './HomeModel';
import { HomeProfile } from './HomeProfile';
import { HomeSettings } from './HomeSettings';
import { RescueMapScreen } from './RescueMapScreen';
import { homeMarkerProviders } from './homeMarkers';
import { ParkBuildTutorial } from '../../tutorial/ParkBuildTutorial';
import { RescueTicketMeter } from '../minigame/RescueTicketMeter';

export type { HomeModel, HomeCallbacks } from './HomeModel';
export interface HomeOptions { device: DevicePreferences; renderer: Pick<Renderer, 'render'>;
  settings: SceneSettings; applyDisplay(): void; }

/** Product navigation owns pages, while the gameplay host owns starting and settling a rescue. */
export class HomeScreen {
  readonly root = new Container({ label: 'Get Them Out home' });
  readonly markers: GameMarkerManager;
  private readonly background;
  private readonly header = this.root.addChild(new Container());
  private readonly headerArt = this.header.addChild(new Container({ eventMode: 'none' }));
  private readonly headerInput = new HudInput(this.header);
  private readonly build: HomeBuild;
  private readonly rescue: RescueMapScreen;
  private readonly settings: HomeSettings;
  private readonly profile: HomeProfile;
  private readonly buildTutorial: ParkBuildTutorial;
  private readonly tickets: RescueTicketMeter;
  private readonly events = new AbortController();
  private tab: 'build' | 'rescue' = 'build';
  private frame: HomeFrame;
  private width = 0;
  private height = 0;
  private revision = -1;
  private language = -1;
  private happinessLabel?: GameLabel;
  private gemsLabel?: GameLabel;
  private happinessText = '';
  private gemsText = '';

  constructor(private readonly kit: HudKit, private readonly host: HTMLElement, stage: Container,
    private readonly model: HomeModel, callbacks: HomeCallbacks, options: HomeOptions) {
    this.background = kit.rule(this.root, 0, 0, 390, 1, Number.parseInt(preferred.floorColor.slice(1), 16));
    this.root.setChildIndex(this.background, 0);
    this.markers = new GameMarkerManager(homeMarkerProviders(model));
    this.buildTutorial = new ParkBuildTutorial(model);
    this.tickets = new RescueTicketMeter(kit, model, callbacks.openTickets);
    this.header.addChild(this.tickets.root);
    this.tickets.root.x = 60;
    this.build = new HomeBuild(kit, host, model, callbacks, options.settings, () => this.select('rescue'));
    this.background.visible = false;
    this.rescue = new RescueMapScreen(kit, model, this.markers, callbacks.openLevel, options.renderer);
    this.build.root.visible = true;
    this.rescue.root.visible = false;
    this.root.addChild(this.build.root, this.rescue.root);
    this.root.setChildIndex(this.header, this.root.children.length - 1);
    this.settings = new HomeSettings(kit, options.device, options.applyDisplay);
    this.profile = new HomeProfile(kit, host, model, callbacks);
    this.root.addChild(this.settings.root, this.profile.root);
    stage.addChild(this.root);
    host.addEventListener('hud-insets', () => { this.width = 0; }, { signal: this.events.signal });
    this.frame = homeFrame(host, this.tab);
    this.layout();
    this.refresh();
  }

  private layout() {
    this.width = this.host.clientWidth;
    this.height = this.host.clientHeight;
    this.frame = homeFrame(this.host, this.tab);
    this.background.height = this.frame.height;
    this.header.y = this.frame.top;
    this.build.layout(this.tab === 'build' ? this.frame : homeFrame(this.host, 'build'));
    this.rescue.layout(this.tab === 'rescue' ? this.frame : homeFrame(this.host, 'rescue'));
  }

  select(tab: 'build' | 'rescue') {
    if (this.tab === tab) return;
    if (this.tab === 'build') this.build.checkpoint();
    this.tab = tab;
    this.background.visible = tab === 'rescue';
    this.rescue.scroll.stop();
    this.build.root.visible = tab === 'build';
    this.rescue.root.visible = tab === 'rescue';
    this.layout();
    this.refresh(true);
  }

  private refresh(force = false) {
    if (!force && this.revision === this.model.revision && this.language === localeRevision()) return;
    const redraw = force || this.language !== localeRevision() || !this.happinessLabel || !this.gemsLabel;
    this.revision = this.model.revision;
    this.language = localeRevision();
    this.tickets.update(true);
    this.markers.requestRefresh();
    if (this.tab === 'rescue') this.rescue.refresh();
    const happiness = formatRings(this.model.happiness), gems = formatRings(this.model.gems);
    if (!redraw && this.happinessLabel && this.gemsLabel) {
      if (this.happinessText !== happiness) {
        this.happinessText = happiness;
        this.updateBalance(this.happinessLabel, happiness);
      }
      if (this.gemsText !== gems) {
        this.gemsText = gems;
        this.updateBalance(this.gemsLabel, gems);
      }
      return;
    }
    for (const child of this.headerArt.removeChildren()) child.destroy({ children: true });
    this.headerInput.begin();
    const { kit } = this;
    for (const action of ['profile', 'settings'] as const) {
      const x = inlineX(390, action === 'profile' ? 31 : 359);
      const face = this.headerArt.addChild(new Container());
      const back = action === 'profile' && this.tab === 'rescue';
      if (back) {
        const button = face.addChild(new Container({ x, y: 30, scale: .75 }));
        kit.art(button, 'back-button', 0, 0);
      } else {
        kit.pill(face, x - 18, 12, 36, 36);
        kit.icon(face, action === 'profile' ? 'people' : 'gear', x, 30, 22);
      }
      this.headerInput.set(action, { x: x - 24, y: 6, width: 48, height: 48 }, {
        label: t(back ? 'Back' : action === 'profile' ? 'Profile' : 'Settings'),
        press: down => { face.y = down ? 2 : 0; face.alpha = down ? .8 : 1; },
        activate: () => back ? this.select('build') : action === 'profile' ? this.profile.open() : this.settings.open(),
      });
    }
    for (const currency of ['gems', 'happiness'] as const) {
      const x = currency === 'gems' ? 160 : 252;
      const amount = currency === 'gems' ? gems : happiness;
      kit.pill(this.headerArt, x, 12, 82, 34);
      const icon = kit.icon(this.headerArt, currency === 'gems' ? 'gem' : 'park-happiness', x + 17, 29, 22, 0xffffff);
      const label = kit.label(this.headerArt, amount, x + 52, 29, 19, ink, true, .5);
      this.updateBalance(label, amount);
      if (currency === 'gems') { this.gemsLabel = label; this.gemsText = amount; }
      else {
        this.happinessLabel = label; this.happinessText = amount;
        this.build.setHappinessTarget(this.tab === 'build' ? icon : undefined);
      }
    }
    this.headerInput.end();
  }

  private updateBalance(label: GameLabel, amount: string) {
    label.text = amount;
    label.scale.set(Math.min(1, 44 / Math.max(1, label.getLocalBounds().width)));
  }

  update(dt: number) {
    if (!this.root.visible) return;
    if (this.width !== this.host.clientWidth || this.height !== this.host.clientHeight) this.layout();
    this.refresh();
    this.tickets.update();
    this.settings.update(dt, this.frame);
    this.build.update(dt);
    this.rescue.update(dt);
    this.profile.update(dt, this.frame);
  }

  destroy() {
    this.events.abort();
    this.settings.destroy(); this.profile.destroy();
    this.headerInput.destroy();
    this.tickets.destroy();
    this.build.destroy(); this.rescue.destroy();
    this.root.destroy({ children: true });
    this.markers.dispose();
  }

  inspectRescueMap() { return this.rescue.inspect(); }
  get angularSpeed() { return this.root.visible ? this.build.angularSpeed : 0; }

  inspectBuild() { return { tab: this.tab, ...this.build.inspect() }; }

  render(renderer: WebGPURenderer) { return this.root.visible && this.build.render(renderer); }
  checkpoint() { return this.build.checkpoint(); }
  setParkDebugPopulation(count: number | null) { this.build.setDebugPopulation(count); }
  focusPark(id: number) { this.build.debugFocus(id); }
  advancePark(seconds: number) { this.build.debugAdvance(seconds); }
  get currentTab() { return this.tab; }
  debugBuildPart(grant: (id: number) => void) { return this.build.debugBuildPart(grant); }

  /** A puzzle closes by navigation; its board and crowd never enter the Build scene. */
  returnFromRescue(earnedReward: boolean) {
    this.select(earnedReward ? this.buildTutorial.returnPage : 'rescue');
    this.update(0);
  }
}
