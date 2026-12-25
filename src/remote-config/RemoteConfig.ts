import { difficultyKey, isDifficultyVariant, normalDifficulty } from '../lte/contract/difficultyVariant';
import { premiumStarterPackKey, premiumStarterPackSchema, type PremiumStarterPackConfig } from '../lte/contract/premiumStarterPack';
import { mutationKey, type BalanceArtifact } from '../game-data/balance/contracts';
import { activeBalance, activeBalanceArtifact } from '../game-data/balance/runtime';
import {
  assignRemoteConfig,
  type RemoteConfigDocument,
  type RemoteConfigMembership,
  type RemoteConfigValue,
} from '../lte/contract/remoteConfig';

/** A resolved snapshot for one launch. A correctly typed feature read records first use. */
export class RemoteConfig {
  private values = new Map<string, { value: RemoteConfigValue; membership?: RemoteConfigMembership }>();
  private used = new Set<string>();
  private onUse?: (group: RemoteConfigMembership) => void;
  private premiumStarter?: PremiumStarterPackConfig;
  analyticsGroups?: string;
  balanceArtifact?: BalanceArtifact;

  activate(
    document: RemoteConfigDocument,
    playerId: string,
    onUse?: (group: RemoteConfigMembership) => void,
  ) {
    this.values.clear();
    this.used.clear();
    this.premiumStarter = undefined;
    this.balanceArtifact = undefined;
    this.onUse = onUse;
    const memberships: RemoteConfigMembership[] = [];
    const analytics: Record<string, string> = {};
    for (const entry of document.entries) {
      const { value, group } = assignRemoteConfig(entry, playerId);
      if (entry.key === mutationKey) this.balanceArtifact = entry.artifact;
      if (entry.key === premiumStarterPackKey && entry.kind === 'object') {
        this.premiumStarter = premiumStarterPackSchema.safeParse(value).data;
      }
      const membership = group ? { key: entry.key, test: entry.test, group } : undefined;
      if (membership) {
        memberships.push(membership);
        analytics[entry.experiment ? `experiment#${entry.experiment}` : `${entry.key}#${entry.test}`] = membership.group;
      }
      this.values.set(entry.key, { value, membership });
    }
    this.analyticsGroups = memberships.length
      ? JSON.stringify(analytics)
      : undefined;
    return memberships;
  }
  /** Set a playtest default while preserving an assigned experiment group's value. */
  setUnassignedFlag(key: string, value: boolean) {
    if (!this.values.get(key)?.membership) this.values.set(key, { value });
  }
  flag(key: string, fallback: boolean): boolean {
    return this.read(key, fallback);
  }
  number(key: string, fallback: number): number {
    return this.read(key, fallback);
  }
  string(key: string, fallback = ''): string {
    return this.read(key, fallback);
  }
  balloonFormula(): 'default' | 'eatventure' {
    return this.string('balloon_formula').trim().toLowerCase() === 'eatventure' ? 'eatventure' : 'default';
  }
  difficulty() {
    if (activeBalanceArtifact()) return activeBalance().difficulty;
    const value = this.values.get(difficultyKey)?.value;
    if (!isDifficultyVariant(value)) return normalDifficulty;
    this.markUsed(difficultyKey);
    return value;
  }
  premiumStarterPack() {
    if (this.premiumStarter) this.markUsed(premiumStarterPackKey);
    return this.premiumStarter;
  }
  private read<T extends boolean | number | string>(key: string, fallback: T): T {
    const item = this.values.get(key);
    if (!item || typeof item.value !== typeof fallback) return fallback;
    this.markUsed(key);
    return item.value as T;
  }
  private markUsed(key: string) {
    const membership = this.values.get(key)?.membership;
    if (membership && !this.used.has(key)) {
      this.used.add(key);
      this.onUse?.(membership);
    }
  }
  /** Called only after the materialized runtime and resumed run were installed successfully. */
  balanceApplied() { this.markUsed(mutationKey); }
}
export const dailyQuestsFlag = 'daily_quests_enabled';
export const remoteConfig = new RemoteConfig();
