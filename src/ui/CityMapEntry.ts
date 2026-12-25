import { Container } from 'pixi.js';
import { localeRevision, t } from '../localization';
import { cityName, type CampaignStop } from './CityMapDialog';
import { HudInput } from './HudInput';
import type { HudKit } from './HudKit';
import { HudTile, tileSize } from './hud/HudTile';

const hold = .24, swap = .37, peak = .53, settle = .76;

function ease(age: number, from: number, to: number) {
  const t = Math.min(1, Math.max(0, (age - from) / (to - from)));
  return t * t * (3 - 2 * t);
}

/**
 * HUD tile "Map": the round tile with the map icon and only the blue Level pill. The map button never shows
 * the city name (Figma "Round map entry · level only, no name").
 */
export class CityMapEntry {
  readonly root = new Container({ label: 'City map entry' });
  private readonly tile: HudTile;
  private readonly input = new HudInput(this.root);
  private readonly reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  private readonly iconMotion = new Container();
  private cityLabel = '';
  private shown: CampaignStop;
  private age = settle;
  private changingCity = false;
  private language = -1;

  constructor(kit: HudKit, private current: CampaignStop, open: (source: Container) => void) {
    this.shown = current;
    const tile = this.tile = new HudTile(kit, 'round');
    this.root.addChild(tile.root);
    // Figma: the map icon is 36.9 wide at (6.5, 3.7).
    tile.artLayer().addChild(this.iconMotion);
    this.iconMotion.position.set(25, 22);
    kit.icon(this.iconMotion, 'map-destination', 0, 0, 37, 0xffffff);
    this.input.begin();
    this.input.set('city-map', { x: 0, y: 0, width: tileSize, height: tileSize }, {
      label: t('City map'), press: down => { tile.root.y = down ? 2 : 0; }, activate: open,
    });
    this.input.end();
    this.refreshCaption();
  }

  setCurrent(next: CampaignStop) {
    if (next.absoluteLevel === this.current.absoluteLevel) return;
    // A returning player starts at their saved stop. Play this cue only on forward travel.
    this.show(this.current);
    const advancing = this.current.absoluteLevel >= 2 && next.absoluteLevel > this.current.absoluteLevel;
    this.changingCity = next.city !== this.current.city;
    this.current = next;
    this.age = advancing && !this.reduced.matches ? 0 : settle;
    if (this.age === settle) this.show(next);
    this.pose();
  }

  private show(stop: CampaignStop) {
    this.shown = stop;
    this.refreshCaption();
  }

  private refreshCaption() {
    this.language = localeRevision();
    this.tile.setInner({ kind: 'level', text: t('Lv. {level}', { level: this.shown.levelNumber }) });
    // The city's name stays in the accessible label only.
    this.cityLabel = cityName(this.shown);
    this.input.describe('city-map', [t('City map'), this.cityLabel, t('LEVEL {level}', { level: this.shown.levelNumber })].join(' · '));
  }

  private pose() {
    // Anticipate with a small contraction, change at the quietest point, then settle once.
    const anticipation = ease(this.age, hold, swap);
    const rise = ease(this.age, swap, peak);
    const rest = ease(this.age, peak, settle);
    const scale = 1 - .20 * anticipation + .39 * rise - .19 * rest;
    this.iconMotion.scale.set(this.changingCity ? 1 - .13 * anticipation + .20 * rise - .07 * rest : scale * .5 + .5);
    this.iconMotion.alpha = this.changingCity ? 1 - .57 * (anticipation - rise) : 1 - .21 * (anticipation - rise);
  }

  update(x: number, y: number, enabled: boolean, dt: number) {
    this.root.position.set(x, y);
    this.root.interactiveChildren = enabled;
    if (this.language !== localeRevision()) this.refreshCaption();
    if (this.age === settle) return;
    this.age = this.reduced.matches ? settle : Math.min(settle, this.age + dt);
    if (this.age >= swap && this.shown !== this.current) this.show(this.current);
    this.pose();
  }

  get bottom() { return this.root.y + tileSize; }
  destroy() { this.input.destroy(); }
}
