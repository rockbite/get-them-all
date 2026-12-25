import { assignRemoteConfig, type RemoteConfigDocument } from '../lte/contract/remoteConfig';
import { validCountry } from '../shared/countries';
import { campaignTabOrderKey, defaultCampaignTabs, parseCampaignTabs, campaignRankLimit, type CampaignTab, type CampaignRankPage } from '../shared/campaignLeaderboard';
import type { LteHttp } from '../lte/net/LteHttp';

interface Progress {
  location: number;
  levelIndex: number;
  stations: readonly number[];
  revision: number;
  country?: string;
}

/** The HUD tile rereads the player's place this often. Opening the leaderboard refreshes it sooner. */
const placeRefreshMs = 10 * 60_000;

/** Publish a small campaign checkpoint independently of cloud-backup enrollment. */
export class CampaignRanks {
  private sent = '';
  private pending?: Promise<void>;
  /** The player's place on the leaderboard's opening tab, for the HUD tile. Unknown until standings arrive. */
  place?: number;
  private placeDue = 0;
  private placing = false;

  constructor(private http: LteHttp, private read: () => Progress | undefined, private syncProfile: () => Promise<void>) {}

  start(signal: AbortSignal) {
    const tick = () => {
      if (!document.hidden && navigator.onLine) void this.publish().catch(() => {});
    };
    const timer = setInterval(tick, 30_000);
    signal.addEventListener('abort', () => clearInterval(timer), { once: true });
    window.addEventListener('online', tick, { signal });
    document.addEventListener('visibilitychange', tick, { signal });
    tick();
  }

  private async publish() {
    await this.pending;
    if (this.pending) return this.pending;
    const progress = this.read();
    if (!progress) {
      this.sent = '';
      return;
    }
    if (!validCountry(progress.country)) delete progress.country;
    // An ordinary backup advances revision without changing standings. Keep the
    // revision on the wire for reset checks. Restore/reset recreate this publisher.
    const key = JSON.stringify([this.http.currentPlayerId, progress.location,
      progress.levelIndex, progress.stations, progress.country]);
    if (key === this.sent) return;
    this.pending = this.http.account('PUT', '/campaign-progress', progress)
      .then(() => { this.sent = key; })
      .finally(() => { this.pending = undefined; });
    return this.pending;
  }

  /** Keeps `place` fresh while the leaderboard tile shows. Cheap to call every frame. */
  refreshPlace(now = Date.now()) {
    if (this.placing || now < this.placeDue || document.hidden || !navigator.onLine || !this.read()) return;
    this.placing = true;
    this.placeDue = now + placeRefreshMs;
    void this.tabOrder().then(order => this.page(0, undefined, order[0])).catch(() => {}).finally(() => { this.placing = false; });
  }

  private lastLayout?: { player: string; tabs: readonly CampaignTab[] };

  async tabOrder(): Promise<readonly CampaignTab[]> {
    let timeout: ReturnType<typeof setTimeout> | undefined;
    try {
      const doc = await Promise.race([
        this.http.request<RemoteConfigDocument & { playerId: string }>('GET', '/v1/remote-config?objects=1&strings=1'),
        new Promise<never>((_, reject) => { timeout = setTimeout(() => reject(Error('Config timeout')), 2500); }),
      ]);
      if (doc.playerId === this.http.currentPlayerId) {
        const entry = doc.entries.find(e => e.key === campaignTabOrderKey);
        const tabs = (entry && parseCampaignTabs(assignRemoteConfig(entry, doc.playerId).value)) ?? defaultCampaignTabs;
        this.lastLayout = { player: doc.playerId, tabs };
        return tabs;
      }
    } catch {
      // A slow or offline config service should not prevent opening the leaderboard.
    } finally {
      clearTimeout(timeout);
    }
    if (this.lastLayout && this.lastLayout.player === this.http.currentPlayerId) return this.lastLayout.tabs;
    return defaultCampaignTabs;
  }

  async page(offset: number, snapshot?: string, tab: CampaignTab = 'global') {
    // Standings remain readable if this device has an outstanding save conflict.
    if (!offset) {
      await this.syncProfile();
      await this.publish().catch(() => {});
    }
    const query = new URLSearchParams({ tab, offset: String(offset), limit: String(campaignRankLimit) });
    if (snapshot) query.set('snapshot', snapshot);
    const page = await this.http.account<CampaignRankPage>('GET', '/campaign-leaderboard?' + query);
    // The tile shows the place the player meets first on opening the leaderboard.
    if (!offset && tab === (this.lastLayout?.tabs ?? defaultCampaignTabs)[0]) {
      this.place = page.self?.place;
      this.placeDue = Date.now() + placeRefreshMs;
    }
    return page;
  }
}
