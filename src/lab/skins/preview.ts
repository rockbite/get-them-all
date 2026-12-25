import { bakeBridge } from '../../../tools/lte/flood/BridgeQuay';
import { attachCameraGestures } from '../../engine/CameraGestures';
import { GameView } from '../../engine/GameView';
import preferred from '../../game/preferred.json';
import { readSettings } from '../../game/settings';
import { stationLayout } from '../../game/stations/StationLayout';
import { skinSceneSettings } from '../../lte/content/eventVenue';
import { readSkin } from '../../lte/content/readSkin';
import type { SkinDoc } from '../../lte/content/types';
import type { Flavour } from './flavour';

export class FlavourPreview {
  private readonly base = readSettings(preferred);
  readonly view: GameView;
  private stopGestures?: () => void;
  skin!: SkinDoc;

  constructor(host: HTMLElement) { this.view = new GameView(host, this.base); }

  async init() {
    await this.view.init();
    this.stopGestures = attachCameraGestures(this.view.renderer.domElement, this.view.world, 'lab');
    this.view.start();
  }

  async load(ref: Flavour['skin']) {
    const path = '/backend/lte/skins/' + ref.id + '/' + ref.version + '/';
    const response = await fetch(path + 'skin.json');
    if (!response.ok) throw Error('Could not open the source event skin.');
    this.skin = readSkin(await response.json());
    this.showVenue(0);
    return path + this.skin.assets.header.file;
  }

  showVenue(index: number) {
    const venue = this.skin.venues[index];
    const layout = stationLayout({
      id: this.skin.id, layoutId: venue.layoutId, sceneLayout: venue.presentation?.layout,
      stations: venue.stationIds.map(id => ({ id })),
    });
    this.view.world.previewLayout(layout);
    const quay = layout.places[0]?.ground;
    if (quay?.spec.terraced) this.view.world.setHarborSurface(bakeBridge(quay,layout.places));
  }

  get original() { return skinSceneSettings(this.base, this.skin); }

  paint(colours: Flavour['scene']) { this.view.world.apply({ ...this.original, ...colours }); }

  destroy() { this.stopGestures?.(); this.view.destroy(); }
}
