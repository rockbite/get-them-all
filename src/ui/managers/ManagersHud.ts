import { t, localeRevision } from '../../localization';
import { Container, type Texture } from 'pixi.js';
import type { WebGPURenderer } from 'three/webgpu';
import type { GameSession } from '../../game/GameSession';
import { firstManagerId, managerDef, managerRoster, type ManagerDef } from '../../game/managers/ManagerEconomy';
import { StationManagers } from '../../game/managers/StationManagers';
import { ink, type HudKit } from '../HudKit';
import { TutorialFinger } from '../TutorialFinger';
import { HudInput } from '../HudInput';
import type { HudEffects } from '../../vfx/HudEffects';
import type { TopBar } from '../TopBar';
import { ManagerDetail } from './ManagerDetail';
import { ManagerPage } from './ManagerPage';
import { HudTile, tileSize } from '../hud/HudTile';

export class ManagersHud {
  readonly root = new Container();
  readonly entries = new Container();
  private readonly entry = new Container();
  private readonly tile: HudTile;
  /** Screen position of the entry tile's top-left, set by the HUD's right column. */
  readonly place = { x: 326, y: 0 };
  private readonly introFinger: TutorialFinger;
  private readonly input: HudInput;
  private readonly page: ManagerPage;
  private readonly detail: ManagerDetail;
  private readonly stations: StationManagers;
  private revision = -1;
  private runRevision = -1;
  private currentLevel?: GameSession['run'];
  private plaza?: GameSession['world']['plaza'];
  private layout = '';
  private height = 1;

  constructor(private readonly game: GameSession, kit: HudKit, topbar: TopBar, fx: HudEffects,
    icons: ReadonlyMap<string, Texture>, openCashOffers: () => void, openGemShop: () => void) {
    this.input = new HudInput(this.entry);
    this.stations = new StationManagers(game);
    this.detail = new ManagerDetail(game, kit, fx, openGemShop);
    this.page = new ManagerPage(game, kit, topbar, icons, (manager, source) =>
      this.detail.open(manager, icons.get(manager.id), source), openCashOffers);
    // HUD tile "Managers": a plain tile with the people icon and the "!" alert when a manager can level up.
    this.tile = new HudTile(kit, 'plain', { alias: 'people', extent: 32, tint: ink });
    this.entry.addChild(this.tile.root);
    this.introFinger = this.entry.addChild(new TutorialFinger(kit));
    this.entries.addChild(this.entry);
    this.root.addChild(this.page.root, this.detail.dialog.root, this.detail.offer.dialog.root);
    this.entry.visible = false;
  }

  /** Whether the entry tile shows in the right column. */
  get entryShown() { return this.game.managersUnlocked; }

  get pageOpen() { return this.page.root.visible; }
  get open() { return this.page.root.visible || this.detail.dialog.root.visible; }
  returnToVenue() {
    this.detail.offer.dialog.closeImmediately();
    this.detail.dialog.closeImmediately();
    this.page.close();
  }
  inspect(manager: ManagerDef, source: Container, layer: Container) {
    this.detail.open(manager, this.page.icons.get(manager.id), source, layer);
    return this.detail;
  }
  openRoster() {
    this.page.open();
    try {
      if (this.game.inventory.beginManagerIntroduction())
        this.detail.open(managerDef(firstManagerId), this.page.icons.get(firstManagerId));
    } catch (error) { console.error('Manager tutorial could not be saved', error); }
  }
  fieldAt(x: number, y: number) { return this.entries.interactiveChildren && this.entry.visible ? this.stations.at(x, y, this.height)?.id : undefined; }
  openField(id: string) {
    if (!this.entries.interactiveChildren || !this.entry.visible) return;
    this.detail.open(managerDef(id), this.page.icons.get(id));
  }
  beforeRender(renderer: WebGPURenderer, dt: number) {
    this.stations.place();
    this.detail.portrait.render(renderer, dt);
  }

  update(dt: number, height: number, scale: number, top: number, bottom: number, blocked: boolean) {
    this.height = height;
    const game = this.game;
    if (this.revision !== game.upgradeRevision || this.runRevision !== game.run.revision || this.currentLevel !== game.run || this.plaza !== game.world.plaza) {
      this.plaza = game.world.plaza;
      this.revision = game.upgradeRevision;
      this.runRevision = game.run.revision;
      this.currentLevel = game.run;
      this.tile.setCorner(game.managersUnlocked && managerRoster.some(m => game.managerCard(m.id).canUpgrade) && 'action');
      this.stations.refresh();
    }
    const unlocked = game.managersUnlocked;
    this.entries.interactiveChildren = !blocked && !this.open && !game.drainingLevel;
    if (unlocked && !!game.data.managerIntroPending) this.introFinger.pointAt(16, 22, dt);
    else this.introFinger.visible = false;
    const { x, y } = this.place;
    const key = [localeRevision(), scale, x, y, unlocked].join('/');
    if (this.layout !== key) {
      this.layout = key;
      this.entry.visible = unlocked;
      this.entry.position.set(x, y);
      this.input.begin(scale);
      if (unlocked) this.input.set('managers', { x: 0, y: 0, width: tileSize, height: tileSize }, {
        label: t('Managers'), activate: () => this.openRoster(),
        press: down => { this.tile.root.y = down ? 2 : 0; } });
      this.input.end();
    }
    this.page.update(dt, height, scale, top, bottom);
    this.detail.update(dt, height, top, bottom);
  }

  destroy() { this.stations.destroy(); this.detail.destroy(); this.page.destroy(); this.input.destroy(); }
}
