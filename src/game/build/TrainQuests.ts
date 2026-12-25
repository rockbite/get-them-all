import { BigNumber } from '../../game-data/BigNumber';
import progression from '../data/build-progression.json';

export type TrainQuestKey = 'engine' | 'radio' | 'carriage' | 'railway' | 'crane' | 'bridge' | 'tunnel' | 'station';
export interface TrainQuest {
  readonly id: number;
  readonly key: TrainQuestKey;
  /** Localization key; Build presentation owns translating authored text. */
  readonly title: string;
  /** Shared catalog amount. Copy with trainQuestCost before arithmetic. */
  readonly cost: BigNumber;
}

/** Explicit authority for the standalone Build progression domain, outside dormant campaign balance. */
export const trainQuestManifest = 'build-progression.json#quests';
const sequence: readonly TrainQuestKey[] = ['engine', 'radio', 'carriage', 'railway', 'crane', 'bridge', 'tunnel', 'station'];

function readQuests(): readonly TrainQuest[] {
  if (progression.quests.length !== sequence.length) throw Error('Invalid Build quest catalog');
  return Object.freeze(progression.quests.map((row, index) => {
    if (row.id !== index + 1 || row.key !== sequence[index] || !row.title.trim()
      || !/^[1-9]\d*$/.test(row.gems)) throw Error('Invalid Build quest catalog');
    return Object.freeze({ id: row.id, key: sequence[index], title: row.title, cost: new BigNumber(row.gems) });
  }));
}

export const trainQuests = readQuests();

export function trainQuest(id: number): TrainQuest {
  if (!Number.isInteger(id) || id < 1 || id > trainQuests.length) throw Error('Unknown Build quest: ' + id);
  return trainQuests[id - 1];
}

/** Writes into a caller-owned amount; consumers cannot accidentally debit the authored price. */
export function trainQuestCost(id: number, out: BigNumber): BigNumber {
  return out.set(trainQuest(id).cost);
}
