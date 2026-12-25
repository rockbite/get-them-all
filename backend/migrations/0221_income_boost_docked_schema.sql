-- Schema exported from the campaign boost flag's Zod definition.
UPDATE remote_config SET schema = '{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "title": "Campaign income boost button",
  "description": "False keeps the original lower-left tile. True shows the blue boost button above the center of the upgrade tray. The free first-boost tutorial is controlled separately by x2_boost_config.",
  "examples": [
    false,
    true
  ],
  "default": false,
  "type": "boolean"
}'::json, revision = DEFAULT
WHERE key = 'income_boost_docked' AND kind = 'flag' AND schema IS NULL;
