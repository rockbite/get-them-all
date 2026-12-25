import type { Renderer, Texture } from 'pixi.js';
import { localeRevision, t } from '../localization';
import { currentMonsterSkin } from '../lte/content/currentMonsterSkin';
import { eventIconTexture } from '../lte/content/eventIconTexture';
import { eventEntryArt } from '../lte/content/eventEntryFrames';
import { formatEventTime } from '../lte/formatEventTime';
import type { HudKit } from '../ui/HudKit';
import { EventEntryButton } from '../ui/lte/EventEntryButton';

/** Show the development fixture on the current campaign HUD when there is no calendar tile. */
export class OfflineEventEntry extends EventEntryButton {
  private icon?: Texture;
  private requestedIcon = false;
  private locale = -1;

  constructor(kit: HudKit, private readonly renderer: Renderer, private readonly unlocked: () => boolean) {
    super(kit, () => {
      const url = new URL(location.href);
      url.searchParams.set('ltePreview', 'briefing');
      location.assign(url);
    });
    this.root.visible = false;
  }

  update(y: number, liveTileVisible: boolean, interactive: boolean) {
    this.root.visible = !liveTileVisible && this.unlocked();
    if (!this.root.visible) return;
    this.root.y = y;
    this.root.interactiveChildren = interactive;
    if (this.locale !== localeRevision()) {
      this.locale = localeRevision();
      this.set(t('Monster Evacuation'), formatEventTime(2 * 86400), true, false, this.icon);
    }
    if (!this.requestedIcon) {
      this.requestedIcon = true;
      void this.loadIcon().catch(error => console.warn('Offline event preview icon unavailable', error));
    }
  }

  private async loadIcon() {
    const { id, version } = currentMonsterSkin;
    const art = await eventEntryArt(id, async () => {
      const response = await fetch('/__lte/content/skin/' + id + '/' + version + '/assets/icon.webp');
      if (!response.ok) throw Error('Preview icon HTTP ' + response.status);
      return response.blob();
    });
    const icon = await eventIconTexture(art, this.renderer, id);
    if (this.root.destroyed) { icon.destroy(true); return; }
    this.icon = icon;
    this.locale = -1;
  }

  override destroy() {
    super.destroy();
    this.icon?.destroy(true);
  }
}
