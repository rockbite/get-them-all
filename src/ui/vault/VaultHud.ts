import { Container, type Sprite } from 'pixi.js';
import { playSound } from '../../audio/GameSound';
import { BigNumber } from '../../game-data/BigNumber';
import type { GameSession } from '../../game/GameSession';
import { vaultCards, type VaultId } from '../../game/vault/VaultCatalog';
import { localeRevision, t } from '../../localization';
import { inlineX, rightToLeft } from '../../localization/direction';
import type { GameLabel } from '../GameLabel';
import { HudDialog } from '../HudDialog';
import { HudInput } from '../HudInput';
import { activeText, HudKit, ink, muted, orange, placeInline, shortOnDark } from '../HudKit';
import { vaultCopy, vaultStat } from './VaultCopy';
import { HudTile, tileSize } from '../hud/HudTile';

// Figma "Vault" (380:66334, 380:66340) and its perk (380:66341), in Figma units: a 330-wide cream dialog with
// tan wells. The panel art's five-unit shadow margin sits outside these coordinates.
const width = 330, titleY = 27, closeX = 301, foot = 18;
const wellX = 8, wellWidth = 312, wellTint = 0xe8ddd0, headerY = 12.5;
const perksY = 53, perksHeight = 356;
const cardX = 14, cardY = 79, cardWidth = 96, cardHeight = 104, cardStepX = 102, cardStepY = 110;
const lockedInk = 0x8c7e72;
const buyGap = 15, buyHeight = 82, buttonX = 41, buttonY = 31, buttonWidth = 246, buttonFace = 40;
const collectionHeight = (complete: boolean) => perksY + perksHeight + (complete ? 0 : buyGap + buyHeight) + foot;
// The perk: its art and description, then its level change, then the upgrade.
const aboutY = 53, aboutHeight = 117, textX = 118, textWidth = 192;
const levelY = 175, levelHeight = 75, statX = 13, statY = 201, statWidth = 300, statHeight = 43;
const detailBuyY = 265;
const detailHeight = (max: boolean) => (max ? levelY + levelHeight : detailBuyY + buyHeight) + foot;

function fit(label: GameLabel, room: number) {
  label.scale.set(Math.min(1, room / Math.max(1, label.width)));
  return label;
}

/** The collection stays mounted while a perk is open above it. */
export class VaultHud {
  readonly entry = new Container({ label: 'Vault entry', visible: false });
  private readonly entryInput = new HudInput(this.entry);
  readonly root = new Container({ label: 'Vault dialogs' });
  private readonly collection: HudDialog;
  private readonly detail: HudDialog;
  private selected?: VaultId;
  private revision = -1;
  private language = -1;
  private signature = '';
  private height = collectionHeight(false);
  private detailHeight = detailHeight(false);
  private failed?: VaultId;

  constructor(private readonly game: GameSession, private readonly kit: HudKit, private readonly openGems: () => void) {
    // HUD tile "Vault": a plain tile with the flat vault icon (Figma 528:81164), 34 at (7, 8).
    const tile = new HudTile(kit, 'plain', { alias: 'vault-flat', extent: 34, x: 24, y: 25 });
    this.entry.addChildAt(tile.root, 0);
    this.entryInput.set('vault', { x: 0, y: 0, width: tileSize, height: tileSize }, {
      label: t('Vault'), press: down => { tile.root.y = down ? 2 : 0; }, activate: source => this.open(source),
    });
    this.collection = new HudDialog(kit, 'Vault', .53, () => this.collection.close());
    this.detail = new HudDialog(kit, 'Vault perk', .35, () => this.detail.close(), () => {
      this.selected = undefined;
      this.failed = undefined;
    });
    this.root.addChild(this.collection.root, this.detail.root);
  }

  get isOpen() { return this.collection.modal.open; }

  /** Column height of the entry tile. */
  readonly entryHeight = tileSize;

  updateEntry(enabled: boolean) {
    this.entry.visible = this.game.vault.available;
    this.entry.interactiveChildren = enabled;
  }

  private open(source: Container) {
    if (this.isOpen || !this.game.vault.available || this.game.away.report) return;
    this.selected = undefined;
    this.failed = undefined;
    this.draw();
    this.collection.open(source);
    this.collection.input.focus('close');
  }

  private openDetail(id: VaultId, source: Container) {
    if (this.detail.modal.open || this.collection.closing) return;
    this.selected = id;
    this.failed = undefined;
    this.drawDetail(id);
    this.signature = this.appearance();
    this.detail.open(source);
    this.detail.input.focus('close');
  }

  closeImmediately() {
    this.detail.closeImmediately();
    this.collection.closeImmediately();
  }

  update(dt: number, height: number, _scale: number, top: number, bottom: number) {
    if (this.language !== localeRevision()) {
      this.language = localeRevision();
      this.entryInput.describe('vault', t('Vault'));
      this.revision = -1;
    }
    if (!this.isOpen) return;
    if (!this.game.vault.available) return this.closeImmediately();
    if (this.game.revision !== this.revision && !this.collection.closing) {
      this.revision = this.game.revision;
      if (this.signature !== this.appearance()) this.draw();
    }
    this.collection.layout(width, this.height, height, top, bottom);
    this.collection.update(dt);
    if (this.detail.modal.open) {
      this.detail.layout(width, this.detailHeight, height, top, bottom);
      this.detail.update(dt);
    }
  }

  private appearance() {
    const { vault, data } = this.game;
    const short = (id?: VaultId) => {
      const price = id && vault.price(id);
      return price && data.gems.lessThen(price);
    };
    return [localeRevision(), ...vaultCards.map(card => vault.rank(card.id)),
      short(vault.next), short(this.selected), this.failed].join('/');
  }

  private draw() {
    const { face, input } = this.collection;
    for (const old of face.removeChildren()) old.destroy({ children: true });
    input.begin();
    this.signature = this.appearance();
    const next = this.game.vault.next;
    this.height = collectionHeight(!next);
    this.frame(this.collection, this.height, t('Vault'));
    this.drawGrid(!next);
    if (next) {
      const first = vaultCards.every(card => !this.game.vault.rank(card.id));
      this.buyWell(this.collection, perksY + perksHeight + buyGap, next, true,
        t(first ? 'Unlock your first perk' : 'Unlock the next perk'));
    }
    input.end();
    if (this.selected) this.drawDetail(this.selected);
  }

  private frame(dialog: HudDialog, height: number, title: string) {
    this.kit.panel(dialog.face, 'panel', -5, -5, width + 10, height + 10);
    fit(this.kit.label(dialog.face, title, width / 2, titleY, 21, ink, 'black', .5), width - 116);
    dialog.closeButton(inlineX(width, closeX), titleY, t('Close'), () => dialog.close());
  }

  /** A tan well with an ExtraBold caption at its start and, optionally, a coloured note at its end. */
  private well(parent: Container, y: number, height: number, caption?: string, note?: string, noteColor = orange) {
    const { kit } = this, rtl = rightToLeft();
    kit.panel(parent, 'well', wellX, y, wellWidth, height).tint = wellTint;
    const noteLabel = note === undefined ? undefined
      : kit.label(parent, note, inlineX(width, 313), y + headerY, 15, noteColor, true, rtl ? 0 : 1);
    if (caption !== undefined) {
      fit(kit.label(parent, caption, inlineX(width, 13), y + headerY, 15, ink, true, rtl ? 1 : 0),
        wellWidth - 18 - (noteLabel ? noteLabel.width + 12 : 0));
    }
  }

  private drawGrid(complete: boolean) {
    const { kit, game } = this, { face, input } = this.collection;
    const owned = vaultCards.filter(card => game.vault.rank(card.id)).length;
    this.well(face, perksY, perksHeight, t('Perks'), owned + ' / ' + vaultCards.length, complete ? activeText : orange);
    vaultCards.forEach(({ id }, index) => {
      const x = inlineX(width, cardX + index % 3 * cardStepX, cardWidth);
      const y = cardY + Math.floor(index / 3) * cardStepY;
      const tile = face.addChild(new Container());
      tile.position.set(x, y);
      kit.panel(tile, 'panel', -5, -5, cardWidth + 10, cardHeight + 10);
      const cx = cardWidth / 2, rank = game.vault.rank(id);
      if (!rank) {
        kit.label(tile, '?', cx, 48.5, 32, lockedInk, 'black', .5);
        return;
      }
      const name = t(vaultCopy[id].name), level = t('Level {level}', { level: rank });
      kit.icon(tile, 'vault-' + id, cx, 34, 56, 0xffffff);
      fit(kit.label(tile, name, cx, 73, 12, ink, false, .5), cardWidth - 6);
      fit(kit.label(tile, level, cx, 90, 12, muted, false, .5), cardWidth - 6);
      input.set('vault-' + id, { x, y, width: cardWidth, height: cardHeight }, {
        label: [name, level].join(' · '),
        press: down => { tile.alpha = down ? .76 : 1; },
        activate: source => this.openDetail(id, source),
      });
    });
  }

  private drawDetail(id: VaultId) {
    const { face, input } = this.detail, { kit } = this, rtl = rightToLeft();
    for (const old of face.removeChildren()) old.destroy({ children: true });
    input.begin();
    const rank = this.game.vault.rank(id);
    const max = !this.game.vault.price(id);
    this.detailHeight = detailHeight(max);
    this.frame(this.detail, this.detailHeight, t(vaultCopy[id].name));

    // The perk's art on a card, with its kind and what it does beside it.
    this.well(face, aboutY, aboutHeight);
    const art = inlineX(width, 14, 97);
    kit.panel(face, 'panel', art - 5, 55, 107, 114);
    kit.icon(face, 'vault-' + id, art + 48.5, 112, 94, 0xffffff);
    const textStart = inlineX(width, textX), textAnchor = rtl ? 1 : 0;
    fit(kit.label(face, t('Vault perk'), textStart, 67.5, 15, ink, true, textAnchor), textWidth);
    const about = kit.label(face, t(vaultCopy[id].detail), textStart, aboutY + aboutHeight - 9, 14, muted, false, textAnchor);
    about.anchor.y = 1;
    about.style.align = rtl ? 'right' : 'left';
    about.style.wordWrap = true;
    about.style.wordWrapWidth = textWidth;
    about.style.breakWords = true;
    about.style.lineHeight = 16;
    about.scale.set(Math.min(1, 76 / Math.max(1, about.height)));

    // This level and the next, over a yellow row with the stat and its change.
    this.well(face, levelY, levelHeight, t('Level {level}', { level: rank }),
      max ? t('Max level') : t('Level {level}', { level: rank + 1 }), max ? activeText : orange);
    kit.panel(face, 'well', inlineX(width, statX, statWidth), statY, statWidth, statHeight).tint = 0xffdb99;
    const rowY = statY + statHeight / 2;
    kit.icon(face, 'guests', inlineX(width, 35), rowY, 32, ink);
    const values: (Sprite | GameLabel)[] = [kit.label(face, vaultStat(id, rank), 0, rowY, 15, ink, 'black')];
    if (!max) {
      const arrow = kit.icon(face, 'arrow-right', 0, rowY, 12, orange);
      values.push(arrow, kit.label(face, vaultStat(id, rank + 1), 0, rowY, 15, orange, 'black'));
    }
    const valuesWidth = placeInline(values, inlineX(width, 301), rowY, 6, rtl ? 0 : 1);
    if (rtl && values.length > 1) {
      values[1].anchor.x = 1;
      values[1].scale.x *= -1;
    }
    fit(kit.label(face, t(vaultCopy[id].stat), inlineX(width, 57), rowY, 13, ink, false, textAnchor),
      statWidth - 44 - valuesWidth - 16);

    if (!max) this.buyWell(this.detail, detailBuyY, id, false, t('Upgrade to level {level}', { level: rank + 1 }));
    input.end();
  }

  /** The purchase: what it does above a green gem button. A tap without enough gems opens the gem shop. */
  private buyWell(dialog: HudDialog, y: number, id: VaultId, unlock: boolean, caption: string) {
    const { kit, game } = this, { face, input } = dialog;
    const price = game.vault.price(id);
    if (!price) return;
    const free = price.compareTo(BigNumber.ZERO) === 0;
    const enough = !game.data.gems.lessThen(price);
    this.well(face, y, buyHeight);
    const message = this.failed === id ? t('Could not save your choice. Please try again.') : caption;
    fit(kit.label(face, message, width / 2, y + 16.5, 15, ink, true, .5), wellWidth - 16);
    const top = y + buttonY;
    const button = kit.dialogButton(face, 'buy', buttonX, top, buttonWidth, buttonFace, false);
    const amount = price.toIntegerString();
    const centerY = top + buttonFace / 2;
    const value = kit.label(button.face, free ? t('Free') : amount, width / 2, centerY, 16, enough ? button.color : shortOnDark, true, .5);
    if (!free) placeInline([kit.icon(button.face, 'gem', 0, 0, 16, 0xffffff), value], width / 2, centerY, 1, .5);
    else fit(value, buttonWidth - 20);
    input.set('vault-buy', { x: buttonX, y: top, width: buttonWidth, height: buttonFace + 4 }, {
      label: free ? t('Free') : t(unlock ? 'Unlock for {amount} gems' : 'Upgrade for {amount} gems', { amount }),
      press: button.press, activate: () => this.purchase(id, unlock),
    });
  }

  private purchase(id: VaultId, unlock: boolean) {
    const { vault, data } = this.game, price = vault.price(id);
    if (!price || !vault.available || (unlock && vault.next !== id)) return this.draw();
    if (data.gems.lessThen(price)) {
      this.game.inventory.miniOffers.noteGemShortage(price);
      return this.openGems();
    }
    try {
      this.failed = vault.buy(id) ? undefined : id;
    } catch (error) {
      console.error('Vault purchase could not be saved', error);
      this.failed = id;
    }
    if (!this.failed) playSound('upgrade');
    this.draw();
    if (!this.failed && unlock) this.collection.input.focus('vault-' + id);
    else if (!vault.price(id)) this.detail.input.focus('close');
  }

  destroy() {
    this.entryInput.destroy();
    this.entry.destroy({ children: true });
    this.detail.destroy();
    this.collection.destroy();
    this.root.destroy();
  }
}
