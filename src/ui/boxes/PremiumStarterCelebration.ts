import { Container, Point } from 'pixi.js';
import { playSound } from '../../audio/GameSound';
import { playResourceSound } from '../../audio/ResourceSound';
import type { GameSession } from '../../game/GameSession';
import { beat } from '../../game/VenueTravel';
import { premiumStarterPack } from '../../game/boxes/StarterPack';
import { currentLocale, t } from '../../localization';
import { inlineX } from '../../localization/direction';
import { HudInput } from '../HudInput';
import { ink, muted, type HudKit } from '../HudKit';
import { HudModal } from '../HudModal';
import type { TopBar } from '../TopBar';
import { portrait } from '../managers/ManagerArt';
import { RewardFlight } from '../rewards/RewardFlight';
import { premiumRewards } from './PremiumStarterDialog';
import { wrapToFit } from '../twoLines';

const groups = [
  { resource: 'gems', count: 7 },
  { resource: 'tickets', count: 5 },
  { resource: 'boxes', count: 4 },
] as const;
const zero = new Point();

/** The wallet already owns every reward. This sequence only presents the single verified grant. */
export class PremiumStarterCelebration {
  readonly root = new Container({ label: 'Premium pack celebration' });
  private readonly modal = new HudModal(this.root, () => this.advance(), 'fullscreen');
  private readonly shade;
  private readonly ticket = new Container();
  private readonly ticketIcon;
  private readonly rewards = new Container();
  private readonly door = new Container({ visible: false });
  private readonly footer = new Container();
  private readonly input: HudInput;
  private readonly glints;
  private readonly tiles;
  private readonly reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  private readonly point = new Point();
  private age = 0;
  private frame = 0;
  private pressedOnDoor = false;
  get showingDoor() { return this.door.visible; }

  constructor(private readonly kit: HudKit, private readonly game: GameSession,
    private readonly topbar: TopBar, giftIcon: Container, private readonly dismiss: () => void) {
    this.shade = kit.rule(this.root, 0, 0, 390, 1, 0x30231c);
    this.root.addChild(this.ticket, this.rewards, this.door, this.footer);
    kit.panel(this.ticket, 'panel', -16, -15, 90, 34);
    this.ticketIcon = kit.icon(this.ticket, 'ad-ticket', 0, 0, 24, 0xffffff);
    const grouped = new Intl.NumberFormat(currentLocale());
    this.label(this.ticket, grouped.format(BigInt(game.adTicketBalance.toIntegerString())), 42, 0, 16, 48);

    kit.panel(this.rewards, 'panel', -163, -134, 326, 268).tint = 0xffdc9a;
    kit.panel(this.rewards, 'panel', -158, -129, 316, 258);
    portrait(this.rewards, premiumStarterPack.manager, 0, -60, 107);
    this.label(this.rewards, t('{name} recruited!', { name: t('Nasser') }), 0, 8, 24, 294);
    const targets = [topbar.gem, this.ticketIcon, giftIcon];
    this.tiles = premiumRewards().map(([alias, text], index) => {
      const { resource, count } = groups[index];
      const tile = this.rewards.addChild(new Container());
      tile.x = inlineX(300, 50 + 100 * index) - 150;
      kit.panel(tile, 'panel', -50, 34, 100, 83).tint = 0xffe5b7;
      const icon = kit.icon(tile, alias, 0, 58, 37, 0xffffff);
      const caption = kit.label(tile, '', 0, 93, 13, ink, true, .5);
      caption.style.align = 'center';
      wrapToFit(caption, text, 86);
      const flights = Array.from({ length: count }, () => {
        const sprite = kit.icon(this.root, alias, 0, 0, 26, 0xffffff);
        return { motion: new RewardFlight(sprite), scale: sprite.scale.x };
      });
      return { tile, icon, resource, target: targets[index], flights, started: false };
    });

    const sparkleLayer = this.door.addChild(new Container());
    this.glints = Array.from({ length: 10 }, (_, i) =>
      kit.icon(sparkleLayer, 'quest-glint', 0, 0, 12 + i % 3 * 5, i % 2 ? 0xffebb0 : 0xffffff));
    const plaque = this.door.addChild(new Container({ label: 'Golden Door title' }));
    kit.panel(plaque, 'panel', -146, -40, 292, 82).tint = 0xffdb96;
    this.label(plaque, t('Golden Door'), 0, -13, 28, 266);
    this.label(plaque, t('{multiplier}× profit forever', { multiplier: premiumStarterPack.profitMultiplier }),
      0, 17, 16, 256, muted);
    this.plaque = plaque;
    const button = kit.dialogButton(this.footer, 'buy', -88, -21, 176, 42, false);
    this.label(button.face, t('Continue'), 0, -2, 18, 160, ink);
    this.input = new HudInput(this.footer);
    this.input.set('premium-celebration-continue', { x: -92, y: -25, width: 184, height: 50 }, {
      label: t('Continue'), press: down => {
        if (down) this.pressedOnDoor = this.showingDoor;
        button.press(down);
      }, activate: () => { if (this.pressedOnDoor === this.showingDoor) this.advance(); },
    });
    this.modal.showModal(false);
    playSound('managerUpgrade');
  }

  private readonly plaque: Container;

  private label(parent: Container, title: string, x: number, y: number, size: number, width: number, color = ink) {
    const text = this.kit.label(parent, title, x, y, size, color, true, .5);
    text.scale.set(Math.min(1, width / Math.max(1, text.getLocalBounds().width)));
  }

  private advance() {
    if (this.showingDoor) {
      this.dismiss();
      return;
    }
    this.door.visible = true;
    this.ticket.visible = this.rewards.visible = false;
    for (const tile of this.tiles) for (const flight of tile.flights) flight.motion.clear();
    this.age = 0;
    playSound('finish');
  }

  update(dt: number, height: number, top: number, bottom: number) {
    const space = height - top - bottom;
    this.footer.position.set(195, height - bottom - 36);
    this.age += dt;
    this.shade.height = height;
    if (this.showingDoor) {
      const frame = this.reduced ? 1 : beat(this.age, 0, .76);
      if (frame !== this.frame) {
        this.frame = frame;
        this.game.world.frameGoldenDoor(frame);
      }
      this.shade.alpha = .46 * (1 - frame);
      this.plaque.position.set(195, this.footer.y - 72);
      this.plaque.alpha = this.reduced ? 1 : beat(this.age, .16, .62);
      this.glints.forEach((spark, i) => {
        const angle = i / this.glints.length * Math.PI * 2;
        const pulse = beat(this.age, .18, .56) * (1 - beat(this.age, 1.1, 1.75));
        spark.visible = !this.reduced && pulse > 0;
        if (!spark.visible) return;
        const radius = 86 + 21 * beat(this.age, .22, 1.54);
        spark.position.set(195 + Math.cos(angle) * radius, height / 2 + Math.sin(angle) * radius * .68);
        spark.alpha = pulse * (.65 + .35 * Math.sin(this.age * 7 + i));
      });
      return;
    }

    this.shade.alpha = .46;
    this.rewards.scale.set(Math.min(1, Math.max(60, space - 158) / 268));
    this.rewards.position.set(195, top + space * .49);
    this.root.toLocal(zero, this.topbar.gem, this.point);
    this.ticket.position.set(this.point.x, this.point.y + 39);
    this.tiles.forEach((tile, i) => {
      const due = .2 + i * .92;
      tile.tile.alpha = this.reduced ? 1 : .55 + .45 * beat(this.age, due - .12, due + .12);
      if (!tile.started && this.age >= due) {
        tile.started = true;
        if (this.reduced) playResourceSound(tile.resource, 'collect');
        else {
          this.root.toLocal(zero, tile.icon, this.point);
          tile.flights.forEach(({ motion, scale }, index) =>
            motion.start(this.point.x, this.point.y, index, tile.flights.length, scale, false, 0, tile.resource));
        }
      }
      if (!tile.started || this.reduced) return;
      this.root.toLocal(zero, tile.target, this.point);
      for (const { motion } of tile.flights) {
        if (motion.update(dt, this.point.x, this.point.y) && tile.resource === 'gems') this.topbar.popGem();
      }
    });
    if (this.age > 4.2) this.advance();
  }

  destroy() {
    if (this.frame) this.game.world.frameGoldenDoor(0);
    this.modal.destroy();
    this.input.destroy();
    this.root.destroy({ children: true });
  }
}
