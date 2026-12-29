import { BigNumber } from '../game-data/BigNumber';
import { rescueLayout, rescueLayouts, rescueMaximumReward } from '../game/minigame/RescueLayout';
import { trainQuest, trainQuestCost, trainQuests } from '../game/build/TrainQuests';
import { parkAttraction, parkAttractions } from '../game/park/ParkCatalog';
import { validName } from '../lte/contract/publicProfile';
import { AccountEpoch } from './accountEpoch';
import { clearPlayerSave, playerSaveKey, SAVE_KEY } from './playerSaveScope';
import { freshParkProgress, readParkProgress, type ParkProgress } from './parkSave';
import { ParkBuildTutorial, type ParkBuildTutorialStep } from '../tutorial/ParkBuildTutorial';
import { freshRescueTickets, readRescueTickets, regenerateRescueTickets, spendRescueTicket,
  type RescueTickets } from './rescueTickets';

export const RESCUE_SAVE_KEY = playerSaveKey('rescue');
export type RescueLevelStatus = 'locked' | 'available' | 'completed';

interface LevelProgress { best: string; completed: boolean }
const retiredPuzzleKeys: Readonly<Record<number, string>> = { 17: 'delayed-drive', 18: 'crank-decoy' };
interface BuildProgress { completed: number; pending: number | null; introSeen: boolean }
interface RescueSavePayload {
  version: 2;
  updatedAtMs: number;
  data: {
    profile: { name: string };
    gems: string;
    tickets: RescueTickets;
    puzzles: Record<string, LevelProgress>;
    debugAllPuzzlesUnlocked: boolean;
    retiredPuzzles: Record<string, LevelProgress>;
    tutorials: { rescueIntroViews: number; parkBuild: ParkBuildTutorialStep };
    build: BuildProgress;
    park: ParkProgress;
  };
}

const freshSave = (): RescueSavePayload => ({ version: 2, updatedAtMs: 0, data: {
  profile: { name: '' }, gems: '0', puzzles: {}, debugAllPuzzlesUnlocked: false,
  retiredPuzzles: {}, tutorials: { rescueIntroViews: 0, parkBuild: 'waiting' },
  build: { completed: 0, pending: null, introSeen: false },
  park: freshParkProgress(),
  tickets: freshRescueTickets(),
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

function readLevelProgress(value: unknown, maximum: BigNumber): LevelProgress {
  const progress = record(value), best = amount(progress.best);
  if (typeof progress.completed !== 'boolean' || best.compareTo(maximum) > 0
    || progress.completed && best.compareTo(maximum) !== 0) throw Error('Invalid saved Rescue progress');
  return { best: progress.best as string, completed: progress.completed };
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
  if (saved.version !== 1 && saved.version !== 2) throw Error('Unsupported Rescue save version');
  if (typeof saved.updatedAtMs !== 'number' || !Number.isSafeInteger(saved.updatedAtMs) || saved.updatedAtMs < 0)
    throw Error('Invalid Rescue save timestamp');
  const data = record(saved.data), profile = record(data.profile), tutorials = record(data.tutorials);
  if (typeof profile.name !== 'string' || profile.name !== '' && !validName(profile.name))
    throw Error('Invalid saved Rescue profile');
  const views = tutorials.rescueIntroViews;
  if (typeof views !== 'number' || !Number.isInteger(views) || views < 0 || views > 2)
    throw Error('Invalid saved Rescue tutorial progress');
  amount(data.gems);
  const debugAllPuzzlesUnlocked = data.debugAllPuzzlesUnlocked === undefined ? false : data.debugAllPuzzlesUnlocked;
  if (typeof debugAllPuzzlesUnlocked !== 'boolean') throw Error('Invalid saved Rescue debug unlock');
  const puzzles: Record<string, LevelProgress> = {};
  const retiredPuzzles: Record<string, LevelProgress> = {};
  // Both removed experiments paid one gem per survivor, with twelve survivors each.
  const retiredMaximum = new BigNumber('12');
  if (saved.version === 2) for (const [key, value] of Object.entries(record(data.retiredPuzzles))) {
    if (!Object.values(retiredPuzzleKeys).includes(key)) throw Error('Invalid retired Rescue level');
    retiredPuzzles[key] = readLevelProgress(value, retiredMaximum);
  }
  for (const [key, value] of Object.entries(record(data.puzzles))) {
    if (!/^[1-9]\d*$/.test(key)) throw Error('Invalid saved Rescue level');
    const retiredKey = saved.version === 1 ? retiredPuzzleKeys[Number(key)] : undefined;
    if (retiredKey) retiredPuzzles[retiredKey] = readLevelProgress(value, retiredMaximum);
    else puzzles[key] = readLevelProgress(value, rescueMaximumReward(rescueLayout(Number(key))));
  }
  let reachable = true;
  for (const layout of rescueLayouts) {
    const progress = puzzles[layout.id];
    if (!debugAllPuzzlesUnlocked && !reachable && progress) throw Error('Invalid saved Rescue unlock sequence');
    if (!progress?.completed) reachable = false;
  }
  // Validate the historical unlock order separately from any future appended boards.
  let retiredReachable = rescueLayouts.filter(layout => layout.id <= 16).every(layout => puzzles[layout.id]?.completed);
  for (const key of Object.values(retiredPuzzleKeys)) {
    const progress = retiredPuzzles[key];
    if (!retiredReachable && progress) throw Error('Invalid saved Rescue unlock sequence');
    if (!progress?.completed) retiredReachable = false;
  }
  const park = readParkProgress(data.park);
  return { version: 2, updatedAtMs: saved.updatedAtMs, data: {
    profile: { name: profile.name }, gems: data.gems as string, puzzles, retiredPuzzles, debugAllPuzzlesUnlocked,
    tickets: readRescueTickets(data.tickets),
    tutorials: { rescueIntroViews: views,
      parkBuild: ParkBuildTutorial.read(tutorials.parkBuild, (park.parts[ParkBuildTutorial.attraction.key] ?? 0) > 0) },
    build: readBuild(data.build),
    park,
  } };
}

/** Standalone player state; each mutation is persisted before becoming visible to gameplay. */
export class RescueSave {
  revision = 0;
  private balance: BigNumber;
  private happinessBalance: BigNumber;
  private ticketBalance: BigNumber;
  private unlockedAttractions: readonly number[];
  private rescuedPopulation = 0;
  private payload: RescueSavePayload;
  private raw: string | null;
  private epoch: AccountEpoch;

  constructor(private readonly storage: Storage, private readonly clock = Date.now) {
    this.epoch = new AccountEpoch(storage);
    this.raw = storage.getItem(RESCUE_SAVE_KEY);
    this.payload = readSave(this.raw);
    this.balance = BigNumber.fromSaveString(this.payload.data.gems);
    this.ticketBalance = BigNumber.fromSaveString(this.payload.data.tickets.amount);
    this.happinessBalance = BigNumber.fromSaveString(this.payload.data.park.happiness);
    this.unlockedAttractions = this.completedAttractions();
    this.refreshPopulation();
  }

  get gems() { return this.balance; }
  get tickets() { return this.ticketBalance; }
  private ticketNow() { return Math.max(this.clock(), this.payload.updatedAtMs); }
  ticketSeconds() {
    const next = this.payload.data.tickets.nextAtMs;
    return next ? Math.max(0, Math.ceil((next - this.ticketNow()) / 1000)) : 0;
  }

  refreshTickets() {
    const nextAt = this.payload.data.tickets.nextAtMs, now = this.ticketNow();
    if (!nextAt || now < nextAt) return;
    this.requireCurrent();
    const next = this.copy();
    regenerateRescueTickets(next.data.tickets, now);
    this.commit(next);
  }

  /** Entry and retries charge before gameplay starts. Failed writes never spend in memory. */
  consumeRescueTicket(id: number): boolean {
    this.requireCurrent();
    if (this.status(id) === 'locked') return false;
    const next = this.copy();
    if (!spendRescueTicket(next.data.tickets, this.ticketNow())) return false;
    this.commit(next);
    return true;
  }
  get happiness() { return this.happinessBalance; }
  get parkUnlocked() { return this.unlockedAttractions; }
  parkParts(id: number) { return this.payload.data.park.parts[parkAttraction(id).key] ?? 0; }
  private completedAttractions() {
    return Object.freeze(parkAttractions.filter(a => this.parkParts(a.id) === a.parts.length).map(a => a.id));
  }
  get parkPopulation() { return this.rescuedPopulation; }
  get profileName() { return this.payload.data.profile.name; }
  get needsRescueIntro() { return this.payload.data.tutorials.rescueIntroViews < 2; }
  get parkBuildTutorial() { return this.payload.data.tutorials.parkBuild; }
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
    if (this.payload.data.debugAllPuzzlesUnlocked) return 'available';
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
    const count = BigNumber.pool(), reward = BigNumber.pool();
    try {
      this.best(id, count);
      reward.set(new BigNumber(layout.rewardPerSurvivor));
      return count.div(reward).round().toNativeInt();
    } finally { count.free(); reward.free(); }
  }

  /** A visit's best pays only its improvement. Only an actual full rescue marks completion. */
  settle(id: number, total: BigNumber, completed: boolean) {
    this.requireCurrent();
    const maximum = rescueMaximumReward(rescueLayout(id));
    if (this.status(id) === 'locked') throw Error('Rescue level is locked');
    const savedTotal = total.toSaveString();
    amount(savedTotal);
    if (typeof completed !== 'boolean' || total.compareTo(maximum) > 0
      || completed && total.compareTo(maximum) !== 0) throw Error('Invalid Rescue result');
    const previous = this.best(id, BigNumber.pool()), extra = BigNumber.pool(), wallet = BigNumber.pool();
    try {
      const paid = total.compareTo(previous) > 0;
      const old = this.payload.data.puzzles[id];
      wallet.set(this.gems);
      if (paid) wallet.add(extra.set(total).sub(previous));
      const parkBuild = ParkBuildTutorial.afterRescue(this.parkBuildTutorial, wallet);
      // Remember a first zero-rescue attempt so the map can distinguish it from an unplayed level.
      if (old && !paid && (!completed || old.completed) && parkBuild === this.parkBuildTutorial) return false;
      const next = this.copy();
      next.data.puzzles[id] = {
        best: paid ? savedTotal : previous.toSaveString(), completed: completed || !!old?.completed,
      };
      if (paid) next.data.gems = wallet.toSaveString();
      next.data.tutorials.parkBuild = parkBuild;
      this.commit(next);
      return paid;
    } finally { previous.free(); extra.free(); wallet.free(); }
  }

  /** Developer access override; preserves earned results and persists before the map refreshes. */
  unlockAllDebugPuzzles() {
    this.requireCurrent();
    if (this.payload.data.debugAllPuzzlesUnlocked) return;
    const next = this.copy();
    next.data.debugAllPuzzlesUnlocked = true;
    this.commit(next);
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

  /** Reveal the build hand only after the first rescued crowd has visibly arrived. */
  completeParkArrival() {
    this.requireCurrent();
    if (this.parkBuildTutorial !== 'arriving') return;
    const next = this.copy();
    next.data.tutorials.parkBuild = 'ready';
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
      if (id === ParkBuildTutorial.attraction.id) next.data.tutorials.parkBuild = 'complete';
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
    if (id === ParkBuildTutorial.attraction.id) next.data.tutorials.parkBuild = 'complete';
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
    for (const progress of Object.values(this.payload.data.retiredPuzzles))
      population += BigNumber.fromSaveString(progress.best).round().toNativeInt();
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
    this.ticketBalance = BigNumber.fromSaveString(this.payload.data.tickets.amount);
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
    next.updatedAtMs = Math.max(this.clock(), this.payload.updatedAtMs);
    const raw = JSON.stringify(next);
    this.storage.setItem(RESCUE_SAVE_KEY, raw);
    this.raw = raw;
    this.payload = next;
    this.balance = BigNumber.fromSaveString(next.data.gems);
    this.ticketBalance = BigNumber.fromSaveString(next.data.tickets.amount);
    this.happinessBalance = BigNumber.fromSaveString(next.data.park.happiness);
    this.unlockedAttractions = this.completedAttractions();
    this.refreshPopulation();
    this.revision++;
  }
}
