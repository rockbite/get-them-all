import type { Queryable } from '../../module';
import { windows } from './goals';

export async function createPlanWindows(db: Queryable, experimentId: number, goals: string[], hours: number) {
  for (const w of windows(goals, hours)) {
    await db.query(
      'INSERT INTO experiment_result_windows(experiment_id,from_hour,to_hour,goals,preliminary) VALUES ($1,$2,$3,$4,$5)',
      [experimentId, w.from, w.to, w.goals, w.preliminary],
    );
  }
}
