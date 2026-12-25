import { Container } from 'pixi.js';
import type { World } from '../../game/World';
import type { LteHttp } from '../../lte/net/LteHttp';
import { LteError } from '../../lte/net/LteHttp';
import type { PoopDelivery, SwordState } from '../../lte/contract/swordHolder';
import { formatEventTime } from '../../lte/formatEventTime';
import { localeRevision, t } from '../../localization';
import { uniqueId } from '../../platform/UniqueId';
import { HudInput } from '../HudInput';
import { HudModal } from '../HudModal';
import type { HudKit } from '../HudKit';
import { HudTile, tileSize } from '../hud/HudTile';
import { hudColumns } from '../hud/hudColumns';

/** Figma: the Sword Holder sits 16 left of the Rank tile while the player holds the sword. */
const swordX = hudColumns.right - tileSize - 16;
import { wrapToFit } from '../twoLines';
import { SwordTargetList } from './SwordTargetList';
import { EventDialog } from './EventDialog';
import { PoopField } from './PoopField';

export class SwordHolder {
  readonly button = new Container({ label: 'Sword Holder', visible: false });
  readonly field;
  readonly panel;
  private readonly tile: HudTile;
  private bandTop?: number;
  private readonly input;
  private readonly path;
  private state?: SwordState;
  private page: 'holder' | 'pick' | 'drop' | 'changed' = 'holder';
  private inspected?: PoopDelivery;
  private readonly list;
  private selected?: number;
  private rejectedName = '';
  private ahead = false;
  private ranksChanged(name: string, ahead: boolean) {
    this.rejectedName = name;
    this.ahead = ahead;
    this.page = 'changed';
    this.selected = undefined;
    this.attempt = undefined;
    this.dirty = true;
  }
  private attempt?: { slot: number; request: string };
  private sending = false;
  private failed = false;
  private pollAt = 0;
  private reading = false;
  private generation = 0;
  private ended = false;
  private dirty = true;
  private language = localeRevision();
  private countdown?: ReturnType<EventDialog['text']>;
  private seconds = 0;

  constructor(
    private kit: HudKit,
    private http: LteHttp,
    id: string,
    world: World,
    private now: () => number,
    store: Storage,
    private onPlace: (place: number) => void
  ) {
    this.path = '/v1/occurrences/' + encodeURIComponent(id) + '/sword';
    this.field = new PoopField(kit, world, (drop) => this.open('drop', drop), store);
    this.panel = new EventDialog(kit, 'Sword Holder');
    this.list = new SwordTargetList(kit, (slot) => {
      if (this.sending) return;
      this.selected = slot;
      this.failed = false;
      this.dirty = true;
    });
    this.panel.dialog.input.root.addChild(this.list.root);
    // HUD tile "Sword Holder": the active gold tile with the sword and the player's place in a Rank pill, beside Rank.
    const face = this.button.addChild(new Container());
    this.tile = new HudTile(kit, 'active', { alias: 'event-toss', extent: 32 });
    face.addChild(this.tile.root);
    this.input = new HudInput(this.button);
    this.input.set(
      'sword-holder',
      { x: 0, y: 0, width: tileSize, height: tileSize },
      {
        label: t('Sword Holder'),
        press: (down) => {
          face.y = down ? 2 : 0;
        },
        activate: () => this.open('holder'),
      }
    );
  }

  /** Places the tile in the event HUD's top band, left of Rank. */
  place(band: number) { this.bandTop = band; }

  get active() {
    return this.panel.dialog.modal.open;
  }
  get eligible() {
    return !!this.state && this.state.place <= this.state.senderRanks;
  }

  private apply(state: SwordState) {
    if (
      this.state?.senderRanks !== state.senderRanks ||
      this.state?.place !== state.place ||
      this.state?.readyAt !== state.readyAt ||
      JSON.stringify(this.state?.targets) !== JSON.stringify(state.targets)
    )
      this.dirty = true;
    const previousTarget = this.state?.targets.find((t) => t.slot === this.selected);
    if (
      this.active &&
      this.page === 'pick' &&
      previousTarget &&
      !state.targets.some((t) => t.slot === previousTarget.slot)
    )
      this.ranksChanged(previousTarget.displayName, false);
    this.state = state;
    this.onPlace(state.place);
    this.field.sync(state.deliveries);
    this.tile.setInner({ kind: 'rank', text: '#' + state.place });
    if (
      this.active &&
      (this.page === 'drop'
        ? !state.deliveries.some((d) => d.id === this.inspected?.id)
        : this.page !== 'changed' && !this.eligible)
    )
      this.panel.close();
    if (!state.targets.some((target) => target.slot === this.selected)) this.selected = undefined;
  }

  private async refresh() {
    if (this.reading || this.sending || this.ended) return;
    this.reading = true;
    const generation = this.generation;
    try {
      const state = await this.http.request<SwordState>('GET', this.path);
      if (generation === this.generation) this.apply(state);
    } catch (err) {
      if (generation === this.generation && err instanceof LteError && err.code === 'occurrence_closed')
        this.end();
    } finally {
      this.reading = false;
      this.pollAt = performance.now() + (this.active ? 5000 : 15000);
    }
  }

  private open(page: 'holder' | 'drop', drop?: PoopDelivery) {
    if (this.ended || this.sending) return;
    this.page = page;
    this.inspected = drop;
    this.selected = undefined;
    this.failed = false;
    this.list.reset();
    this.dirty = true;
    this.draw();
    this.panel.open();
    void this.refresh();
  }

  private async act() {
    if (this.sending || this.ended || !this.state) return;
    const clean = this.page === 'drop' && this.inspected;
    if (!clean && (!this.selected || this.seconds > 0 || !this.eligible)) return;
    const recipient = this.state.targets.find((t) => t.slot === this.selected);
    this.sending = this.dirty = true;
    this.failed = false;
    ++this.generation;
    try {
      if (clean) {
        await this.http.request('DELETE', this.path + '/' + clean.id);
        if (this.ended) return;
        this.panel.close();
        this.apply({ ...this.state, deliveries: this.state.deliveries.filter((d) => d.id !== clean.id) });
      } else {
        if (this.attempt?.slot !== this.selected) this.attempt = undefined;
        const intent = (this.attempt ??= { slot: this.selected!, request: uniqueId() });
        const result = await this.http.request<{ readyAt: number }>('POST', this.path, intent);
        if (this.ended) return;
        this.state.readyAt = result.readyAt;
        this.page = 'holder';
        this.attempt = undefined;
      }
    } catch (err) {
      if (recipient && err instanceof LteError && ['target_ahead', 'rank_changed'].includes(err.code))
        this.ranksChanged(recipient.displayName, err.code === 'target_ahead');
      else this.failed = true;
    } finally {
      this.sending = false;
      this.pollAt = 0;
      this.dirty = true;
      void this.refresh();
    }
  }

  private draw() {
    const s = this.state;
    if (!s) return;
    const remaining = Math.max(0, Math.ceil((s.readyAt - this.now()) / 1000));
    if (!!remaining !== !!this.seconds) this.dirty = true;
    if (!this.dirty && remaining !== this.seconds && this.countdown)
      this.countdown.text = t('Next delivery in {time}', { time: formatEventTime(remaining) });
    this.seconds = remaining;
    if (!this.dirty) return;
    this.dirty = false;
    this.countdown = undefined;
    const picker = this.page === 'pick' && this.seconds === 0;
    this.list.root.visible = picker;
    const p = this.panel;
    const title = t('Sword Holder');
    if (this.page === 'drop' && this.inspected) {
      p.begin(334, t('Special Delivery'));
      this.kit.icon(p.face, 'event-poop', 170, 107, 74, 0xffffff);
      p.text(t('{name} sent you a poop.', { name: this.inspected.name }), 170, 171, 18, 302, true);
      p.text(this.failed ? t('Try again.') : t('A privilege of office.'), 170, 199, 14);
      const hint = t('Reach the top {limit} and outrank them to send one back.', { limit: s.senderRanks });
      wrapToFit(p.text(hint, 170, 239, 14, 280), hint, 280);
      p.button('clean', t('Clean'), 54, 267, 232, 46, () => void this.act(), this.sending, true);
    } else if (this.page === 'changed') {
      p.begin(300, t('Rankings changed'));
      this.kit.icon(p.face, 'event-trophy', 170, 104, 48, 0xb45e20);
      const message = this.ahead
        ? t('{name} is ahead of you now.', { name: this.rejectedName })
        : t('{name} is no longer in range.', { name: this.rejectedName });
      p.text(message, 170, 153, 17, 296, true);
      const canPick = this.eligible && s.targets.length > 0;
      let hint = '';
      if (!this.eligible) hint = t('Reach the top {limit} and outrank them to send one back.', { limit: s.senderRanks });
      else if (this.ahead) hint = canPick
        ? t('Outrank them to send one back, or send this poop to someone else now.')
        : t('Outrank them to send one back.');
      else if (canPick) hint = t('You can still send this poop to someone else.');
      if (hint) wrapToFit(p.text(hint, 170, 194, 14, 288), hint, 288);
      p.button(
        'another',
        canPick ? t('Choose someone else') : t('Close'),
        38,
        231,
        264,
        46,
        () => {
          if (!canPick) {
            p.close();
            return;
          }
          this.list.reset();
          this.page = 'pick';
          this.dirty = true;
          void this.refresh();
        },
        false,
        true
      );
    } else if (picker) {
      p.begin(416, t('Choose a recipient'));
      this.list.set(s.targets, this.selected);
      if (this.failed) p.text(t('Check the standings and try again.'), 170, 337, 13);
      else if (!s.targets.length) p.text(t('Nobody below you yet.'), 170, 170);
      p.button(
        'send',
        t('Send poop'),
        40,
        348,
        260,
        46,
        () => void this.act(),
        !this.selected || this.sending,
        true
      );
    } else {
      p.begin(300, title);
      this.kit.icon(p.face, 'event-toss', 170, 111, 76, 0xffffff);
      p.text(t('Rank #{rank}. The sword is yours.', { rank: s.place }), 170, 173, 18, 300, true);
      this.countdown = p.text(
        this.seconds
          ? t('Next delivery in {time}', { time: formatEventTime(this.seconds) })
          : s.targets.length
          ? t('Send a poop down the leaderboard.')
          : t('Nobody below you yet.'),
        170,
        201
      );
      p.button(
        'pick',
        t('Send poop'),
        48,
        233,
        244,
        46,
        () => {
          this.page = 'pick';
          this.failed = false;
          this.dirty = true;
          void this.refresh();
        },
        this.seconds > 0 || !s.targets.length || this.sending,
        true
      );
    }
    p.finish();
    if (picker) p.dialog.input.root.setChildIndex(this.list.root, p.dialog.input.root.children.length - 1);
  }

  update(dt: number, h: number, top: number, bottom: number) {
    if (this.ended) return;
    if (this.language !== localeRevision()) {
      this.language = localeRevision();
      this.input.describe('sword-holder', t('Sword Holder'));
      this.dirty = true;
    }
    if (!this.reading && !this.sending && performance.now() >= this.pollAt) void this.refresh();
    this.button.visible = this.eligible;
    this.button.position.set(swordX, this.bandTop ?? top + 158);
    // A full-screen page covers incoming deliveries. Play their arrival when the venue is in view.
    if (!HudModal.fullscreenActive) this.field.update(dt, h);
    if (this.active) {
      this.draw();
      this.panel.layout(dt, h, top, bottom);
      if (this.list.root.visible) this.list.update(dt, this.panel.face.worldTransform.a || 1);
    }
  }

  end() {
    this.ended = true;
    ++this.generation;
    this.panel.close();
    this.button.visible = this.field.root.visible = false;
  }

  destroy() {
    this.end();
    this.input.destroy();
    this.field.destroy();
    this.button.destroy({ children: true });
    this.list.destroy();
    this.panel.destroy();
  }
}
