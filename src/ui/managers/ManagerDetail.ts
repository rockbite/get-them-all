import { inlineX, rightToLeft } from '../../localization/direction';
import { t, tContent, localeRevision } from '../../localization';
import { playSound } from '../../audio/GameSound';
import { Container, Sprite, Texture } from 'pixi.js';
import type { GameSession } from '../../game/GameSession';
import { cappedCardCash, type ManagerDef } from '../../game/managers/ManagerEconomy';
import { ManagerPortrait } from '../../game/managers/ManagerPortrait';
import { formatPrice, formatRings } from '../../game-data/formatAmount';
import type { HudEffects } from '../../vfx/HudEffects';
import { HudDialog } from '../HudDialog';
import { HudKit, ink, muted } from '../HudKit';
import { abilities, bios, percent, scopeIcon } from './ManagerArt';
import { exclusivePowerCopy } from './ExclusivePowerCopy';
import { drawGroupManager } from './GroupManagerDetail';
import { ManagerUpgradeDialog } from './ManagerUpgradeDialog';
import { fitDialogPortrait, placeDialogPortrait } from './ManagerDialogPortrait';
import { drawManagerInfo } from './ManagerRarity';

import { fitManagerCopy, managerDialogWidth as width, managerLevel, managerPanel, managerPortraitPlate, managerPurchase, managerStat, managerWell } from './ManagerDialogArt';
export class ManagerDetail {
  readonly dialog: HudDialog;
  readonly portrait: ManagerPortrait;
  private readonly live: Texture;
  private photo?: Sprite;
  private portraitReady?: Promise<void>;
  private readonly burst;
  private readonly art = new Container();
  private manager?: ManagerDef;
  readonly offer: ManagerUpgradeDialog;
  private icon?: Texture;
  private restoreLayer?: () => void;
  private saveError = false;
  private height = 425;
  private revision = -1;
  private language = -1;

  constructor(private readonly game: GameSession, private readonly kit: HudKit, fx: HudEffects,
    openGemShop: () => void) {
    this.offer = new ManagerUpgradeDialog(game, kit, openGemShop, () => { this.draw(); void this.celebrate(); });
    this.burst = fx.createLocalCue('manager-level-up-gold', 'circle');
    this.portrait = new ManagerPortrait(game.world.managers);
    this.live = Texture.from(this.portrait.canvas);
    this.portrait.onDraw = () => {
      this.live.source.update();
      if (this.photo && this.photo.texture !== this.live) {
        this.photo.texture = this.live;
        fitDialogPortrait(this.photo, true);
      }
    };
    this.dialog = new HudDialog(kit, 'Manager details', .52, () => this.dialog.close(), () => {
      this.restoreLayer?.();
      this.restoreLayer = undefined;
      this.portrait.clear();
      this.manager = undefined;
      this.portraitReady = undefined;
      this.burst.stop();
    });
  }

  open(manager: ManagerDef, icon?: Texture, source?: Container, previewLayer?: Container) {
    if (this.dialog.modal.open) return;
    const home = this.dialog.root.parent;
    if (previewLayer && home) {
      const index = home.getChildIndex(this.dialog.root);
      this.restoreLayer = () => home.addChildAt(this.dialog.root, index);
      previewLayer.addChild(this.dialog.root);
    }
    this.manager = manager;
    this.icon = icon;
    this.saveError = false;
    this.photo = undefined;
    this.draw(icon);
    this.dialog.open(source);
    this.dialog.input.focus('close');
    this.portraitReady = this.portrait.show(manager.id, true).catch(error => console.error('Could not load manager portrait', error));
  }

  private async celebrate() {
    this.burst.play();
    playSound('managerUpgrade');
    const ready = this.portraitReady;
    await ready;
    if (ready !== this.portraitReady || this.dialog.closing) return;
    this.portrait.celebrate();
  }

  private draw(icon?: Texture) {
    const manager = this.manager!;
    const { dialog, game } = this, { face, input } = dialog;
    this.revision = game.upgradeRevision;
    this.language = localeRevision();
    const card = game.managerCard(manager.id);
    const oldTexture = this.photo?.texture;
    this.burst.root.removeFromParent();
    this.burst.back?.removeFromParent();
    this.art.removeFromParent();
    for (const child of face.removeChildren()) child.destroy({ children: true });
    for (const child of this.art.removeChildren()) child.destroy({ children: true });
    const backdrop = face.addChild(new Container());
    face.addChild(this.art);
    input.begin();
    this.drawHeader(manager, !card.level, icon ?? oldTexture);
    if (manager.eventExclusive) this.drawExclusive(manager, card, backdrop);
    else this.drawManager(manager, card, backdrop);
    dialog.closeButton(inlineX(width, 301), 25, t('Close {name}', { name: tContent(manager.name) }), () => dialog.close());
    input.end();
  }

  private drawHeader(manager: ManagerDef, locked: boolean, icon?: Texture) {
    const { kit, art } = this;
    const group = manager.scope === 'group';
    const center = managerPortraitPlate(art, manager.rarity);
    this.photo = art.addChild(new Sprite(icon ?? Texture.EMPTY));
    placeDialogPortrait(this.photo, center, this.photo.texture === this.live);
    this.placeBurst(this.photo, .5);

    const start = rightToLeft() ? 1 : 0, x = inlineX(width, 110);
    const scope = kit.label(art, group ? t('All stations') : tContent(manager.assignment), x, 67.5, 15, ink, true, start);
    scope.scale.set(Math.min(1, 167 / Math.max(1, scope.width)));
    if (!group) {
      const at = 110 + scope.width + 14;
      kit.icon(art, scopeIcon(manager), inlineX(width, at), 67.5, 22, 0xffffff);
    }
    // Locked cards already show the source in their footer. Owned cards use that space for upgrading.
    const source = manager.event && (manager.eventExclusive || !locked) ? t('From {event}', { event: tContent(manager.event) }) : '';
    const description = manager.eventExclusive ? '' : group ? t('Rings bonus at all stations') : t(bios[manager.id]);
    drawManagerInfo(kit, art, manager.rarity, {
      locked, eventOnly: manager.scope === 'event', description: [source, description].filter(Boolean).join('\n'),
    });
  }

  private drawManager(manager: ManagerDef, card: ReturnType<GameSession['managerCard']>, backdrop: Container) {
    const { kit, art, dialog, game } = this;
    const locked = !card.level, max = card.level === card.maxLevel;
    const compact = !!this.restoreLayer || locked || max;
    const group = manager.scope === 'group';
    const ability = manager.ability in abilities ? abilities[manager.ability as keyof typeof abilities] : undefined;
    const rows = group || ability ? 2 : 1;
    let footer = 297 - (2 - rows) * 48;
    // The panel and the stats well take their final height once the stat copy has been laid out.
    const panel = managerPanel(kit, backdrop, footer, tContent(manager.name));

    const statsWell = managerWell(kit, art, 170, 116 - (2 - rows) * 48);
    const canCompare = !locked && !max;
    managerLevel(kit, art, 179.5, t('Level {level}', { level: locked ? 1 : card.level }),
      canCompare ? t('Level {level}', { level: card.level + 1 }) : undefined);
    let grown = 0;
    if (group) grown = drawGroupManager(kit, art, manager, card);
    else {
      const value = (amount: number) => (amount > 0 ? '+' : '') + percent(amount);
      const stat = (y: number, label: string, now: number, next: number) => managerStat(kit, art, y, 'tag-earnings', label,
        value(locked ? next : now), canCompare && now !== next ? value(next) : undefined, undefined, canCompare);
      grown = stat(210.5, t('Walker value at all stations'), card.circleBonus, card.nextCircleBonus);
      if (ability) grown += stat(258.5 + grown, t(ability), card.abilityValue, card.nextAbilityValue);
    }
    statsWell.resize(116 - (2 - rows) * 48 + grown);
    footer += grown;
    this.height = footer + (compact ? 60 : 97) + (this.saveError ? 24 : 0);
    panel.resize(this.height);

    if (compact) {
      const source = manager.premiumExclusive ? t('From the Premium Pack') : manager.event ? t('From {event}', { event: tContent(manager.event) })
        : manager.rarity === 'legendary' ? t('From big boxes') : t('From small and big boxes');
      managerWell(kit, art, footer, 42, true);
      const note = kit.label(art, '', width / 2, footer + 20, 14, muted, true, .5);
      fitManagerCopy(note, locked ? source : max ? t('Max level') :
        t('{cards} / {required} cards', { cards: card.cards, required: card.requiredCards }), 278);
      return;
    }

    const label = t('Upgrade to level {level}', { level: card.level + 1 });
    const button = managerPurchase(kit, art, footer, label, [
      { icon: 'manager-cards', value: card.cards + ' / ' + card.requiredCards, short: card.cards < card.requiredCards },
      { icon: 'cash', value: formatRings(game.data.cash) + ' / ' + formatPrice(card.cashCost), short: game.data.cash.lessThen(card.cashCost) },
    ]);
    dialog.input.set('upgrade-manager', button.bounds, { label, press: button.press, activate: source => {
      if (dialog.closing) return;
      if (game.managerCard(manager.id).canUpgrade) this.upgrade(manager.id);
      else this.offer.open(manager, this.icon ?? this.live, source, !this.icon);
    } });
    if (this.saveError) kit.label(art, t('Could not save. Tap to retry.'), width / 2, this.height - 18, 14, ink, true, .5);
  }

  private drawExclusive(manager: ManagerDef, card: ReturnType<GameSession['managerCard']>, backdrop: Container) {
    const { kit, art } = this;
    const locked = !card.level, max = card.level === card.maxLevel;
    const description = max ? t('At max level, prizes upgrade your lowest-level owned event exclusive. If none can upgrade, you get {amount} cash.', {
      amount: formatRings(cappedCardCash(manager.id, 1)),
    }) : t('Earn this manager in {event} by reaching the final milestone or finishing in the top 3. Do both for an extra level.', { event: tContent(manager.event!) });
    const levels = [locked ? 1 : card.level];
    if (!locked && !max) levels.push(card.level + 1);
    const powers = managerWell(kit, art, 170, 68);
    // Each level heading sits in the gap above its own plate, clear of the plate before it.
    let y = 210.5, bottom = 170;
    for (const level of levels) {
      managerLevel(kit, art, y - 31, t('Level {level}', { level }));
      bottom = y + 21.5 + managerStat(kit, art, y, 'tag-earnings', exclusivePowerCopy(manager.id, level), '');
      y = bottom + 47.5;
    }
    powers.resize(bottom + 6 - 170);
    const footer = bottom + 17;
    const noteWell = managerWell(kit, art, footer, 50, true);
    const note = kit.label(art, '', 165, footer + 25, 14, muted, true, .5);
    note.style.align = 'center';
    note.style.wordWrap = true;
    note.style.wordWrapWidth = 282;
    note.text = description;
    // Longer translations add lines and the well grows with them, keeping the same margin.
    const noteHeight = Math.max(50, Math.ceil(note.height + 8));
    noteWell.resize(noteHeight);
    note.y = footer + noteHeight / 2;
    this.height = footer + noteHeight + 18;
    managerPanel(kit, backdrop, this.height, tContent(manager.name));
  }

  private placeBurst(photo: Sprite, scale: number) {
    const { back, root } = this.burst;
    if (back) {
      this.art.addChildAt(back, this.art.getChildIndex(photo));
      back.position.copyFrom(photo.position);
      back.scale.set(scale);
    }
    this.art.addChild(root);
    root.position.copyFrom(photo.position);
    root.scale.set(scale);
  }

  private upgrade(id: string) {
    let bought = false;
    this.saveError = false;
    try { bought = this.game.upgradeManager(id); }
    catch (error) {
      console.error('Manager upgrade could not be saved', error);
      this.saveError = true;
    }
    this.draw();
    if (bought) {
      this.dialog.input.focus('upgrade-manager');
      void this.celebrate();
    }
  }

  update(dt: number, height: number, top: number, bottom: number) {
    if (!this.dialog.root.visible) return;
    if (this.manager && !this.dialog.closing && (this.revision !== this.game.upgradeRevision || this.language !== localeRevision())) this.draw();
    this.dialog.layout(width, this.height, height, top, bottom);
    this.burst.update(dt);
    this.dialog.update(dt);
    this.offer.update(dt, height, top, bottom);
  }

  destroy() { this.portraitReady = undefined; this.offer.dialog.destroy(); this.burst.destroy(); this.portrait.clear(); this.dialog.destroy(); this.live.destroy(true); }
}
