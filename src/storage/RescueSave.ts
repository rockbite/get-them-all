import { BigNumber } from '../game-data/BigNumber';
import { rescueLayout, rescueLayouts, rescueMaximumReward, rescueMinimumReward, rescueSurvivorCount, type RescueLayout } from '../game/minigame/RescueLayout';
import { trainQuest, trainQuestCost, trainQuests } from '../game/build/TrainQuests';
import { parkAttraction, parkAttractions } from '../game/park/ParkCatalog';
import { validName } from '../lte/contract/publicProfile';
import { AccountEpoch } from './accountEpoch';
import { clearPlayerSave, playerSaveKey, SAVE_KEY } from './playerSaveScope';
import { freshParkProgress, readParkProgress, type ParkProgress } from './parkSave';

export const RESCUE_SAVE_KEY = playerSaveKey('rescue');
export type RescueLevelStatus = 'locked' | 'available' | 'completed';

/** `rescued` is stored only where rewards change with time, so gems alone cannot tell how many people were saved. */
interface LevelProgress { best: string; completed: boolean; rescued?: number }
interface BuildProgress { completed: number; pending: number | null; introSeen: boolean }
interface RescueSavePayload {
  version: 1;
  updatedAtMs: number;
  data: {
    profile: { name: string };
    gems: string;
    puzzles: Record<string, LevelProgress>;
    tutorials: { rescueIntroViews: number; woodenDoorIntroSeen?: true; vipIntroSeen?: true };
    build: BuildProgress;
    park: ParkProgress;
  };
}

const freshSave = (): RescueSavePayload => ({ version: 1, updatedAtMs: 0, data: {
  profile: { name: '' }, gems: '0', puzzles: {}, tutorials: { rescueIntroViews: 0 },
  build: { completed: 0, pending: null, introSeen: false },
  park: freshParkProgress(),
} });

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error('Invalid Rescue save');
  return value as Record<string, unknown>;
}

function amount(value: unknown) {
  if (typeof value !== 'string') throw Error('Invalid saved Rescue amount');
  const parsed = BigNumber.fromSaveString(value);
  // compareTo normalizes the mutable BigNumber; validate save text before any arithmetic.
  if (value.startsWith('-') || parsed.toSaveString() !== value)
    throw Error('Invalid saved Rescue amount');
  return parsed;
}

/** The VIP and two-color levels moved between numbers while levels were added. A result saved under a number that now
 * belongs to the other kind of level keeps its rescued people. */
function matchRewardKind(layout: RescueLayout, progress: Record<string, unknown>) {
  const { rescued, ...rest } = progress, total = rescueSurvivorCount(layout);
  if (layout.vipReward) {
    if (rescued !== undefined) return progress;
    const people = amount(progress.best).toNativeInt();
    if (people > total || progress.completed && people !== total) throw Error('Invalid saved Rescue progress');
    return { ...rest, rescued: people, ...(progress.completed ? { best: rescueMinimumReward(layout).toSaveString() } : {}) };
  }
  // Level 26 had twelve people before it grew to sixteen. A full rescue of the smaller board stays a full rescue.
  if (layout.id === 26 && rescued === undefined && progress.completed && amount(progress.best).toNativeInt() === 12)
    return { ...progress, best: rescueMinimumReward(layout).toSaveString() };
  if (typeof rescued !== 'number') return progress;
  if (!Number.isInteger(rescued) || rescued < 0 || rescued > total) throw Error('Invalid saved Rescue progress');
  return { ...rest, best: new BigNumber(layout.rewardPerSurvivor).mul(new BigNumber(String(rescued))).toSaveString() };
}

/** The removed level 27 had twelve people and always opened with an introduction of its own, which marked the save. */
function playedRemovedLevel(progress: Record<string, unknown>, tutorials: Record<string, unknown>) {
  return tutorials.glassDoorIntroSeen !== undefined
    || progress.completed === true && amount(progress.best).toNativeInt() === 12;
}

function readBuild(value: unknown): BuildProgress {
  // Existing Rescue-only saves gain a fresh train without forcing the new first-run sequence.
  if (value === undefined) return { completed: 0, pending: null, introSeen: true };
  const build = record(value), completed = build.completed, pending = build.pending;
  if (typeof completed !== 'number' || !Number.isInteger(completed) || completed < 0 || completed > trainQuests.length
    || typeof build.introSeen !== 'boolean'
    || pending !== null && (typeof pending !== 'number' || !Number.isInteger(pending)
      || pending !== completed + 1 || pending > trainQuests.length)) throw Error('Invalid saved Build progress');
  return { completed, pending: pending as number | null, introSeen: build.introSeen };
}

/** Missing data is first run; malformed or newer data must never silently erase progress. */
function readSave(raw: string | null): RescueSavePayload {
  if (raw === null) return freshSave();
  const saved = record(JSON.parse(raw));
  if (saved.version !== 1) throw Error('Unsupported Rescue save version');
  if (typeof saved.updatedAtMs !== 'number' || !Number.isSafeInteger(saved.updatedAtMs) || saved.updatedAtMs < 0)
    throw Error('Invalid Rescue save timestamp');
  const data = record(saved.data), profile = record(data.profile), tutorials = record(data.tutorials);
  if (typeof profile.name !== 'string' || profile.name !== '' && !validName(profile.name))
    throw Error('Invalid saved Rescue profile');
  const views = tutorials.rescueIntroViews;
  if (typeof views !== 'number' || !Number.isInteger(views) || views < 0 || views > 2)
    throw Error('Invalid saved Rescue tutorial progress');
  // Absent in saves from before level 11.
  const doorSeen = tutorials.woodenDoorIntroSeen;
  if (doorSeen !== undefined && doorSeen !== true) throw Error('Invalid saved Rescue tutorial progress');
  // Absent in saves from before level 21 explained its red hats.
  const vipSeen = tutorials.vipIntroSeen;
  if (vipSeen !== undefined && vipSeen !== true) throw Error('Invalid saved Rescue tutorial progress');
  amount(data.gems);
  const puzzles: Record<string, LevelProgress> = {};
  for (const [key, value] of Object.entries(record(data.puzzles))) {
    if (!/^[1-9]\d*$/.test(key)) throw Error('Invalid saved Rescue level');
    // An earlier level 27 was removed. Its result does not count for the present one; its gems stay in the balance.
    if (key === '27' && playedRemovedLevel(record(value), tutorials)) continue;
    const layout = rescueLayout(Number(key)), progress = matchRewardKind(layout, record(value)), best = amount(progress.best);
    const maximum = rescueMaximumReward(layout);
    if (typeof progress.completed !== 'boolean' || best.compareTo(maximum) > 0
      || progress.completed && best.compareTo(rescueMinimumReward(layout)) < 0) throw Error('Invalid saved Rescue progress');
    const { rescued } = progress, total = rescueSurvivorCount(layout);
    if (layout.vipReward ? typeof rescued !== 'number' || !Number.isInteger(rescued) || rescued < 0 || rescued > total
      || progress.completed && rescued !== total : rescued !== undefined) throw Error('Invalid saved Rescue progress');
    puzzles[key] = { best: progress.best as string, completed: progress.completed,
      ...(typeof rescued === 'number' ? { rescued } : {}) };
  }
  let reachable = true;
  for (const layout of rescueLayouts) {
    const progress = puzzles[layout.id];
    if (!reachable && progress) throw Error('Invalid saved Rescue unlock sequence');
    if (!progress?.completed) reachable = false;
  }
  return { version: 1, updatedAtMs: saved.updatedAtMs, data: {
    profile: { name: profile.name }, gems: data.gems as string, puzzles,
    tutorials: { rescueIntroViews: views, ...(doorSeen ? { woodenDoorIntroSeen: doorSeen } : {}),
      ...(vipSeen ? { vipIntroSeen: vipSeen } : {}) },
    build: readBuild(data.build),
    park: readParkProgress(data.park),
  } };
}

/** Standalone player state; each mutation is persisted before becoming visible to gameplay. */
export class RescueSave {
  revision = 0;
  private balance: BigNumber;
  private happinessBalance: BigNumber;
  private unlockedAttractions: readonly number[];
  private rescuedPopulation = 0;
  private payload: RescueSavePayload;
  private raw: string | null;
  private epoch: AccountEpoch;

  constructor(private readonly storage: Storage) {
    this.epoch = new AccountEpoch(storage);
    this.raw = storage.getItem(RESCUE_SAVE_KEY);
    this.payload = readSave(this.raw);
    this.balance = BigNumber.fromSaveString(this.payload.data.gems);
    this.happinessBalance = BigNumber.fromSaveString(this.payload.data.park.happiness);
    this.unlockedAttractions = this.completedAttractions();
    this.refreshPopulation();
  }

  get gems() { return this.balance; }
  get happiness() { return this.happinessBalance; }
  get parkUnlocked() { return this.unlockedAttractions; }
  parkParts(id: number) { return this.payload.data.park.parts[parkAttraction(id).key] ?? 0; }
  private completedAttractions() {
    return Object.freeze(parkAttractions.filter(a => this.parkParts(a.id) === a.parts.length).map(a => a.id));
  }
  get parkPopulation() { return this.rescuedPopulation; }
  get profileName() { return this.payload.data.profile.name; }
  get needsRescueIntro() { return this.payload.data.tutorials.rescueIntroViews < 2; }
  get needsWoodenDoorIntro() { return !this.payload.data.tutorials.woodenDoorIntroSeen; }
  get needsVipIntro() { return !this.payload.data.tutorials.vipIntroSeen; }
  get buildCompleted() { return this.payload.data.build.completed; }
  get buildPending() { return this.payload.data.build.pending; }
  get needsBuildIntro() { return !this.payload.data.build.introSeen; }
  get completedCount() {
    let count = 0;
    for (const level of rescueLayouts) if (this.payload.data.puzzles[level.id]?.completed) count++;
    return count;
  }

  status(id: number): RescueLevelStatus {
    rescueLayout(id);
    if (this.payload.data.puzzles[id]?.completed) return 'completed';
    for (const layout of rescueLayouts) {
      if (layout.id === id) return 'available';
      if (!this.payload.data.puzzles[layout.id]?.completed) return 'locked';
    }
    throw Error('Unknown rescue puzzle: ' + id);
  }

  /** Writes into a caller-owned amount; presentation cannot alter the permanent best. */
  best(id: number, out: BigNumber) {
    rescueLayout(id);
    const saved = this.payload.data.puzzles[id]?.best;
    return out.set(saved === undefined ? BigNumber.ZERO : BigNumber.fromSaveString(saved));
  }

  /** The saved reward is converted back to the authored, bounded survivor count. */
  bestRescued(id: number): number | undefined {
    const layout = rescueLayout(id), saved = this.payload.data.puzzles[id];
    if (!saved) return undefined;
    if (saved.rescued !== undefined) return saved.rescued;
    const count = BigNumber.pool(), reward = BigNumber.pool();
    try {
      this.best(id, count);
      reward.set(new BigNumber(layout.rewardPerSurvivor));
      return count.div(reward).round().toNativeInt();
    } finally { count.free(); reward.free(); }
  }

  /** A visit's best pays only its improvement. Only an actual full rescue marks completion. */
  settle(id: number, total: BigNumber, completed: boolean, rescued?: number) {
    this.requireCurrent();
    const layout = rescueLayout(id), maximum = rescueMaximumReward(layout), people = rescueSurvivorCount(layout);
    if (this.status(id) === 'locked') throw Error('Rescue level is locked');
    const savedTotal = total.toSaveString();
    amount(savedTotal);
    if (typeof completed !== 'boolean' || total.compareTo(maximum) > 0
      || completed && total.compareTo(rescueMinimumReward(layout)) < 0) throw Error('Invalid Rescue result');
    const count = !layout.vipReward ? undefined : completed ? people : rescued;
    if (layout.vipReward && (count === undefined || !Number.isInteger(count) || count < 0 || count > people))
      throw Error('Invalid Rescue result');
    const previous = this.best(id, BigNumber.pool()), extra = BigNumber.pool(), wallet = BigNumber.pool();
    try {
      const paid = total.compareTo(previous) > 0;
      const old = this.payload.data.puzzles[id];
      // Remember a first zero-rescue attempt so the map can distinguish it from an unplayed level.
      const saved = count === undefined ? undefined : Math.max(count, old?.rescued ?? 0);
      if (old && !paid && (!completed || old.completed) && saved === old.rescued) return false;
      extra.set(total).sub(previous);
      const next = this.copy();
      next.data.puzzles[id] = {
        best: paid ? savedTotal : previous.toSaveString(), completed: completed || !!old?.completed,
        ...(saved === undefined ? {} : { rescued: saved }),
      };
      if (paid) next.data.gems = wallet.set(this.gems).add(extra).toSaveString();
      this.commit(next);
      return paid;
    } finally { previous.free(); extra.free(); wallet.free(); }
  }

  /** Fixed developer-console grant; uses the same durable wallet transaction as gameplay. */
  addDebugGems() {
    this.requireCurrent();
    const wallet = BigNumber.pool(this.gems);
    try {
      const next = this.copy();
      next.data.gems = wallet.add(new BigNumber('50')).toSaveString();
      this.commit(next);
    } finally { wallet.free(); }
  }

  setProfileName(name: string) {
    this.requireCurrent();
    const normalized = name.trim();
    if (!validName(normalized)) throw Error('Invalid Rescue profile name');
    if (normalized === this.profileName) return;
    const next = this.copy();
    next.data.profile.name = normalized;
    this.commit(next);
  }

  recordRescueIntro() {
    this.requireCurrent();
    if (!this.needsRescueIntro) return;
    const next = this.copy();
    next.data.tutorials.rescueIntroViews++;
    this.commit(next);
  }

  recordWoodenDoorIntro() {
    this.requireCurrent();
    if (!this.needsWoodenDoorIntro) return;
    const next = this.copy();
    next.data.tutorials.woodenDoorIntroSeen = true;
    this.commit(next);
  }

  /** Development shortcut: the wooden door introduction plays again; levels and gems stay. */
  resetWoodenDoorIntro() {
    this.requireCurrent();
    if (this.needsWoodenDoorIntro) return;
    const next = this.copy();
    delete next.data.tutorials.woodenDoorIntroSeen;
    this.commit(next);
  }

  recordVipIntro() {
    this.requireCurrent();
    if (!this.needsVipIntro) return;
    const next = this.copy();
    next.data.tutorials.vipIntroSeen = true;
    this.commit(next);
  }

  /** Development shortcut: the VIP introduction plays again; levels and gems stay. */
  resetVipIntro() {
    this.requireCurrent();
    if (this.needsVipIntro) return;
    const next = this.copy();
    delete next.data.tutorials.vipIntroSeen;
    this.commit(next);
  }

  /** Persist the screen-introduction handoff independently of any puzzle result or Build purchase. */
  recordBuildIntro() {
    this.requireCurrent();
    if (!this.needsBuildIntro) return;
    const next = this.copy();
    next.data.build.introSeen = true;
    this.commit(next);
  }

  /** Gem debit and the resumable interaction are one transaction; repeated taps never pay twice. */
  beginBuildQuest(id: number): boolean {
    this.requireCurrent();
    trainQuest(id);
    if (id <= this.buildCompleted || this.buildPending === id) return false;
    if (this.buildPending !== null || id !== this.buildCompleted + 1) throw Error('Build quest is locked');
    const cost = trainQuestCost(id, BigNumber.pool()), wallet = BigNumber.pool(this.gems);
    try {
      const affordable = wallet.compareTo(cost);
      if (affordable < 0) return false;
      const next = this.copy();
      // BigNumber equality tolerates representational dust; an exact-price purchase must save zero.
      next.data.gems = affordable === 0 ? '0' : wallet.sub(cost).toSaveString();
      next.data.build.pending = id;
      next.data.build.introSeen = true;
      this.commit(next);
      return true;
    } finally { cost.free(); wallet.free(); }
  }

  /** Commit on accepted interaction before its animation, so closing mid-animation preserves the result. */
  completeBuildQuest(id: number): boolean {
    this.requireCurrent();
    trainQuest(id);
    if (id <= this.buildCompleted) return false;
    if (this.buildPending !== id) throw Error('Build quest has not been purchased');
    const next = this.copy();
    next.data.build.completed = id;
    next.data.build.pending = null;
    this.commit(next);
    return true;
  }

  /** Expected part prevents repeated/stale input from buying another stage. Debit and stage commit together. */
  buildParkPart(id: number, expectedPart: string): boolean {
    this.requireCurrent();
    const attraction = parkAttraction(id), count = this.parkParts(id);
    const part = attraction.parts[count];
    if (!part || part.id !== expectedPart) return false;
    const nextAttraction = parkAttractions.find(a => this.parkParts(a.id) < a.parts.length);
    if (nextAttraction?.id !== id) throw Error('Park attraction is locked');
    if (this.parkPopulation < part.requiresPopulation) return false;
    const wallet = BigNumber.pool(attraction.currency === 'gems' ? this.gems : this.happiness);
    const cost = BigNumber.pool(part.cost);
    try {
      const affordable = wallet.compareTo(cost);
      if (affordable < 0) return false;
      const next = this.copy();
      const remaining = affordable === 0 ? '0' : wallet.sub(cost).toSaveString();
      if (attraction.currency === 'gems') next.data.gems = remaining;
      else next.data.park.happiness = remaining;
      next.data.park.parts[attraction.key] = count + 1;
      this.commit(next);
      return true;
    } finally { wallet.free(); cost.free(); }
  }

  /** Developer shortcut: raise the next part of the current attraction without charging for it. */
  addDebugParkPart(id: number) {
    this.requireCurrent();
    const attraction = parkAttraction(id);
    if (parkAttractions.find(a => this.parkParts(a.id) < a.parts.length) !== attraction)
      throw Error('Park attraction is not under construction');
    const next = this.copy();
    next.data.park.parts[attraction.key] = this.parkParts(id) + 1;
    this.commit(next);
  }

  /** The scene batches completed interactions; a failed write leaves its caller-owned grant retryable. */
  grantParkHappiness(grant: BigNumber): boolean {
    this.requireCurrent();
    const encoded = grant.toSaveString();
    amount(encoded);
    if (encoded === '0') return false;
    const wallet = BigNumber.pool(this.happiness);
    try {
      const next = this.copy();
      next.data.park.happiness = wallet.add(grant).toSaveString();
      this.commit(next);
      return true;
    } finally { wallet.free(); }
  }

  /** Explicit developer grant follows the same durable currency path as earned Happiness. */
  addDebugHappiness(grant: BigNumber): boolean { return this.grantParkHappiness(grant); }

  private refreshPopulation() {
    let population = 0;
    for (const layout of rescueLayouts) population += this.bestRescued(layout.id) ?? 0;
    this.rescuedPopulation = population;
  }

  /** The shared namespace reset also invalidates other pages and clears future player-owned systems. */
  reset() {
    this.requireCurrent();
    clearPlayerSave(this.storage, SAVE_KEY);
    this.epoch = new AccountEpoch(this.storage);
    this.raw = null;
    this.payload = freshSave();
    this.balance = new BigNumber();
    this.happinessBalance = new BigNumber();
    this.unlockedAttractions = Object.freeze([]);
    this.rescuedPopulation = 0;
    this.revision++;
  }

  private requireCurrent() {
    this.epoch.requireCurrent();
    if (this.storage.getItem(RESCUE_SAVE_KEY) !== this.raw)
      throw Error('Rescue progress changed in another window. Reopen the game.');
  }

  private copy(): RescueSavePayload { return structuredClone(this.payload); }

  private commit(next: RescueSavePayload) {
    this.requireCurrent();
    next.updatedAtMs = Date.now();
    const raw = JSON.stringify(next);
    this.storage.setItem(RESCUE_SAVE_KEY, raw);
    this.raw = raw;
    this.payload = next;
    this.balance = BigNumber.fromSaveString(next.data.gems);
    this.happinessBalance = BigNumber.fromSaveString(next.data.park.happiness);
    this.unlockedAttractions = this.completedAttractions();
    this.refreshPopulation();
    this.revision++;
  }
}
