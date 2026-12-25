import { Container, type Sprite } from 'pixi.js';
import type { Cue } from '../../audio/CueCatalog';
import { playSound } from '../../audio/GameSound';
import type { RescueContext } from '../../game/minigame/RescueContext';
import { RescueDemoScene } from '../../game/minigame/RescueDemoScene';
import { RescueVipDemo, vipBeats, vipDemoStage } from '../../game/minigame/RescueVipDemo';
import type { SceneSettings } from '../../game/settings';
import { t } from '../../localization';
import { ink, type HudKit } from '../HudKit';
import { RescueLessonDialog } from './RescueLessonDialog';
import { RescueVipBadge } from './RescueVipBadge';

const fraction = (time: number, start: number, duration: number) => Math.max(0, Math.min(1, (time - start) / duration));
const backOut = (t: number) => 1 + 2.70158 * (t - 1) ** 3 + 1.70158 * (t - 1) ** 2;
/** People 0 and 1 wear red hats and carry five gems, 2 and 3 carry one. */
const people = [0, 1, 2, 3], vipGems = 5;
const safeAt = (person: number) => vipBeats.safe[person] ?? vipBeats.othersSafe;
const stagger = .055, flight = .42;

interface Burst { at: number; person: number; count: number; reach: number; life: number }
/** Sparkles on both hat landings and on the rescue that came in time. */
const bursts: readonly Burst[] = [
  { at: vipBeats.hats[0], person: 0, count: 7, reach: 34, life: .5 },
  { at: vipBeats.hats[1], person: 1, count: 7, reach: 34, life: .5 },
  { at: vipBeats.safe[0] + .3, person: 0, count: 12, reach: 52, life: .75 },
];

/** Sounds in story order. */
const cues: readonly (readonly [number, Cue])[] = [
  [vipBeats.hats[0], 'short'], [vipBeats.hats[1], 'short'], [vipBeats.gems, 'gemCollect'],
  [vipBeats.exits, 'slotReady'],
  [vipBeats.safe[0], 'gemCollect'], [vipBeats.safe[0] + .3, 'upgrade'],
  [vipBeats.safe[1] + .1, 'short'], [vipBeats.finale, 'finish'],
];

/** Shown on the first VIP level: red hats, their own exit, and gems that run out while they wait. */
export class VipIntroDialog extends RescueLessonDialog<RescueVipDemo> {
  private readonly badge: RescueVipBadge;
  private readonly gems: Sprite[][];
  private readonly tags: { root: Container; gem: Sprite; amount: ReturnType<HudKit['label']> }[];
  private readonly sparks: Sprite[][];
  private readonly rays: Sprite;
  private readonly finger: Sprite;
  private readonly gemScale: number;
  private readonly fingerScale: number;
  private readonly raysScale: number;
  private moment = 0;

  constructor(kit: HudKit, world: RescueContext, settings: SceneSettings, viewed: () => void) {
    super(kit, 'VIP introduction', new RescueDemoScene(world, settings, new RescueVipDemo(), vipDemoStage, { interval: 0, feather: 26 }), viewed);
    this.rays = kit.icon(this.movie, 'gem-glow', 0, 0, 120, 0xffffff);
    this.raysScale = this.rays.scale.x;
    this.sparks = bursts.map(burst => Array.from({ length: burst.count }, () => kit.icon(this.movie, 'offer-sparkle', 0, 0, 16, 0xffffff)));
    this.gems = people.map(person => Array.from({ length: person < 2 ? vipGems : 1 }, () => kit.icon(this.movie, 'gem', 0, 0, 17, 0xffffff)));
    this.gemScale = this.gems[0][0].scale.x;
    this.tags = people.map(() => {
      const root = this.movie.addChild(new Container({ visible: false }));
      kit.pill(root, -25, -14, 50, 28);
      const gem = kit.icon(root, 'gem', 9, 0, 20, 0xffffff);
      return { root, gem, amount: kit.label(root, '', -11, 0, 20, ink, 'black', .5) };
    });
    this.finger = kit.icon(this.movie, 'tutorial-finger', 0, 0, 40, 0xffffff);
    this.finger.anchor.set(.12, .06);
    this.fingerScale = this.finger.scale.x;
    this.badge = new RescueVipBadge(kit, this.movie);
    this.badge.layout(32, 52, 2);
  }

  protected override restart() { this.moment = 0; this.badge.clear(); this.animate(); }
  protected titleText() { return t('Save VIPs first'); }
  protected copyText() {
    const { moment, complete } = this.scene.demo;
    return complete || moment >= vipBeats.finale ? t('Red hats leave by the VIP exit. Save them sooner for more gems.')
      : moment >= vipBeats.losses[0] - .3 ? t('Their gems run out while they wait.')
        : moment >= vipBeats.exits && moment < vipBeats.losses[0] ? t('VIPs wait inside until the door faces the VIP exit.')
          : moment >= vipBeats.hats[0] && moment < vipBeats.exits ? t('Red hats are VIPs. They carry the most gems.') : '';
  }

  protected animate() {
    const { demo } = this.scene, now = demo.moment, dt = Math.max(0, now - this.moment);
    let cue: Cue | undefined;
    for (const [at, sound] of cues) if (at > this.moment && at <= now) cue = sound;
    if (cue) playSound(cue);
    this.moment = now;

    const arrive = fraction(now, vipBeats.gems, .3), leave = fraction(now, vipBeats.safe[1], .25);
    const badge = this.badge.root;
    badge.visible = arrive > 0 && leave < 1;
    if (badge.visible) {
      this.badge.show(dt, String(demo.reward.amount), demo.reward.fill);
      const lost = vipBeats.losses.find(at => now >= at && now < at + .35), age = lost === undefined ? 1 : (now - lost) / .35;
      badge.x = 32 + 5 * (1 - age) * Math.sin(age * 20);
      badge.scale.set(Math.max(.001, backOut(arrive) * (1 - leave * leave)));
    }

    this.rays.visible = false;
    for (const person of people) this.poseGems(person, now);
    bursts.forEach((burst, i) => this.poseBurst(burst, this.sparks[i], now));

    const { finger } = demo;
    this.finger.visible = finger.shown > 0;
    if (this.finger.visible) {
      const point = { x: 0, z: 0 };
      demo.fingerPoint(point);
      this.scene.project(point.x, .9, point.z, this.anchor);
      this.finger.position.set(this.anchor.x, this.anchor.y + 14 * (1 - finger.shown));
      this.finger.alpha = finger.shown;
      this.finger.scale.set(this.fingerScale * (finger.pressed ? .88 : 1));
    }
  }

  /** Gems fan out over their owner, fall away while they wait, and count into a total at the exit. */
  private poseGems(person: number, now: number) {
    const { demo } = this.scene, all = this.gems[person], tag = this.tags[person], safe = safeAt(person);
    const total = person < 2 ? demo.gems(person) : 1;
    this.scene.projectPerson(person, this.anchor);
    // The camera moves on from the ordinary people; their gems leave with the picture's edge.
    const inside = fraction(this.anchor.x, 12, 24);
    // Hats stand above the head, so their gems start higher.
    const { x } = this.anchor, y = Math.max(18, this.anchor.y - (person < 2 ? 20 : 8) * demo.camera.zoom ** .5);
    const tagY = y - 14, size = Math.min(1.15, .62 + .28 * demo.camera.zoom);
    let landed = 0, lastLanding = 0;
    all.forEach((gem, k) => {
      const grow = fraction(now, vipBeats.gems + k * .06 + (person % 2) * .08, .3);
      const slot = k - (all.length - 1) / 2;
      const homeX = x + slot * 11 * size, homeY = y - 4 + slot * slot * 2 * size + 1.2 * Math.sin(now * 4 + k);
      gem.rotation = slot * .13; gem.alpha = inside;
      gem.visible = grow > 0;
      let scale = backOut(grow) * size;
      gem.position.set(homeX, homeY + 14 * (1 - grow));
      const lostAt = person === 1 && k >= vipGems - vipBeats.losses.length ? vipBeats.losses[vipGems - 1 - k] : Infinity;
      if (now >= lostAt) {
        // Popped off its owner: up, over and down on an arc.
        const age = fraction(now, lostAt, .7), pull = age * .7;
        gem.visible = age < 1;
        gem.position.set(homeX + 62 * pull, homeY - 78 * pull + 190 * pull * pull);
        gem.rotation += age * 5; gem.alpha = 1 - fraction(age, .6, .4);
        scale *= 1 + .5 * Math.sin(Math.PI * Math.min(1, age * 2)) - .35 * age;
      } else if (now >= safe) {
        const start = safe + .06 + k * stagger, go = fraction(now, start, flight), end = start + flight;
        if (go >= 1) { gem.visible = false; landed++; lastLanding = Math.max(lastLanding, end); } else {
          // Burst outward first, then gather into the total.
          const out = Math.sin(Math.PI * go), along = go * go;
          gem.position.set(homeX + (x - homeX) * along + (slot * 13 || 10) * out, homeY + (tagY - homeY) * along - 24 * out);
          gem.rotation += go * 3;
          scale *= 1 + .25 * out;
        }
      }
      gem.scale.set(this.gemScale * scale);
    });
    const root = tag.root, vip = person < 2, gone = vip ? 0 : fraction(now, safe + 1.25, .25);
    // Someone saved too late still gets a total: nothing.
    const empty = total === 0;
    if (empty) lastLanding = safe + .1;
    root.visible = (landed > 0 || empty && now >= lastLanding) && gone < 1;
    if (!root.visible) return;
    tag.gem.alpha = empty ? .35 : 1;
    const label = String(landed);
    if (tag.amount.text !== label) tag.amount.text = label;
    const pop = 1 + .28 * (1 - fraction(now, lastLanding, .25));
    // The last picture compares the two: the quick rescue stands larger, in front of a glow.
    const finale = vip ? fraction(now, vipBeats.finale + person * .12, .35) : 0;
    const rest = vip ? total === vipGems ? 1.1 + .4 * backOut(finale) * +(finale > 0) : 1 - .08 * finale : .85;
    root.position.set(x + (vip ? (person ? 9 : -9) * finale : 0), tagY - 7 * (rest - 1) - 8 * gone);
    root.scale.set(rest * pop); root.alpha = Math.min(1 - gone, inside);
    if (person === 0) {
      const glow = Math.max(1 - fraction(now, lastLanding, 1.1), finale);
      this.rays.visible = glow > 0;
      this.rays.position.copyFrom(root.position);
      this.rays.alpha = glow; this.rays.rotation = now * .5;
      this.rays.scale.set(this.raysScale * (.7 + .3 * glow));
    }
  }

  private poseBurst(burst: Burst, sparks: Sprite[], now: number) {
    const age = fraction(now, burst.at, burst.life), shown = age > 0 && age < 1;
    if (shown) this.scene.projectPerson(burst.person, this.anchor);
    sparks.forEach((spark, i) => {
      spark.visible = shown;
      if (!shown) return;
      const angle = -Math.PI / 2 + (i / sparks.length - .5 + .5 / sparks.length) * Math.PI * 1.7;
      const reach = burst.reach * (1 - (1 - age) ** 3) * (i % 2 ? 1 : .72);
      spark.position.set(this.anchor.x + Math.cos(angle) * reach, this.anchor.y - 14 + Math.sin(angle) * reach * .8 + 16 * age * age);
      spark.rotation = age * (i % 2 ? 2 : -2);
      // Sparks pop outward, then shrink away instead of fading as a block.
      spark.scale.set(Math.min(1, age * 7) * (1 - age ** 3) * (i % 3 ? .3 : .42));
    });
  }
}
