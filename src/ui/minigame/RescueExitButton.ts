import { Container, Point } from 'pixi.js';
import { playResourceSound } from '../../audio/ResourceSound';
import type { RescuePuzzle } from '../../game/minigame/RescuePuzzle';
import type { RescueScene } from '../../game/minigame/RescueScene';
import { localeRevision, t } from '../../localization';
import { HudKit, ink, placeInline } from '../HudKit';
import { HudInput } from '../HudInput';
import { RewardFlight } from '../rewards/RewardFlight';

/** A shared reward/exit card and one pooled gem flight per survivor. */
export class RescueExitButton {
  readonly root = new Container({ label: 'Rescue exit and gems' });
  private readonly card = this.root.addChild(new Container({ label: 'Rescue exit card' }));
  private readonly button = this.card.addChild(new Container());
  private readonly content = this.button.addChild(new Container({ eventMode: 'none' }));
  private readonly reward = this.card.addChild(new Container({ eventMode: 'none' }));
  private readonly flightsRoot = this.root.addChild(new Container({ eventMode: 'none' }));
  private readonly input = new HudInput(this.button);
  private readonly plate;
  private readonly title;
  private readonly count;
  private readonly gem;
  private readonly flights: RewardFlight[];
  private readonly seen: Uint8Array;
  private readonly point = new Point();
  private readonly zero = new Point();
  private readonly reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  private readonly gemScale: number;
  private readonly flightScale: number;
  private readonly region = { x: 0, y: 0, width: 240, height: 50 };
  private readonly controls;
  private saved = -1;
  private total = -1;
  private language = -1;
  private pulse = 0;

  constructor(kit: HudKit, capacity: number, exit: () => void) {
    const background = kit.panel(this.card, 'panel', 0, 0, 340, 140);
    background.scale.set(.8);
    background.eventMode = 'none';
    this.card.setChildIndex(background, 0);
    this.button.position.set(16, 48);
    this.reward.position.set(136, 24);
    this.plate = kit.clay(this.button, 'blue', 0, 0, 240, 50);
    this.button.setChildIndex(this.plate, 0);
    this.title = kit.label(this.content, '', 120, 23, 26, ink, true, .5);
    this.gem = kit.icon(this.reward, 'gem', 0, 0, 27, 0xffffff);
    this.count = kit.label(this.reward, '', 0, 0, 20, ink, true);
    this.gemScale = this.gem.scale.x;
    this.flights = Array.from({ length: capacity }, () => new RewardFlight(kit.icon(this.flightsRoot, 'gem', 0, 0, 24, 0xffffff)));
    this.flightScale = this.flights[0].sprite.scale.x;
    this.seen = new Uint8Array(capacity);
    this.controls = { label: '', activate: exit, press: (down: boolean) => {
      this.content.y = down ? 2 : 0;
      this.plate.y = down ? 2 : 0;
      this.plate.tint = down ? 0xe4e0dc : 0xffffff;
    } };
  }

  get flying() {
    for (const flight of this.flights) if (flight.active) return true;
    return false;
  }

  layout(y: number) {
    this.card.position.set(59, y - 48);
  }

  clear() {
    for (const flight of this.flights) flight.clear();
    this.seen.fill(0);
    this.saved = -1;
    this.pulse = 0;
    this.gem.scale.set(this.gemScale);
  }

  refresh(puzzle: RescuePuzzle) {
    const language = localeRevision();
    if (this.saved === puzzle.rescued && this.total === puzzle.survivors.length && this.language === language) return;
    this.saved = puzzle.rescued; this.total = puzzle.survivors.length; this.language = language;
    this.title.text = t('Exit');
    this.count.text = t('{saved}/{total}', { saved: this.saved, total: this.total });
    this.title.scale.set(1);
    this.title.scale.set(Math.min(1, 216 / Math.max(1, this.title.width)));
    this.reward.scale.set(1);
    this.gem.scale.set(this.gemScale);
    const width = placeInline([this.gem, this.count], 0, 0, 10, .5);
    this.gem.x += this.gem.width / 2; this.gem.anchor.set(.5);
    this.reward.scale.set(Math.min(1, 216 / width));
    this.controls.label = t('Exit with {saved}/{total} gems', { saved: this.saved, total: this.total });
    this.input.begin(); this.input.set('rescue-exit', this.region, this.controls); this.input.end();
  }

  update(dt: number, puzzle: RescuePuzzle, scene: RescueScene) {
    this.refresh(puzzle);
    for (let i = 0; i < puzzle.survivors.length; i++) {
      const person = puzzle.survivors[i];
      if (person.state !== 'rescued' || this.seen[i]) continue;
      this.seen[i] = 1;
      if (this.reduced.matches) { playResourceSound('gems', 'collect'); this.pulse = 1; }
      else {
        scene.projectPerson(person.x, person.z, this.point);
        this.flights[i].start(this.point.x, this.point.y, 0, 1, this.flightScale, false, 0, 'gems');
      }
    }
    this.flightsRoot.toLocal(this.zero, this.gem, this.point);
    for (const flight of this.flights) if (flight.update(dt, this.point.x, this.point.y)) this.pulse = 1;
    this.pulse = Math.max(0, this.pulse - dt / .25);
    this.gem.scale.set(this.gemScale * (1 + .22 * this.pulse ** 2));
  }

  destroy() { this.clear(); this.input.destroy(); this.root.destroy({ children: true }); }
}
