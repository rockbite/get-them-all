ALTER TABLE experiment_result_windows ADD COLUMN preliminary boolean NOT NULL DEFAULT false;
ALTER TABLE experiment_result_windows DROP CONSTRAINT experiment_result_windows_pkey;
ALTER TABLE experiment_result_windows ADD PRIMARY KEY (experiment_id, from_hour, to_hour, preliminary);

-- Running and draft plans gain the same previews as newly configured plans.
INSERT INTO experiment_result_windows (experiment_id, from_hour, to_hour, goals, preliminary)
SELECT w.experiment_id, w.from_hour,
  w.from_hour + CASE WHEN starts_with(w.goals[1], 'install_retention_') THEN 3 ELSE 1 END,
  w.goals, true
FROM experiment_result_windows w JOIN experiment_result_sources e ON e.id=w.experiment_id
WHERE e.stopped_at IS NULL;
