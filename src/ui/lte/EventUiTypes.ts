import type { Texture, Container } from 'pixi.js';
import type { LteAnalytics } from '../../analytics/LteAnalytics';
import type { WebGPURenderer } from 'three/webgpu';
import type { EventContent } from '../../lte/content/types';
import type { AwardInbox } from '../../lte/awards/AwardInbox';
import type { EventEntryState } from '../../lte/eventEntry';
import type { StandingsResponse } from '../../lte/contract/competition';
import type { EventReadModel } from '../../lte/economy/EventReadModel';
import type { EntryPhase } from '../../lte/EventEntryFlow';
import type { HudEffects } from '../../vfx/HudEffects';
import type { HudKit } from '../HudKit';

export type EventGoto =
  | 'quests'
  | 'earn-rings'
  | `station:${string}`
  | 'managers'
  | `manager:${string}`
  | 'station-cards'
  | 'shop:boxes'
  | 'shop:cards'
  | 'shop:blue-cash'
  | 'shop:time'
  | 'shop:gems'
  | 'trade'
  | 'leaderboard'
  | 'stages';

export interface EventDetails {
  id: string;
  name: string;
  description: string;
  icon?: Texture;
  header?: Texture;
  content?: EventContent;
  stagesReached: number;
  place?: number;
  seconds: number;
}

export interface EventScreenSource {
  storage: Storage;
  /** The HUD's renderer, which draws reward cards for the box reveal's carton. */
  uiRenderer: import('pixi.js').Renderer;
  playerMenu?: import('../player/PlayerMenu').PlayerMenu;
  inspectManager: import('../rewards/RewardDetails').InspectManager;
  syncStage?(id: string): Promise<void>;
  prepare?(id: string): void;
  presentAwards?(applied: readonly import('../../lte/awards/applyAwardItems').AppliedItem[]): void;
  details(id: string): EventDetails | undefined;
  inbox: AwardInbox;
  standings(id: string): Promise<StandingsResponse>;
  refreshResults?(): void;
  resultsSeen?(id: string): void;
}

export interface CampaignEventOptions extends EventScreenSource {
  analytics?: Pick<LteAnalytics, 'available'|'briefingOpen'>;
  kit: HudKit;
  fx: HudEffects;
  entry(): EventEntryState;
  stale(): boolean;
  phase(): EntryPhase;
  prepareEntry(id: string): void;
  retry(): void;
  enter(id: string): void;
  closeBriefing?(): void;
  olderResults?(id: string): string | undefined;
}

export interface EventPlayControls {
  readonly dock: import('./eventDockLayout').EventDockLayout;
  entries: Container;
  root: Container;
  taps: {
    balloon?(until: number): void;
    markerAt(x: number, y: number): number | undefined;
    open(index: number): void;
    dismiss(): void;
    fieldActionAt?(x: number, y: number): (() => void) | undefined;
  };
  goto(id: EventGoto): void;
  busy: boolean;
  revealing?: boolean;
  showingBox?: boolean;
  dismiss(): void;
  destroy(): void;
  update(dt: number, height: number, scale: number, top: number, bottom: number, blocked: boolean): void;
  beforeWorldRender?(renderer: WebGPURenderer, dt: number): void;
  renderOverlayScene?(renderer: WebGPURenderer, dt: number): boolean;
}

export interface EventHudOptions extends EventScreenSource {
  id: string;
  host: HTMLElement;
  kit: HudKit;
  fx: HudEffects;
  play: EventPlayControls;
  http: import('../../lte/net/LteHttp').LteHttp;
  world: import('../../game/World').World;
  serverNow(): number;
  onPlace(place: number): void;
  model(): EventReadModel;
  goHome(): void;
  saveError?(): boolean;
  retrySave?(): void;
  lendEffects(root: Container): () => void;
  away: import('../AwayCard').AwayCardSource;
}
