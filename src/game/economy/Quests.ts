import { bindBalance } from '../../game-data/balance/runtime';
import { balanceAmount } from '../../game-data/balance/amount';
import { plural, t } from '../../localization';
import { formatPrice } from '../../game-data/formatAmount';
import { stationName } from '../stations/StationLayout';
import { BigNumber } from '../../game-data/BigNumber';
import { referenceRankPrice } from './EconomicReference';
import { LevelRun, smallestFirst } from './LevelRun';
import type { DoorUpgrade, QuestDef } from './types';

export type QuestDestination =
  | { type: 'wheel'; purpose: 'admit' | 'rings' }
  | { type: 'station'; index: number }
  | { type: 'door'; upgrade: DoorUpgrade };

interface QuestCard {
  /** Resolve the next useful action against the live run when the card is tapped. */
  guide(): QuestDestination;
  id: string;
  /** Read at presentation time, including when the player changes the language mid-quest. */
  readonly title: string;
  /** A frame of the HUD atlas. */
  icon: string;
  /** Index of the station the quest is about. */
  station?: number;
}

export type Quest = QuestCard & (
  | { kind?: 'count'; target: number; progress(): number }
  | { kind: 'rings'; target: BigNumber; progress(): BigNumber }
);

type RingProgress = (type: 'rings' | 'earn-rings') => BigNumber;

export function questReady(quest: Quest) {
  return quest.kind === 'rings' ? quest.progress().compareTo(quest.target) >= 0 : quest.progress() >= quest.target;
}

/** The id of the last quest: every station at max level. */
export const finishQuest = 'finish';

export const questGemReward = new BigNumber().set(1);

const doorLevelGoals = {
  gear: 'gear to level {level}', flywheel: 'flywheel to level {level}', motor: 'motor to level {level}',
  size: 'door size to level {level}', blade: 'blades to level {level}',
} as const satisfies Record<DoorUpgrade, string>;
const firstDoorGoals = {
  gear: 'Buy the gear', flywheel: 'Buy the flywheel', motor: 'Buy the motor',
  size: 'Widen the door', blade: 'Add a door blade',
} as const satisfies Record<DoorUpgrade, string>;

/** The quests a level file lists, in its order. */
function written(run: LevelRun, defs: readonly QuestDef[], admitted: () => number, ringProgress: RingProgress): Quest[] {
  const { stations } = run.def;
  return defs.map((def): Quest => {
    switch (def.type) {
      case 'admit': {
        const { count } = def;
        return {
          id: def.id,
          get title() { return plural('Get {count} person through', 'Get {count} people through', count); },
          icon: 'quest-admit', target: count,
          progress: () => Math.min(count, admitted()), guide: () => ({ type: 'wheel', purpose: 'admit' }),
        };
      }
      case 'rings': case 'earn-rings': {
        const target = def.amount.includes('e') ? BigNumber.fromSaveString(def.amount) : new BigNumber().setString(def.amount);
        const message = def.type === 'earn-rings' ? 'Earn {amount} rings' : 'Reach {amount} rings';
        return {
          id: def.id, kind: 'rings',
          get title() { return t(message, { amount: formatPrice(target) }); },
          icon: 'ring', target,
          progress: () => ringProgress(def.type), guide: () => ({ type: 'wheel', purpose: 'rings' }),
        };
      }
      case 'open-station': {
        const i = stations.findIndex(station => station.id === def.station);
        return {
          id: def.id,
          get title() { return t('Open {station}', { station: stationName(run.def, i) }); },
          icon: 'quest-open', station: i, target: 1,
          progress: () => Math.min(1, run.stationLevels[i]), guide: () => ({ type: 'station', index: i }),
        };
      }
      case 'station-level': {
        const i = stations.findIndex(station => station.id === def.station), { level } = def;
        return {
          id: def.id,
          get title() { return t('{station} to level {level}', { station: stationName(run.def, i), level }); },
          icon: 'quest-level', station: i, target: level,
          progress: () => Math.min(level, run.stationLevels[i]), guide: () => ({ type: 'station', index: i }),
        };
      }
      case 'door': {
        const { upgrade, level } = def;
        return {
          id: def.id,
          get title() { return level === 1 ? t(firstDoorGoals[upgrade]) : t(doorLevelGoals[upgrade], { level }); },
          icon: `door-${upgrade}`, target: level, progress: () => Math.min(level, run.door[upgrade]),
          guide: () => {
            const step = run.nextDoorStep(upgrade);
            return step ? { type: 'door', upgrade: step } : { type: 'wheel', purpose: 'admit' };
          },
        };
      }
    }
  });
}

/** The quests for a level that lists none: opening each station and reaching each of its stars. */
function generated(run: LevelRun): Quest[] {
  const { def } = run, quests: Quest[] = [];

  // Each station's milestones are ordered by their total price from level entry.
  // Computing campaign prices directly avoids rebuilding the passenger flow for every hypothetical rank.
  const steps: { quest: Quest; rings: BigNumber }[] = [];
  const { campaign } = def;
  const legacy = campaign ? undefined : new LevelRun(def), spent = new BigNumber(), price = new BigNumber();
  def.stations.forEach((station, i) => {
    const step = (id: string, icon: 'quest-open' | 'quest-level', target: number) => steps.push({
      rings: new BigNumber().set(spent),
      quest: {
        id, icon, station: i, target,
        get title() {
          const station = stationName(def, i);
          return icon === 'quest-open' ? t('Open {station}', { station }) : t('{station} to level {level}', { station, level: target });
        },
        guide: () => ({ type: 'station', index: i }),
        progress: () => Math.min(target, run.stationLevels[i]),
      },
    });
    spent.set(0);
    for (let level = i === 0 ? 2 : 1; level <= def.maxStationLevel; level++) {
      if (campaign) spent.add(referenceRankPrice(campaign.levelIndex, i, level - 1, campaign.displayedCity, price,
        campaign.difficulty, def.campaignBalance?.rankGrowth[i]));
      else {
        spent.add(legacy!.stationCost(i)!);
        legacy!.upgradeStation(i);
      }
      if (level === 1) step(`open-${station.id}`, 'quest-open', 1);
      if (def.starLevels.includes(level)) step(`star-${station.id}-${level}`, 'quest-level', level);
    }
  });
  steps.sort((a, b) => smallestFirst(a.rings, b.rings));
  for (const step of steps) quests.push(step.quest);
  return quests;
}

function questsFor(run: LevelRun, admitted: () => number, ringProgress: RingProgress): Quest[] {
  const { def } = run;
  const quests = def.quests ? written(run, def.quests, admitted, ringProgress) : generated(run);
  const one = def.stations.length === 1;
  quests.push({
    id: finishQuest,
    get title() {
      return one ? t('{station} to level {level}', { station: stationName(def, 0), level: def.maxStationLevel }) : t('Max all stations');
    },
    icon: 'quest-level', station: one ? 0 : undefined, target: def.stations.length * def.maxStationLevel,
    guide: () => {
      let index = -1, least: BigNumber | undefined;
      for (let i = 0; i < run.stationLevels.length; i++) {
        const cost = run.stationCost(i);
        if (cost && (!least || cost.lessThen(least))) { index = i; least = cost; }
      }
      return index < 0 ? { type: 'wheel', purpose: 'rings' } : { type: 'station', index };
    },
    progress: () => {
      let levels = 0;
      for (let i = 0; i < run.stationLevels.length; i++) levels += run.stationLevels[i];
      return levels;
    },
  });
  return quests;
}

/**
 * The quests of one level: the ones its file lists, or generated ones when it lists none,
 * then the finish quest. They keep their order and the level says how many show at once.
 * The caller saves `claimed`.
 */
export class QuestLog {
  /** Ids of the quests collected so far, oldest first. */
  readonly claimed: string[];
  private readonly quests: Quest[];
  private shown: readonly Quest[];

  constructor(private readonly run: LevelRun, admitted: () => number, ringProgress: RingProgress, claimed: readonly string[]) {
    this.claimed = [...claimed];
    this.quests = questsFor(run, admitted, ringProgress);
    this.shown = this.pick();
  }

  /** At most the level's `questsShown`. The same array until the set changes. */
  active(): readonly Quest[] {
    return this.shown;
  }

  indexOf(quest: Quest) { return this.quests.indexOf(quest); }

  trackOf(quest: Quest) {
    return this.quests.indexOf(quest) % this.run.def.questsShown;
  }

  /** Commit the receipt and payout together before exposing the next quest in this track. */
  claim(quest: Quest, pay: () => void) {
    if (!this.shown.includes(quest) || quest.id === finishQuest || !questReady(quest)) return false;
    this.claimed.push(quest.id);
    try { pay(); }
    catch (error) { this.claimed.pop(); throw error; }
    this.shown = this.pick();
    return true;
  }

  /** Every station is at max level, so the finish quest can be offered as a button. */
  get finishReady() {
    return this.run.stationsMaxed;
  }

  private pick() {
    const slots: Quest[] = [];
    for (let i = 0; i < this.quests.length; i++) {
      const quest = this.quests[i], track = i % this.run.def.questsShown;
      if (!slots[track] && !this.claimed.includes(quest.id)) slots[track] = quest;
    }
    return slots.filter(Boolean);
  }
}

bindBalance(data => { questGemReward.set(balanceAmount(data.rewards.questGems)); });
