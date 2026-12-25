-- NULL is an older IAP-only snapshot. An empty array is a measured zero.
ALTER TABLE event_sales ADD COLUMN ads jsonb;
