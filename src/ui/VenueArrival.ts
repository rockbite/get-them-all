import { Container } from 'pixi.js';
import type { GameSession } from '#rules/GameSession';
import { beat, venueSwap, venueTravelDuration } from '../game/VenueTravel';
import { cityName, stopName } from './CityMapDialog';
import { t } from '../localization';
import type { GameLabel } from './GameLabel';
import { HudModal } from './HudModal';
import { ink, type HudKit } from './HudKit';

const titleDuration = 1.2;
const arrivalDuration = venueTravelDuration + titleDuration;

/** The destination and world share one clock, including the frame that installs the next venue. */
export class VenueArrival {
  readonly root = new Container();
  private readonly modal = new HudModal(this.root, () => {}, 'fullscreen');
  private readonly title = this.root.addChild(new Container({ eventMode: 'none' }));
  private readonly headline;
  private readonly subtitle;
  private readonly reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  private still = false;
  private time = 0;
  private entered = false;

  constructor(kit: HudKit, private readonly game: GameSession, private readonly hud: Container) {
    this.headline = kit.label(this.title, '', 0, 0, 46, ink, true, .5);
    this.subtitle = kit.label(this.title, '', 0, 0, 23, 0x885232, false, .5);
    this.root.visible = false;
  }

  get active() { return this.modal.open; }

  open() {
    if (this.active || !this.game.levelFinished) return;
    const destination = this.game.cityPosition(); // The finish claim already saved the destination.
    this.headline.text = stopName(destination);
    this.subtitle.text = t('{city} evacuation', { city: cityName(destination) });
    const width = 342;
    this.headline.scale.set(Math.min(1, width / Math.max(1, this.headline.getLocalBounds().width)));
    this.subtitle.scale.set(Math.min(this.headline.scale.x * 1.3, 1, width / Math.max(1, this.subtitle.getLocalBounds().width)));
    this.headline.y = -(this.subtitle.height + 6) / 2;
    this.subtitle.y = (this.headline.height + 6) / 2;
    this.still = this.reduced.matches;
    this.time = 0;
    this.entered = false;
    this.root.visible = true;
    this.title.visible = false;
    this.modal.showModal(false);
  }

  update(dt: number, height: number, top: number) {
    if (!this.active) return;
    this.time = Math.min(arrivalDuration, this.time + dt);
    const titleAge = this.time - venueSwap;
    const showingTitle = titleAge >= 0 && titleAge < titleDuration;
    // Hold the scene clock at its empty pose while the destination has the screen.
    const sceneTime = titleAge < 0 ? this.time : Math.max(venueSwap, this.time - titleDuration);
    const swapping = !this.entered && titleAge >= 0;
    if (swapping) {
      this.entered = true;
      this.game.continueToNextLevel();
    }
    if (!showingTitle || swapping) {
      const pose = this.still && !showingTitle ? (this.entered ? venueTravelDuration : 0) : sceneTime;
      this.game.world.poseVenueTravel(pose);
    }
    // The world renders before the HUD. Give the empty pose one frame to reach the screen.
    this.title.visible = showingTitle && !swapping;
    if (showingTitle) {
      this.title.position.set(195, top + Math.max(62, (height - top) * .34));
      this.poseLine(this.headline, titleAge, 0);
      this.poseLine(this.subtitle, titleAge, .075);
    }
    this.hud.alpha = this.entered ? beat(sceneTime, 1.31, venueTravelDuration) : 1;
    if (this.time === arrivalDuration) {
      this.root.visible = false;
      this.modal.close(false);
      this.game.onInterstitialTrigger?.('levelFinished');
    }
  }

  private poseLine(line: GameLabel, age: number, delay: number) {
    const reveal = beat(age, delay, delay + .18);
    const leave = beat(age, titleDuration - .24 + delay * .5, titleDuration - .05 + delay * .5);
    line.alpha = reveal * (1 - leave);
    line.pivot.y = this.still ? 0 : -10 * (1 - reveal) + 7 * leave;
  }

  destroy() {
    if (this.active) this.game.world.poseVenueTravel(venueTravelDuration);
    this.modal.destroy();
  }
}
