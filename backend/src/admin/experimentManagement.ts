import { createPlanWindows } from '../experiments/results/planWindows';
import type { Queryable } from '../module';
import type { Experiment } from '../experiments/model';
import { AdminError, type Form } from './occurrences';

export function experimentName(value?: string) {
  const name = value?.trim();
  if (!name || name.length > 100) throw new AdminError('Enter an experiment name of up to 100 characters.');
  return name;
}

function note(value = '') {
  if (value.length > 12000) throw new AdminError('Enter a learning note of up to 12,000 characters.');
  return value.trim();
}

export const managementActions = ['rename', 'duplicate', 'delete', 'pause', 'resume', 'stop', 'note'] as const;
type Action = typeof managementActions[number];

// Called with the experiment row locked and its revision checked.
export async function manageExperiment(db: Queryable, e: Experiment, action: Action, f: Form, actor: string, now: Date) {
  const path = '/admin/experiments';
  const detail = path + '/' + e.id;
  switch (action) {
    case 'rename':
      await db.query('UPDATE config_experiments SET name=$2,actor=$3,revision=revision+1 WHERE id=$1',
        [e.id, experimentName(f.name), actor]);
      break;
    case 'duplicate': {
      const { rows: [copy] } = await db.query(
        `INSERT INTO config_experiments(name,new_players_only,groups,min_client_version,actor)
         SELECT left(name,93) || ' (copy)',new_players_only,groups,min_client_version,$2
         FROM config_experiments WHERE id=$1 RETURNING id`, [e.id, actor]);
      const { rows: [plan] } = await db.query(
        `INSERT INTO experiment_result_plans(experiment_id,revision,goals,hours,targets,configured_at,actor)
         SELECT $2,1,goals,hours,targets,$3,$4 FROM experiment_result_plans WHERE experiment_id=$1
         RETURNING goals,hours`, [e.id, copy.id, now, actor]);
      if (plan) await createPlanWindows(db, copy.id, plan.goals, plan.hours);
      return path + '/' + copy.id + '/edit';
    }
    case 'delete':
      if (f.confirm !== 'delete') throw new AdminError('Confirm deletion before continuing.');
      await db.query('DELETE FROM experiment_result_plans WHERE experiment_id=$1', [e.id]);
      await db.query('DELETE FROM config_experiment_keys WHERE experiment_id=$1', [e.id]);
      await db.query('DELETE FROM config_enrollments WHERE experiment_id=$1', [e.id]);
      await db.query('DELETE FROM config_experiments WHERE id=$1', [e.id]);
      return path;
    case 'note':
      if (!e.stopped_at) throw new AdminError('End this experiment before saving a learning note.', 409);
      if (f.note === undefined) throw new AdminError('Missing learning note.');
      await db.query('UPDATE config_experiments SET learning_note=$2,actor=$3,revision=revision+1 WHERE id=$1',
        [e.id, note(f.note), actor]);
      return detail + (f.returnTo === 'results' ? '/results' : '') + '#learning';
    case 'pause':
    case 'resume':
    case 'stop':
      if (!e.started_at || e.stopped_at || (action === 'pause' && e.paused_at) || (action === 'resume' && !e.paused_at))
        throw new AdminError('This action is unavailable in the current state.', 409);
      if (action === 'stop') {
        await db.query(
          'UPDATE config_experiments SET paused_at=NULL,stopped_at=$2,learning_note=$3,actor=$4,revision=revision+1 WHERE id=$1',
          [e.id, now, note(f.note), actor]);
        await db.query('DELETE FROM config_experiment_keys WHERE experiment_id=$1', [e.id]);
      } else {
        await db.query('UPDATE config_experiments SET paused_at=$2,actor=$3,revision=revision+1 WHERE id=$1',
          [e.id, action === 'pause' ? now : null, actor]);
      }
  }
  return detail;
}
