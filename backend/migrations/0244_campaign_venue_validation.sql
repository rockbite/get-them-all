-- Frozen from ReferenceShop.campaignRestaurant (all 60 cities, including donor
-- venues). campaign-validation.test.ts checks every combination against the game.
-- No score scale change: only previously rejected legitimate layouts are added.
CREATE OR REPLACE FUNCTION campaign_rank_score(campaign jsonb) RETURNS bigint
LANGUAGE plpgsql IMMUTABLE STRICT AS $$
DECLARE
  venue int;
  city int;
  stations jsonb := campaign #> '{run,stations}';
  layout text := coalesce(campaign->>'venueLayout', '');
  station_count int;
  station_cap int;
  total int;
  legacy_count int[] := ARRAY[1,2,3,4,5,7,10];
  legacy_cap int[] := ARRAY[25,50,75,150,150,150,250];
  counts int[][] := ARRAY[
    [1,2,3,4,5,7,10],
    [1,2,3,4,6,7,10],
    [1,2,3,4,4,4,10],
    [1,2,3,4,5,7,10],
    [1,2,3,6,4,5,10],
    [1,2,3,5,5,4,10],
    [1,2,3,4,4,5,10],
    [1,2,3,4,5,6,10],
    [1,2,3,4,5,5,10],
    [1,2,3,6,6,5,10],
    [1,2,3,5,4,4,10],
    [1,2,3,6,4,4,10],
    [1,2,3,5,4,4,10],
    [1,2,3,6,6,4,10],
    [1,2,3,4,4,4,10],
    [1,2,3,4,4,6,10],
    [1,2,3,5,4,7,10],
    [1,2,3,5,5,4,10],
    [1,2,3,5,6,7,10],
    [1,2,3,4,5,4,10],
    [1,2,3,4,5,4,10],
    [1,2,3,4,4,4,10],
    [1,2,3,5,6,4,10],
    [1,2,3,4,5,5,10],
    [1,2,3,6,6,5,10],
    [1,2,3,5,4,4,10],
    [1,2,3,5,6,7,10],
    [1,2,3,4,4,4,10],
    [1,2,3,4,6,5,10],
    [1,2,3,4,4,4,10],
    [1,2,3,4,5,7,10],
    [1,2,3,4,6,7,10],
    [1,2,3,4,4,4,10],
    [1,2,3,4,5,7,10],
    [1,2,3,6,4,5,10],
    [1,2,3,5,5,4,10],
    [1,2,3,4,4,5,10],
    [1,2,3,4,5,6,10],
    [1,2,3,4,5,5,10],
    [1,2,3,6,6,5,10],
    [1,2,3,5,4,4,10],
    [1,2,3,6,4,4,10],
    [1,2,3,5,4,4,10],
    [1,2,3,6,6,4,10],
    [1,2,3,4,4,4,10],
    [1,2,3,4,4,6,10],
    [1,2,3,5,4,7,10],
    [1,2,3,5,5,4,10],
    [1,2,3,5,6,7,10],
    [1,2,3,4,5,4,10],
    [1,2,3,4,5,4,10],
    [1,2,3,4,4,4,10],
    [1,2,3,5,6,4,10],
    [1,2,3,4,5,5,10],
    [1,2,3,6,6,5,10],
    [1,2,3,5,4,4,10],
    [1,2,3,5,6,7,10],
    [1,2,3,4,4,4,10],
    [1,2,3,4,6,5,10],
    [1,2,3,4,4,4,10]
  ];
  caps int[][] := ARRAY[
    [25,50,75,150,150,150,250],
    [25,50,75,150,150,150,250],
    [25,50,75,150,150,150,250],
    [25,50,75,150,150,150,250],
    [25,50,75,150,150,150,250],
    [25,50,75,150,150,150,250],
    [25,50,75,150,150,150,250],
    [25,50,75,150,150,150,250],
    [25,50,75,150,150,150,250],
    [25,50,75,150,150,150,250],
    [25,50,75,150,150,150,250],
    [25,50,75,150,150,150,250],
    [25,50,75,150,150,150,250],
    [25,50,75,150,150,150,250],
    [25,50,75,150,150,150,250],
    [25,50,75,150,150,150,250],
    [25,50,75,150,150,150,250],
    [25,50,75,150,150,150,250],
    [25,50,75,150,150,150,250],
    [25,50,75,150,150,150,250],
    [25,50,75,150,150,150,250],
    [25,50,75,150,150,150,250],
    [25,50,75,150,150,150,250],
    [25,50,75,150,150,150,250],
    [25,50,75,150,150,150,250],
    [25,50,75,150,150,150,250],
    [25,50,75,150,150,150,250],
    [25,50,75,150,150,150,250],
    [25,50,75,150,150,150,250],
    [25,50,75,150,150,150,250],
    [25,50,75,150,150,150,250],
    [25,50,75,150,150,150,250],
    [25,50,75,150,150,150,250],
    [25,50,75,150,150,150,250],
    [25,50,75,150,150,150,250],
    [25,50,75,150,150,150,250],
    [25,50,75,150,150,150,250],
    [25,50,75,150,150,150,250],
    [25,50,75,150,150,150,250],
    [25,50,75,150,150,150,250],
    [25,50,75,150,150,150,250],
    [25,50,75,150,150,150,250],
    [25,50,75,150,150,150,250],
    [25,50,75,150,150,150,250],
    [25,50,75,150,150,150,250],
    [25,50,75,150,150,150,250],
    [25,50,75,150,150,150,250],
    [25,50,75,150,150,150,250],
    [25,50,75,150,150,150,250],
    [25,50,75,150,150,150,250],
    [25,50,75,150,150,150,250],
    [25,50,75,150,150,150,250],
    [25,50,75,150,150,150,250],
    [25,50,75,150,150,150,250],
    [25,50,75,150,150,150,250],
    [25,50,75,150,150,150,250],
    [25,50,75,150,150,150,250],
    [25,50,75,150,150,150,250],
    [25,50,75,150,150,150,250],
    [25,50,75,150,150,150,250]
  ];
BEGIN
  IF ((campaign->>'location') ~ '^[0-9]{1,9}$') IS NOT TRUE OR
     ((campaign->>'levelIndex') ~ '^[0-6]$') IS NOT TRUE OR
     layout NOT IN ('', 'previous', 'itinerary') THEN RETURN NULL; END IF;
  venue := (campaign->>'levelIndex')::int + 1;
  city := (campaign->>'location')::int % 60 + 1;
  IF jsonb_typeof(stations) IS DISTINCT FROM 'array' THEN RETURN NULL; END IF;
  station_count := jsonb_array_length(stations);
  -- Older checkpoints have no layout marker. Updated clients can also finish a
  -- legacy venue, so client version alone cannot identify which layout is valid.
  IF layout <> 'previous' AND station_count=counts[city][venue] THEN
    station_cap := caps[city][venue];
  END IF;
  IF layout <> 'itinerary' AND station_count=legacy_count[venue] THEN
    station_cap := greatest(station_cap, legacy_cap[venue]);
  END IF;
  IF station_cap IS NULL THEN RETURN NULL; END IF;
  SELECT sum(n) INTO total FROM (
    SELECT CASE WHEN jsonb_typeof(v)='number' AND v::text ~ '^[0-9]{1,3}$'
                THEN v::text::int END n FROM jsonb_array_elements(stations) v
  ) ranks HAVING count(n)=station_count AND max(n)<=station_cap;
  RETURN ((campaign->>'location')::bigint * 7 + venue) * 10000 + total;
END $$;

-- Repair only missing/lower ranks from valid stored progress. Do not overwrite
-- backups, revisions, resets, or a newer checkpoint's higher score. Existing rank
-- change triggers enqueue these corrections for Redis, including older APIs.
UPDATE players SET campaign_score=campaign_rank_score(backup->'campaign')
WHERE deleted_at IS NULL AND backup IS NOT NULL
  AND campaign_rank_score(backup->'campaign') IS NOT NULL
  AND (campaign_score IS NULL OR campaign_score < campaign_rank_score(backup->'campaign'));
