import { Container, Graphics, Rectangle } from 'pixi.js';
import type { RewardedAds } from '../app/RewardedAds';
import { localeRevision, t } from '../localization';
import { rightToLeft } from '../localization/direction';
import type { RewardOffer } from './AdBreakDialog';
import { HudInput } from './HudInput';
import { cream, ink, type HudKit } from './HudKit';
import type { BoostSource } from './IncomeBoostButton';
import { rewardAction } from './RewardAction';
import { TutorialFinger } from './TutorialFinger';

// Figma's "2× Ring Earnings boost": a cream-orange pill (a 44-unit face over a 2-unit lip) with an orange
// "+N min" tag on its top edge and the reward method in the top corner. It floats five units above the tray.
const width = 102, height = 46;
const face = 44, gap = 5;
const meterSeconds = 60 * 60;

/** A four-point sparkle with an orange glow, as on Figma's ring badge. */
function sparkle(graphics: Graphics, x: number, y: number, radius: number) {
  const k = radius * .26;
  graphics.circle(x, y, radius * 1.5).fill({ color: 0xff7931, alpha: .3 });
  graphics.poly([x, y - radius, x + k, y - k, x + radius, y, x + k, y + k,
    x, y + radius, x - k, y + k, x - radius, y, x - k, y - k]).fill(0xffffff);
}

export class DockedBoostButton {
  readonly root = new Container({ label: 'docked-income-boost' });
  private readonly face = new Container();
  private readonly input: HudInput;
  private readonly fill = new Graphics();
  private paintedWidth = -1;
  private readonly rings = new Container();
  private readonly badge;
  private readonly title;
  private readonly tag = new Graphics();
  private readonly detail;
  private readonly clock = new Container();
  private readonly clockPlate = new Graphics();
  private readonly clockIcon;
  private readonly timer;
  private readonly finger: TutorialFinger;
  private activationProgress = 1;
  private icon = '';
  private seconds = -1;
  private multiplier = -1;
  private minutes = -1;
  private language = -1;

  constructor(private readonly source: BoostSource, private readonly kit: HudKit,
    private readonly ads: () => RewardedAds | undefined,
    private readonly open: (offer: RewardOffer, source?: Container) => void) {
    // The strip between the pill and the tray absorbs a missed tap.
    const gutter = this.root.addChild(new Container());
    gutter.eventMode = 'static';
    gutter.hitArea = new Rectangle(-width / 2, height / 2, width, gap);
    this.root.addChild(this.face);
    const top = -height / 2;
    this.face.addChild(new Graphics()
      .roundRect(-width / 2, top + 1, width, height, 10).fill({ color: 0x000000, alpha: .2 })
      .roundRect(-width / 2, top, width, height, 10).fill(0xd2641f)
      .roundRect(-width / 2, top, width, face, 10).fill(0xffeec8)
      .roundRect(-width / 2 + 2, top + 2, width - 4, 9, 8).fill({ color: 0xffffff, alpha: .4 }));
    this.face.addChild(this.fill);
    this.face.addChild(new Graphics().roundRect(-width / 2 + .75, top + .75, width - 1.5, face - 1.5, 9.25)
      .stroke({ color: 0xff962d, width: 1.5 }));
    this.face.addChild(this.rings);
    // The ring cluster is drawn 5% under its Figma size. It shrinks towards its right edge, beside the title,
    // and sits 1.5 units further in, so its left ring clears the face's orange border.
    const cluster = this.rings.addChild(new Container());
    cluster.position.set(-16 + 1.5, 0);
    cluster.pivot.set(-16, 0);
    cluster.scale.set(.95);
    cluster.addChild(new Graphics().circle(-33, 0, 15).fill({ color: 0xffffff, alpha: .3 }));
    kit.icon(cluster, 'ring', -39, -5, 22);
    kit.icon(cluster, 'ring', -30, 1, 28);
    const marks = cluster.addChild(new Graphics());
    sparkle(marks, -26, -12, 3.8);
    sparkle(marks, -38, 8, 1.9);
    this.title = kit.label(this.face, '', 14, -1, 13, ink, true, .5);
    this.title.style.align = 'center';
    this.title.style.wordWrap = true;
    this.title.style.wordWrapWidth = 58;
    this.title.style.lineHeight = 15;
    this.face.addChild(this.tag);
    this.detail = kit.label(this.face, '', 0, top - 1.5, 11, 0xffffff, true, .5);
    this.badge = kit.icon(this.face, 'boost-video', 42, top + 4, 24, 0xffffff);
    // While the boost runs, a dark timer chip sits on the pill's bottom edge.
    this.face.addChild(this.clock);
    this.clock.y = height / 2 - 2;
    this.clock.addChild(this.clockPlate);
    this.clockIcon = kit.icon(this.clock, 'clock', 0, 0, 10, cream);
    this.timer = kit.label(this.clock, '', 0, 0, 11, cream, true, .5);
    this.clock.visible = false;
    this.input = new HudInput(this.root);
    this.finger = this.root.addChild(new TutorialFinger(kit));
  }

  /** Trace the part of the rounded face to the left of the time boundary. No renderer mask pass. */
  private paintTime(seconds: number) {
    const inner = width - 3, radius = 8.5, top = -height / 2 + 1.5, bottom = -height / 2 + face - 1.5, left = -inner / 2;
    const extent = Math.round(inner * 2 * Math.min(1, seconds / meterSeconds)) / 2;
    if (this.paintedWidth === extent) return;
    this.paintedWidth = extent;
    this.fill.clear();
    if (!extent) return;
    const upper: number[] = [], lower: number[] = [];
    const edge = (x: number) => {
      const dx = Math.max(radius - x, x - (inner - radius), 0);
      const inset = radius - Math.sqrt(Math.max(0, radius * radius - dx * dx));
      upper.push(left + x, top + inset);
      lower.unshift(left + x, bottom - inset);
    };
    // Sample the two short arcs only. The middle of the face has straight edges.
    for (let x = 0; x < extent; x = x >= radius && x < inner - radius ? inner - radius : x + 1) edge(x);
    edge(extent);
    this.fill.poly([...upper, ...lower]).fill(0xffb468);
  }

  get guidingTutorial() { return this.root.visible && !!this.source.tutorialSeconds; }

  pulseOnActivation() {
    if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) this.activationProgress = 0;
  }

  setIdleEffect(effect: Container) {
    this.face.addChildAt(effect, 0);
  }

  layout(_left: number, dockTop: number, visible: boolean) {
    this.root.visible = visible;
    // Dock coordinates include five units of shadow room above the painted tray.
    // Figma: the docked boost's bottom lines up with the lowest column tiles, 11 above the painted dock edge.
    this.root.position.set(195, dockTop + 5 - 11 - height / 2);
    this.input.begin();
    if (visible) {
      const target = this.input.set('income-boost', { x: -width / 2, y: -height / 2 - 8, width, height: height + 8 }, {
        label: t('Open income boost options'),
        press: down => { this.face.y = down ? 1.5 : 0; },
        activate: source => {
          this.open(this.source.offer(), source);
        },
      });
      if (this.source.tutorialSeconds) this.finger.includeInHitArea(target);
    }
    this.input.end();
    this.seconds = -1;
  }

  update(dt: number, hintsBlocked: boolean) {
    if (this.activationProgress < 1) {
      this.activationProgress = this.root.visible && this.source.secondsLeft > 0
        ? Math.min(1, this.activationProgress + dt / .22) : 1;
      this.face.scale.set(1 - .07 * Math.sin(Math.PI * this.activationProgress) ** 2);
    }
    if (!this.root.visible) return;
    const source = this.source;
    const tutorial = !!source.tutorialSeconds;
    const icon = tutorial ? '' : rewardAction(this.ads()).icon;
    const language = localeRevision();
    const layoutChanged = icon !== this.icon || language !== this.language;
    if (layoutChanged) {
      this.icon = icon;
      this.badge.visible = !!icon;
      if (icon) this.kit.setIcon(this.badge, icon, 24);
      const direction = rightToLeft() ? -1 : 1;
      this.badge.x = 42 * direction;
      this.rings.scale.x = direction;
      this.title.x = 14 * direction;
    }
    if (tutorial && (!hintsBlocked || this.finger.visible)) this.finger.pointAt(14, -2, dt);
    else this.finger.visible = false;

    const seconds = Math.ceil(source.secondsLeft);
    const multiplier = source.multiplier;
    const minutes = source.claimSeconds / 60;
    if (layoutChanged || multiplier !== this.multiplier) {
      this.title.text = t('×{multiplier} ring income', { multiplier });
      const bounds = this.title.getLocalBounds();
      this.title.scale.set(Math.min(1, 60 / Math.max(1, bounds.width), 34 / Math.max(1, bounds.height)));
    }
    if (layoutChanged || minutes !== this.minutes) {
      this.detail.text = t('+{minutes} min', { minutes });
      this.detail.scale.set(Math.min(1, 64 / Math.max(1, this.detail.getLocalBounds().width)));
      const tagWidth = Math.max(44, this.detail.getLocalBounds().width * this.detail.scale.x + 10);
      this.tag.clear().roundRect(-tagWidth / 2, -height / 2 - 8, tagWidth, 13, 6.5).fill(0xf57920);
    }
    if (layoutChanged || seconds !== this.seconds) {
      const hours = Math.floor(seconds / 3600), mins = Math.floor(seconds / 60) % 60, secs = seconds % 60;
      const time = [
        hours && t('{hours}h', { hours }),
        mins && t('{minutes}m', { minutes: mins }),
        secs && t('{seconds}s', { seconds: secs }),
      ].filter(Boolean).join(' ');
      this.timer.text = time;
      this.clock.visible = seconds > 0;
      this.timer.scale.set(Math.min(1, (width - 30) / Math.max(1, this.timer.getLocalBounds().width)));
      const chip = this.timer.getLocalBounds().width * this.timer.scale.x + 25;
      const direction = rightToLeft() ? -1 : 1;
      this.clockPlate.clear().roundRect(-chip / 2, -7, chip, 14, 7).fill(0x55483e);
      this.clockIcon.x = (-chip / 2 + 10) * direction;
      this.timer.x = 6.5 * direction;
      this.paintTime(seconds);
      this.input.describe('income-boost', seconds ? t('Open income boost options, {time} remaining', { time })
        : t('Open income boost options'));
    }
    this.language = language;
    this.seconds = seconds;
    this.multiplier = multiplier;
    this.minutes = minutes;
  }

  destroy() { this.input.destroy(); }
}
