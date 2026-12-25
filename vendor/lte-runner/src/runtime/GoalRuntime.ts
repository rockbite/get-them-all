import BigNumber from "./LteBigNumber";
import {
  compileRawhide,
  type CompiledRawhideExpression,
} from "./rawhide";
import {
  restoreGoalRuntimeSnapshot,
  type GoalRuntimeSnapshot,
  type RestoredGoalActiveSnapshot,
} from "./goalSnapshot";
import { validateGoalEvent, validateGoalWorld } from "./goalValidation";
import { decimal, nonNegativeDecimal } from "./runtimeValues";
import type { LteBalance, LteGoal, LteGoalRequirementType } from "./types";

export const GOAL_LANES = ["easy", "medium", "hard"] as const;

export type GoalLane = (typeof GOAL_LANES)[number];

export type GoalRequirementType = LteGoalRequirementType;

export interface GoalBusinessState {
  id: string;
  level: number;
  cardLevel: number;
  automated: boolean;
}

export interface GoalCharacterState {
  id: string;
  owned: boolean;
  level: number;
}

export interface GoalWorldState {
  idleCurrency: BigNumber.Value;
  cashPerSecond: BigNumber.Value;
  businesses: readonly GoalBusinessState[];
  characters: readonly GoalCharacterState[];
}

export type GoalRuntimeEvent =
  | {
      type: "idle-currency-collected";
      amount: BigNumber.Value;
      balanceAfter: BigNumber.Value;
      businessId?: string;
      collections?: BigNumber.Value;
    }
  | { type: "soft-currency-collected"; amount: BigNumber.Value }
  | { type: "prize-currency-collected"; amount: BigNumber.Value }
  | { type: "soft-currency-spent"; amount: BigNumber.Value }
  | { type: "hard-currency-spent"; amount: BigNumber.Value }
  | { type: "prize-currency-spent"; amount: BigNumber.Value }
  | { type: "cards-collected"; amount: BigNumber.Value }
  | { type: "business-upgraded"; businessId: string; count?: number }
  | { type: "character-upgraded"; characterId: string; count?: number }
  | { type: "repeater-collected"; repeaterId: string; count?: number }
  | { type: "customers-purchased"; businessId: string; count: number }
  | {
      type: "crate-opened";
      crateType: number;
      displayType: string;
      count?: number;
    }
  | { type: "trade-completed"; count?: number };

export interface ActiveGoal {
  lane: GoalLane;
  poolIndex: number;
  goal: LteGoal;
  requirementType: GoalRequirementType;
  subjectId: string | null;
  progress: BigNumber;
  target: BigNumber;
  claimable: boolean;
}

export interface GoalClaim {
  lane: GoalLane;
  goalId: string;
  reward: LteGoal["reward"];
  completedGoalCount: number;
  nextGoalId: string | null;
}

interface GoalDefinition {
  type: GoalRequirementType;
  target: number | string;
  subjectId: string | null;
  level: number | null;
  crateType: number | null;
  crateDisplayType: string | null;
  expression: CompiledRawhideExpression | null;
  absolute: boolean;
}

interface LaneState {
  readonly lane: GoalLane;
  readonly pool: readonly string[];
  completed: number;
  active: ActiveGoalState | null;
}

interface ActiveGoalState {
  readonly poolIndex: number;
  readonly goal: LteGoal;
  readonly definition: GoalDefinition;
  readonly target: BigNumber;
  progress: BigNumber;
}

const ZERO = new BigNumber(0);
const ONE = new BigNumber(1);

/**
 * Game-independent LTE goal state machine. The host supplies normalized world
 * state and events, then applies the reward returned by claim().
 */
export class GoalRuntime {
  private readonly goalById = new Map<string, LteGoal>();
  private readonly definitionByGoalId = new Map<string, GoalDefinition>();
  private readonly laneStates = new Map<GoalLane, LaneState>();
  private stateRevision = 0;
  private completedCount = 0;

  constructor(private readonly balance: LteBalance) {
    const businessIds = new Set(balance.businesses.map((business) => business.id));
    const characterIds = new Set(balance.characters.map((character) => character.id));
    const crateIds = new Set(balance.crates.map((crate) => crate.id));

    for (const goal of balance.goals) {
      this.goalById.set(goal.id, goal);
      const definition = createDefinition(goal);
      validateSubject(goal.id, definition, businessIds, characterIds);
      if (goal.reward.characterId !== null && !characterIds.has(goal.reward.characterId)) {
        throw invalidGoal(goal.id, `rewards unknown character '${goal.reward.characterId}'`);
      }
      if (goal.reward.crateId !== null && !crateIds.has(goal.reward.crateId)) {
        throw invalidGoal(goal.id, `rewards unknown crate '${goal.reward.crateId}'`);
      }
      this.definitionByGoalId.set(goal.id, definition);
    }

    for (const lane of GOAL_LANES) {
      this.laneStates.set(lane, {
        lane,
        pool: balance.season.goalPools[lane],
        completed: 0,
        active: null,
      });
    }
  }

  get revision(): number {
    return this.stateRevision;
  }

  get completedGoalCount(): number {
    return this.completedCount;
  }

  get goalsUntilComplete(): number {
    return this.balance.season.goalsUntilComplete;
  }

  get isSeasonComplete(): boolean {
    return this.completedCount >= this.goalsUntilComplete;
  }

  reset(world: GoalWorldState): void {
    validateGoalWorld(world);
    this.completedCount = 0;
    const laneLimit = Math.min(GOAL_LANES.length, this.balance.season.maxSimultaneousGoals);
    for (let index = 0; index < GOAL_LANES.length; index += 1) {
      const lane = GOAL_LANES[index];
      const state = this.requiredLane(lane);
      state.completed = 0;
      state.active = index < laneLimit ? this.activate(state, 0, world) : null;
    }
    this.stateRevision += 1;
  }

  refresh(world: GoalWorldState): void {
    validateGoalWorld(world);
    let changed = false;
    for (const lane of GOAL_LANES) {
      const active = this.requiredLane(lane).active;
      if (!active?.definition.absolute) continue;
      const progress = absoluteProgress(active.definition, world);
      if (!progress.isEqualTo(active.progress)) {
        active.progress = capped(progress, active.target);
        changed = true;
      }
    }
    if (changed) this.stateRevision += 1;
  }

  record(event: GoalRuntimeEvent): void {
    validateGoalEvent(event);
    let changed = false;
    for (const lane of GOAL_LANES) {
      const active = this.requiredLane(lane).active;
      if (!active) continue;

      if (
        event.type === "idle-currency-collected" &&
        active.definition.type === "have-idle-currency"
      ) {
        const progress = capped(
          nonNegativeDecimal(event.balanceAfter, "idle currency balance"),
          active.target,
        );
        if (!progress.isEqualTo(active.progress)) {
          active.progress = progress;
          changed = true;
        }
        continue;
      }

      const delta = progressDelta(active.definition, event);
      if (delta === null || delta.isZero() || active.progress.isEqualTo(active.target)) continue;
      active.progress = capped(active.progress.plus(delta), active.target);
      changed = true;
    }
    if (changed) this.stateRevision += 1;
  }

  getActiveGoal(lane: GoalLane): ActiveGoal | null {
    const active = this.requiredLane(lane).active;
    if (!active) return null;
    return {
      lane,
      poolIndex: active.poolIndex,
      goal: active.goal,
      requirementType: active.definition.type,
      subjectId: active.definition.subjectId,
      progress: active.progress,
      target: active.target,
      claimable: active.progress.isGreaterThanOrEqualTo(active.target),
    };
  }

  getCompletedCount(lane: GoalLane): number {
    return this.requiredLane(lane).completed;
  }

  restore(snapshot: GoalRuntimeSnapshot, world: GoalWorldState): void {
    validateGoalWorld(world);
    const restored = restoreGoalRuntimeSnapshot(this.balance, snapshot);
    this.completedCount = restored.completedGoalCount;
    for (const lane of GOAL_LANES) {
      const state = this.requiredLane(lane);
      const saved = restored.lanes[lane];
      state.completed = saved.completed;
      state.active = saved.active ? this.activate(state, saved.active.poolIndex, world, saved.active) : null;
    }
    this.stateRevision += 1;
  }

  claim(
    lane: GoalLane,
    world: GoalWorldState,
    beforeAdvance?: () => GoalWorldState,
  ): GoalClaim | null {
    this.refresh(world);
    const state = this.requiredLane(lane);
    const active = state.active;
    if (!active || active.progress.isLessThan(active.target)) return null;

    const goalId = active.goal.id;
    const reward = active.goal.reward;
    const nextWorld = beforeAdvance?.() ?? world;
    validateGoalWorld(nextWorld);
    state.completed += 1;
    this.completedCount += 1;
    state.active = this.activateAfterClaim(state, active.poolIndex + 1, nextWorld);
    this.stateRevision += 1;
    return {
      lane,
      goalId,
      reward,
      completedGoalCount: this.completedCount,
      nextGoalId: state.active?.goal.id ?? null,
    };
  }

  private activate(
    state: LaneState,
    poolIndex: number,
    world: GoalWorldState,
    restored?: RestoredGoalActiveSnapshot,
  ): ActiveGoalState | null {
    const goalId = state.pool[poolIndex];
    if (goalId === undefined) return null;
    const goal = this.goalById.get(goalId);
    const definition = this.definitionByGoalId.get(goalId);
    if (!goal || !definition) throw new Error(`Goal pool references unknown goal '${goalId}'.`);

    const target = restored?.target ?? evaluateTarget(goal.id, definition, world);
    const progress = restored?.progress ?? (definition.absolute
      ? capped(absoluteProgress(definition, world), target)
      : ZERO);
    return { poolIndex, goal, definition, target, progress };
  }

  private activateAfterClaim(
    state: LaneState,
    poolIndex: number,
    world: GoalWorldState,
  ): ActiveGoalState | null {
    let next = this.activate(state, poolIndex, world);
    while (this.balance.season.skipSatisfiedGoals && next?.definition.absolute &&
      next.progress.isGreaterThanOrEqualTo(next.target)) {
      // Completed counts are pool cursors, including source quests skipped without rewards.
      state.completed += 1;
      this.completedCount += 1;
      next = this.activate(state, next.poolIndex + 1, world);
    }
    return next;
  }

  private requiredLane(lane: GoalLane): LaneState {
    const state = this.laneStates.get(lane);
    if (!state) throw new Error(`Unknown goal lane '${lane}'.`);
    return state;
  }
}

export function goalRequirementType(goal: LteGoal): LteGoalRequirementType {
  return createDefinition(goal).type;
}

function createDefinition(goal: LteGoal): GoalDefinition {
  const requirements = goal.requirements;
  const candidates: GoalDefinition[] = [];
  const expression = (
    type: GoalRequirementType,
    source: string | undefined,
    absolute = false,
  ): void => {
    if (source === undefined) return;
    candidates.push({
      type,
      target: source,
      subjectId: null,
      level: null,
      crateType: null,
      crateDisplayType: null,
      expression: compileRawhide(`goal:${goal.id}`, source),
      absolute,
    });
  };
  const count = (
    type: GoalRequirementType,
    target: number | undefined,
    subjectId: string | null = null,
    absolute = false,
    level: number | null = null,
  ): void => {
    if (target === undefined) return;
    candidates.push({
      type,
      target,
      subjectId,
      level,
      crateType: null,
      crateDisplayType: null,
      expression: null,
      absolute,
    });
  };

  expression("have-idle-currency", requirements.idleCurrencyRequired, true);
  expression("collect-idle-currency", requirements.idleCurrencyCollectRequired);
  expression("collect-soft-currency", requirements.softCurrencyCollectRequired);
  expression("collect-prize-currency", requirements.prizeCurrencyCollectRequired);
  expression("spend-soft-currency", requirements.spendSoftCurrencyRequired);
  expression("spend-hard-currency", requirements.spendHardCurrencyRequired);
  expression("spend-prize-currency", requirements.spendPrizeCurrencyRequired);
  expression(
    "collect-dynamic-idle-currency",
    requirements.dynamicIdleCurrencyCollectRequired,
  );
  expression("collect-cards", requirements.cardsCollectRequired);

  if (requirements.businessLevelToReach !== undefined) {
    if (requirements.businessForLevelGoalId !== undefined) {
      count(
        "have-business-at-level",
        requirements.businessLevelToReach,
        requirements.businessForLevelGoalId,
        true,
      );
    } else if (requirements.businessCountForLevelGoal !== undefined) {
      count(
        "have-businesses-at-level",
        requirements.businessCountForLevelGoal,
        null,
        true,
        requirements.businessLevelToReach,
      );
    } else {
      throw invalidGoal(goal.id, "businessLevelToReach is missing its business target");
    }
  }

  if (requirements.characterCardLevelToReach !== undefined) {
    if (requirements.characterToUpgradeId !== undefined) {
      count(
        "have-character-at-level",
        requirements.characterCardLevelToReach,
        requirements.characterToUpgradeId,
        true,
      );
    } else if (requirements.charactersToUpgrade !== undefined) {
      count(
        "have-characters-at-level",
        requirements.charactersToUpgrade,
        null,
        true,
        requirements.characterCardLevelToReach,
      );
    } else {
      throw invalidGoal(goal.id, "characterCardLevelToReach is missing its character target");
    }
  }

  count("upgrade-characters", requirements.characterUpgradesRequired);
  count(
    "collect-from-repeater",
    requirements.repeaterCollectsRequired,
    requirements.repeaterToCollectId ?? null,
  );

  if (requirements.businessCardLevelToReach !== undefined) {
    if (requirements.businessToUpgradeId !== undefined) {
      count(
        "have-business-card-at-level",
        requirements.businessCardLevelToReach,
        requirements.businessToUpgradeId,
        true,
      );
    } else if (requirements.businessesToUpgrade !== undefined) {
      count(
        "have-business-cards-at-level",
        requirements.businessesToUpgrade,
        null,
        true,
        requirements.businessCardLevelToReach,
      );
    } else {
      throw invalidGoal(goal.id, "businessCardLevelToReach is missing its business target");
    }
  }

  count("upgrade-businesses", requirements.businessUpgradesRequired);
  count(
    "collect-from-business",
    requirements.businessCollectsRequired,
    requirements.businessToCollectId ?? null,
  );
  count("have-total-customers", requirements.totalCustomersRequired, null, true);
  count("purchase-customers", requirements.customersToPurchase);

  if (requirements.cratesToOpen !== undefined) {
    candidates.push({
      type: "open-crates",
      target: requirements.cratesToOpen,
      subjectId: null,
      level: null,
      crateType: requirements.crateTypeToOpen ?? null,
      crateDisplayType: requirements.crateDisplayType ?? null,
      expression: null,
      absolute: false,
    });
  }

  count("complete-trades", requirements.tradesRequired);
  if (requirements.businessToOwnId !== undefined) {
    count("own-business", 1, requirements.businessToOwnId, true);
  }
  if (requirements.businessToAutomateId !== undefined) {
    count("automate-business", 1, requirements.businessToAutomateId, true);
  }

  if (candidates.length === 1 && goal.runtimeRequirementType === undefined) {
    return candidates[0];
  }
  const selected = candidates.filter(({ type }) => type === goal.runtimeRequirementType);
  if (selected.length !== 1) {
    throw invalidGoal(
      goal.id,
      `expected exactly one requirement or a matching runtimeRequirementType, found ${candidates.length}`,
    );
  }
  return selected[0];
}

function validateSubject(
  goalId: string,
  definition: GoalDefinition,
  businessIds: ReadonlySet<string>,
  characterIds: ReadonlySet<string>,
): void {
  const subjectId = definition.subjectId;
  if (subjectId === null) return;
  const characterTarget =
    definition.type === "have-character-at-level" ||
    definition.type === "collect-from-repeater";
  const allowed = characterTarget ? characterIds : businessIds;
  if (!allowed.has(subjectId)) {
    throw invalidGoal(goalId, `references unknown ${characterTarget ? "character" : "business"} '${subjectId}'`);
  }
}

function evaluateTarget(
  goalId: string,
  definition: GoalDefinition,
  world: GoalWorldState,
): BigNumber {
  if (
    definition.type === "collect-dynamic-idle-currency" &&
    decimal(world.cashPerSecond, "cash per second").isLessThanOrEqualTo(0)
  ) {
    throw invalidGoal(goalId, "cannot snapshot dynamic cash while cashPerSecond is zero");
  }
  const target = definition.expression
    ? definition.expression.evaluate({ cashPerSecond: world.cashPerSecond })
    : decimal(definition.target, `goal '${goalId}' target`);
  if (!target.isFinite() || target.isLessThanOrEqualTo(0)) {
    throw invalidGoal(goalId, `target must evaluate to a positive finite value, got '${target.toFixed()}'`);
  }
  return target;
}

function absoluteProgress(
  definition: GoalDefinition,
  world: GoalWorldState,
): BigNumber {
  switch (definition.type) {
    case "have-idle-currency":
      return nonNegativeDecimal(world.idleCurrency, "idle currency");
    case "have-business-at-level":
      return decimal(requiredBusiness(world, definition.subjectId).level, "business level");
    case "have-businesses-at-level": {
      const requiredLevel = requiredLevelMetadata(definition, "business level");
      let count = 0;
      for (const business of world.businesses) {
        if (business.level >= requiredLevel) count += 1;
      }
      return new BigNumber(count);
    }
    case "have-character-at-level":
      return decimal(requiredCharacter(world, definition.subjectId).level, "character level");
    case "have-characters-at-level": {
      const requiredLevel = requiredLevelMetadata(definition, "character level");
      let count = 0;
      for (const character of world.characters) {
        if (character.owned && character.level >= requiredLevel) count += 1;
      }
      return new BigNumber(count);
    }
    case "have-business-card-at-level":
      return decimal(requiredBusiness(world, definition.subjectId).cardLevel, "business card level");
    case "have-business-cards-at-level": {
      const requiredLevel = requiredLevelMetadata(definition, "business card level");
      let count = 0;
      for (const business of world.businesses) {
        if (business.cardLevel >= requiredLevel) count += 1;
      }
      return new BigNumber(count);
    }
    case "have-total-customers": {
      let total = 0;
      for (const business of world.businesses) total += business.level;
      return new BigNumber(total);
    }
    case "own-business":
      return requiredBusiness(world, definition.subjectId).level > 0 ? ONE : ZERO;
    case "automate-business":
      return requiredBusiness(world, definition.subjectId).automated ? ONE : ZERO;
    default:
      return ZERO;
  }
}

function progressDelta(
  definition: GoalDefinition,
  event: GoalRuntimeEvent,
): BigNumber | null {
  switch (definition.type) {
    case "collect-idle-currency":
    case "collect-dynamic-idle-currency":
      return event.type === "idle-currency-collected"
        ? nonNegativeDecimal(event.amount, "collected idle currency")
        : null;
    case "collect-soft-currency":
      return event.type === "soft-currency-collected"
        ? nonNegativeDecimal(event.amount, "collected soft currency")
        : null;
    case "collect-prize-currency":
      return event.type === "prize-currency-collected"
        ? nonNegativeDecimal(event.amount, "collected prize currency")
        : null;
    case "spend-soft-currency":
      return event.type === "soft-currency-spent"
        ? nonNegativeDecimal(event.amount, "spent soft currency")
        : null;
    case "spend-hard-currency":
      return event.type === "hard-currency-spent"
        ? nonNegativeDecimal(event.amount, "spent hard currency")
        : null;
    case "spend-prize-currency":
      return event.type === "prize-currency-spent"
        ? nonNegativeDecimal(event.amount, "spent prize currency")
        : null;
    case "collect-cards":
      return event.type === "cards-collected"
        ? nonNegativeDecimal(event.amount, "collected cards")
        : null;
    case "upgrade-characters":
      return event.type === "character-upgraded" ? eventCount(event.count) : null;
    case "collect-from-repeater":
      return event.type === "repeater-collected" &&
        (definition.subjectId === null || definition.subjectId === event.repeaterId)
        ? eventCount(event.count)
        : null;
    case "upgrade-businesses":
      return event.type === "business-upgraded" ? eventCount(event.count) : null;
    case "collect-from-business":
      return event.type === "idle-currency-collected" &&
        event.businessId !== undefined &&
        (definition.subjectId === null || definition.subjectId === event.businessId)
        ? eventCount(event.collections)
        : null;
    case "purchase-customers":
      return event.type === "customers-purchased"
        ? eventCount(event.count)
        : null;
    case "open-crates":
      return event.type === "crate-opened" &&
        (definition.crateType === null || definition.crateType === event.crateType) &&
        (definition.crateDisplayType === null || definition.crateDisplayType === event.displayType)
        ? eventCount(event.count)
        : null;
    case "complete-trades":
      return event.type === "trade-completed" ? eventCount(event.count) : null;
    default:
      return null;
  }
}

function requiredBusiness(
  world: GoalWorldState,
  id: string | null,
): GoalBusinessState {
  for (const business of world.businesses) {
    if (business.id === id) return business;
  }
  throw new Error(`Goal world is missing business '${id ?? "null"}'.`);
}

function requiredCharacter(
  world: GoalWorldState,
  id: string | null,
): GoalCharacterState {
  for (const character of world.characters) {
    if (character.id === id) return character;
  }
  throw new Error(`Goal world is missing character '${id ?? "null"}'.`);
}

function requiredLevelMetadata(definition: GoalDefinition, label: string): number {
  if (definition.level === null) throw new Error(`Goal ${label} metadata is missing.`);
  return definition.level;
}

function capped(progress: BigNumber, target: BigNumber): BigNumber {
  return BigNumber.minimum(BigNumber.maximum(progress, ZERO), target);
}

function eventCount(value: BigNumber.Value | undefined): BigNumber {
  return new BigNumber(value ?? 1);
}

function invalidGoal(goalId: string, message: string): Error {
  return new Error(`Invalid LTE goal '${goalId}': ${message}.`);
}
