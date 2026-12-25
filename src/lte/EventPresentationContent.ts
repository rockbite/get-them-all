import { t } from '../localization';
import type { SkinHeading } from './content/skinCopy';
import { skinDescription, skinName } from './content/skinText';
import { Texture, type Renderer } from 'pixi.js';
import { eventIconTexture } from './content/eventIconTexture';
import { eventEntryArt } from './content/eventEntryFrames';
import { ContentLoadError } from './content/PackageFiles';
import { captureCrash } from '../platform/crash/CrashReporting';
import type { EventDetails } from '../ui/lte/EventUiTypes';
import type { EventContentLoader } from './content/EventContentLoader';
import type { EventContent } from './content/types';
import type { ContentRef, OccurrenceDescriptor } from './contract/calendar';
import type { EventCalendar } from './net/EventCalendar';
import { LteError } from './net/LteHttp';
import { compareScores } from './contract/competition';

type CardPart = 'icon' | 'header' | 'content';

interface Card {
  id: string;
  skin: ContentRef;
  endsAt: string;
  occurrence?: OccurrenceDescriptor;
  heading?: SkinHeading;
  icon?: Texture;
  header?: Texture;
  content?: EventContent;
  acceptedScore?: string;
  acceptedStage?: number;
  loading: Set<CardPart>;
  failed: Set<CardPart>;
  updateRequired?: boolean;
  refreshedAfter404?: boolean;
  iconRetry?: { delayMs: number; at: number };
}

/** Owns the decoded skin textures for currently advertised occurrences. */
export class EventPresentationContent {
  private readonly cards = new Map<string, Card>();
  constructor(
    private readonly loader: EventContentLoader,
    private readonly renderer: Renderer,
    private readonly calendar?: Pick<EventCalendar, 'pendingRefresh' | 'refresh'>,
  ) {
    renderer.canvas.addEventListener('webglcontextrestored', this.restoreIcons);
  }

  readonly restoreIcons = () => {
    for (const card of this.cards.values()) {
      if (card.iconRetry?.at !== Infinity) card.iconRetry = undefined;
      card.icon?.destroy(true);
      card.icon = undefined;
    }
  };

  remember(occurrence: OccurrenceDescriptor) {
    let card = this.cards.get(occurrence.id);
    if (card?.occurrence?.revision === occurrence.revision) {
      card.occurrence = occurrence;
      return card;
    }
    if (card) this.drop(card);
    card = { occurrence, id:occurrence.id, endsAt:occurrence.endsAt, skin:occurrence.skin, loading: new Set(), failed: new Set() };
    this.cards.set(occurrence.id, card);
    return card;
  }

  rememberAward(id: string, skin: ContentRef, endsAt: string) {
    if (!this.cards.has(id)) this.cards.set(id, {id,skin,endsAt,loading:new Set(),failed:new Set()});
  }

  reconcile(occurrences: readonly OccurrenceDescriptor[], awardIds: readonly string[]) {
    const keep = new Set([...occurrences.map(o => o.id), ...awardIds]);
    for (const [id, card] of this.cards) {
      if (!keep.has(id)) {
        this.cards.delete(id);
        this.drop(card);
      }
    }
    for (const occurrence of occurrences) this.remember(occurrence).failed.clear();
  }

  private drop(card: Card) {
    card.icon?.destroy(true);
    card.header?.destroy(true);
  }

  private async fetch(card: Card, part: CardPart) {
    if (card[part] || card.loading.has(part) || card.failed.has(part)) return;
    card.loading.add(part);
    try {
      // Even a recent saved calendar can advertise a cancelled event. Let the
      // pending refresh reconcile cards first. Offline keeps the last known card.
      const pending = card.occurrence && this.calendar?.pendingRefresh;
      if (pending) {
        await pending.catch(() => {});
        if (this.cards.get(card.id) !== card) return;
      }
      if (part === 'content') {
        if (card.occurrence) card.content = await this.loader.load(card.occurrence);
        return;
      }
      if (part === 'header') {
        const bitmap = await createImageBitmap(await this.loader.header(card.skin));
        if (this.cards.get(card.id) === card) card.header = Texture.from(bitmap);
        else bitmap.close();
        return;
      }
      const { skin, icon } = await this.loader.loadCard(card.skin);
      if (this.cards.get(card.id) !== card) return;
      card.heading = skin;
      const art = await eventEntryArt(card.skin.id, async () => icon);
      const texture = await eventIconTexture(art, this.renderer, card.skin.id);
      if (this.cards.get(card.id) !== card) {
        texture.destroy(true);
        return;
      }
      card.icon = texture;
      card.iconRetry = undefined;
    } catch (error) {
      if (this.cards.get(card.id) !== card) return;
      // All three parts can share a skin request. Recheck the schedule just
      // once per revision and let the replacement card use its own content pins.
      if (card.occurrence && this.calendar && error instanceof ContentLoadError &&
          error.cause instanceof LteError && error.cause.status === 404) {
        const refresh = card.refreshedAfter404 ? this.calendar.pendingRefresh : this.calendar.refresh('rejected');
        card.refreshedAfter404 = true;
        await refresh?.catch(() => {});
        if (this.cards.get(card.id) !== card) return;
        // Keep reporting a broken current icon, but wait for reconciliation to retry.
        if (part === 'icon') card.failed.add(part);
      }
      if (error instanceof ContentLoadError && error.reason === 'update-required') card.updateRequired = true;
      if (part === 'icon') this.recordIconFailure(card, error);
      else card.failed.add(part);
    } finally {
      card.loading.delete(part);
    }
  }

  private recordIconFailure(card: Card, error: unknown) {
    const reason = error instanceof ContentLoadError ? error.reason : 'image';
    const permanent = reason === 'invalid' || reason === 'update-required';
    const delayMs = Math.min(30_000, (card.iconRetry?.delayMs ?? 500) * 2);
    card.iconRetry = { delayMs, at: permanent ? Infinity : performance.now() + delayMs };
    captureCrash(error, { level: 'warning', mechanism: 'event-icon',
      tags: { occurrence: card.id, skin: card.skin.id, skin_version: String(card.skin.version), reason } });
  }

  header(id: string) { return this.cards.get(id)?.header; }

  prepare(id: string) {
    const card = this.cards.get(id);
    if (card) {
      if (card.occurrence) void this.fetch(card, 'content');
      void this.fetch(card, 'header');
    }
  }

  rememberScore(id: string, score: string) {
    const card = this.cards.get(id);
    if (!card || (card.acceptedScore !== undefined && compareScores(score, card.acceptedScore) <= 0)) return;
    card.acceptedScore = score;
    card.acceptedStage = undefined;
  }

  details(id: string, nowMs: number, stagesReached: number, place?: number): EventDetails | undefined {
    const card = this.cards.get(id);
    if (!card) return;
    if (!card.icon && !card.loading.has('icon') && !card.failed.has('icon') &&
        (!card.iconRetry || performance.now() >= card.iconRetry.at))
      void this.fetch(card, 'icon');
    const heading = card.heading ?? card.content?.skin ?? card.occurrence?.heading;
    if (!heading && !card.updateRequired) return;
    if (card.acceptedStage === undefined && card.content && card.acceptedScore !== undefined) {
      const score = card.acceptedScore;
      card.acceptedStage = card.content.stages.filter(stage => compareScores(score, stage.threshold) >= 0).length;
    }
    return {
      id, name: heading ? skinName(heading) : t('New event'),
      description: heading ? skinDescription(heading) : '',
      icon: card.icon, header: card.header, content: card.content, stagesReached: Math.max(stagesReached, card.acceptedStage ?? 0), place,
      seconds: Math.max(0, Math.ceil((Date.parse(card.endsAt) - nowMs) / 1000)),
    };
  }

  needsUpdate(id: string) { return !!this.cards.get(id)?.updateRequired; }

  destroy() {
    this.renderer.canvas.removeEventListener('webglcontextrestored', this.restoreIcons);
    for (const card of this.cards.values()) this.drop(card);
    this.cards.clear();
  }
}
