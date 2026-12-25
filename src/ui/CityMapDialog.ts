import { BigNumber } from '../game-data/BigNumber';
import { WorldPopulationFormat } from './WorldPopulationFormat';
import { inlineX, rightToLeft } from '../localization/direction';
import { localeRevision, t, tContent } from '../localization';
import { Container } from 'pixi.js';
import type { GameSession } from '#rules/GameSession';
import { drawCityRoute, mapX, mapY } from './CityRouteArt';
import { levels } from '#rules/economy/Balance';
import cities from '../game/data/city-itinerary.json';
import { HudDialog } from './HudDialog';
import { HudKit, ink, muted } from './HudKit';

const populationHeight = 41;
const width = 340, rowsY = 274 + populationHeight, rowHeight = 29;
const footerY = rowsY + levels.length * rowHeight + 4;
const height = footerY + 52;
// Figma city map: orange current stop, green cleared stops, tan upcoming markers.
const active = 0xfe790d, finished = 0x3e7d5b, upcoming = 0xe0cbbc, highlight = 0xfbe7cf, divider = 0xdecab6;
export type CampaignStop = ReturnType<GameSession['cityPosition']>;

export function cityName(stop: CampaignStop) { return tContent(cities[stop.city - 1].name); }
export function stopName(stop: CampaignStop) { return tContent(cities[stop.city - 1].stops[stop.levelNumber - 1]); }
export function cityLabel(stop: CampaignStop) { return t('City {number} · {name}', { number: stop.displayedCity, name: cityName(stop) }); }

/** Viewing a city only moves the map marker. The paid level transition owns travel. */
export class CityMapDialog {
  private readonly dialog: HudDialog;
  private populationLabel?: ReturnType<HudKit['label']>;
  private populationFormat?: WorldPopulationFormat;
  private readonly shownPassages = new BigNumber();
  private refreshIn = 0;
  private location = 0;
  private languageRevision = -1;
  get root() { return this.dialog.root; }

  constructor(private readonly kit: HudKit,
    private current: CampaignStop, private readonly cityAt: (location: number) => CampaignStop,
    private readonly passages: () => BigNumber) {
    this.dialog = new HudDialog(kit, t('City map'), .52, () => this.dialog.close());
  }

  setCurrent(stop: CampaignStop) {
    this.current = stop;
    if (this.dialog.modal.open) {
      this.location = stop.displayedCity - 1;
      this.draw();
    }
  }

  open(source?: Container) {
    if (this.dialog.modal.open) return;
    this.location = this.current.displayedCity - 1;
    this.draw();
    this.dialog.open(source);
    this.dialog.input.focus('close');
  }

  private draw() {
    const { face, input } = this.dialog, { kit, current } = this;
    const selected = this.cityAt(this.location), next = this.cityAt(this.location + 1);
    const here = selected.displayedCity === current.displayedCity;
    for (const child of face.removeChildren()) child.destroy({ children: true });
    input.begin();
    if (this.languageRevision !== localeRevision()) this.populationFormat = new WorldPopulationFormat();
    this.languageRevision = localeRevision();
    this.root.label = t('City map');
    kit.dialogPanel(face, 0, width, height, this.root.label);
    this.dialog.closeButton(inlineX(width, width - 34), 33, t('Close city map'), () => this.dialog.close());
    const caption = kit.label(face, t('Through your door · World population of 8 billion'), width / 2, 79, 12, muted, true, .5);
    caption.scale.set(Math.min(1, (width - 46) / Math.max(1, caption.width)));
    this.populationLabel = kit.label(face, '', width / 2, 98, 17, ink, true, .5);
    this.refreshPopulation(true);

    const city = cities[selected.city - 1];
    const mapLeft = 23, mapTop = 72 + populationHeight, mapWidth = 294, mapHeight = 120;
    kit.panel(face, 'well', mapLeft - 2, mapTop - 2, mapWidth + 4, mapHeight + 4).tint = divider;
    kit.icon(face, 'city-map-world', mapLeft + mapWidth / 2, mapTop + mapHeight / 2, mapWidth, 0xffffff);
    drawCityRoute(face, kit, mapLeft, mapTop, selected.first);
    const pinX = mapLeft + mapX(city.lon), pinY = mapTop + mapY(city.lat);
    kit.icon(face, 'city-map-pin', pinX, pinY, 16, 0xffffff);

    kit.label(face, t('CITY {city}   ·   MAP {map}   ·   {index} OF {total}', { city: selected.displayedCity, map: selected.mapPass, index: selected.mapCity, total: cities.length }),
      width / 2, 214 + populationHeight, 11, muted, true, .5);
    kit.label(face, cityName(selected), width / 2, 237 + populationHeight, 25, ink, true, .5);
    for (const direction of [-1, 1]) {
      const cx = inlineX(width, direction < 0 ? 45 : width - 45), cy = 229 + populationHeight;
      const disabled = direction < 0 && this.location === 0;
      // Figma's round icon button; the unavailable direction fades to half opacity.
      const button = face.addChild(new Container());
      kit.pill(button, cx - 17, cy - 17, 34, 34);
      const icon = kit.icon(button, 'arrow-right', cx + 1, cy, 24, ink);
      if ((direction < 0) !== rightToLeft()) { icon.rotation = Math.PI; icon.x = cx - 1; }
      button.alpha = disabled ? .5 : 1;
      if (disabled) continue;
      const press = (down: boolean) => { button.y = down ? 2 : 0; button.tint = down ? 0xe4e0dc : 0xffffff; };
      const target = this.cityAt(this.location + direction);
      input.set(direction < 0 ? 'previous-city' : 'next-city', { x: cx - 24, y: cy - 22, width: 48, height: 44 }, {
        label: t('View {city}', { city: cityLabel(target) }), press,
        activate: () => { this.location += direction; this.draw(); },
      });
    }

    const lineX = inlineX(width, 42);
    for (let index = 0; index < levels.length; index++) {
      const number = index + 1, rowY = rowsY + index * rowHeight;
      const playing = here && number === current.levelNumber;
      const cleared = selected.displayedCity < current.displayedCity || (here && number < current.levelNumber);
      if (playing) kit.panel(face, 'well', 22, rowY - 13, width - 44, 26).tint = highlight;
      kit.icon(face, 'city-map-stop', lineX, rowY, 16, playing ? active : cleared ? finished : upcoming);
      kit.label(face, String(number), lineX, rowY, 11, playing || cleared ? 0xffffff : muted, true, .5);
      const name = kit.label(face, tContent(city.stops[index]), inlineX(width, 65), rowY, playing ? 15 : 14, playing ? active : ink, true, rightToLeft() ? 1 : 0);
      const status = playing ? t('Here now') : index === 0 && !here ? t(cleared ? 'City cleared' : 'Upcoming') : '';
      const detail = status && kit.label(face, status, inlineX(width, width - 33), rowY, playing ? 12 : 11, playing ? active : muted, true, rightToLeft() ? 0 : 1);
      const space = width - 33 - 65 - (detail ? detail.width + 7 : 0);
      name.scale.set(Math.min(1, space / name.width));
    }
    kit.rule(face, 21, footerY - 7, width - 42, 1, divider);
    const nextLabel = kit.label(face, t('NEXT CITY'), inlineX(width, 25), footerY + 16, 11, muted, true, rightToLeft() ? 1 : 0);
    const nextName = kit.label(face, cityLabel(next), inlineX(width, width - 25), footerY + 16, 15, ink, true, rightToLeft() ? 0 : 1);
    nextName.scale.set(Math.min(1, (width - 50 - nextLabel.width - 8) / nextName.width));
    input.end();
  }

  private refreshPopulation(force = false) {
    this.refreshIn = .25;
    const count = this.passages();
    if (!force && !this.shownPassages.lessThen(count)) return;
    this.shownPassages.set(count);
    const label = this.populationLabel!;
    label.text = this.populationFormat!.row(count);
    label.scale.set(Math.min(1, (width - 46) / Math.max(1, label.getLocalBounds().width)));
  }

  update(dt: number, viewHeight: number, top: number, bottom: number) {
    if (this.dialog.modal.open) {
      if (this.languageRevision !== localeRevision()) this.draw();
      else if ((this.refreshIn -= dt) <= 0) this.refreshPopulation();
    }
    this.dialog.layout(width, height, viewHeight, top, bottom);
    this.dialog.update(dt);
  }

  destroy() { this.dialog.destroy(); }
}
