import { compareScores } from '../../../src/lte/contract/competition.js';
export interface Standing {
  playerId: string;
  score: string;
  scoreRevision: number;
}
export function compareStanding(a: Standing, b: Standing) {
  return compareScores(b.score, a.score) || a.scoreRevision - b.scoreRevision;
}
