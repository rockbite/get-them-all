ALTER TABLE experiment_result_plans ADD COLUMN targets jsonb NOT NULL DEFAULT '{}';
