-- Dashboard-only key documentation. Config delivery selects its own columns, so clients never see these.
LOCK TABLE remote_config IN SHARE ROW EXCLUSIVE MODE;
ALTER TABLE remote_config
  ADD COLUMN description text NOT NULL DEFAULT '',
  ADD COLUMN format text NOT NULL DEFAULT 'text' CHECK (format IN ('text', 'json')),
  -- json, not jsonb: keep the authored field order for the editor's field list.
  ADD COLUMN schema json;

UPDATE remote_config SET description =
  'Base payout formula for ring balloons across the campaign. Blank (or anything unrecognized) uses Get Them Out scheduled passenger production; "eatventure" uses station value plus purchased profit upgrades divided by base preparation time. Case and surrounding spaces are ignored. Gem and event balloons keep their own rules.'
WHERE key = 'balloon_formula';

UPDATE remote_config SET description =
  'Multiplies the ring balloon offer from either formula in every campaign venue. Positive decimals such as 2.5 work; the result rounds to whole rings, minimum one. Zero or negative uses the usual offer. Keep equal across groups when testing balloon_formula alone.'
WHERE key = 'balloon_reward_multiplier';

UPDATE remote_config SET description =
  'Turns the campaign vault on or off. A local playtest override (vault test mode cheat) takes precedence.'
WHERE key = 'campaign_vault_enabled';

UPDATE remote_config SET description =
  'Campaign price profile. Scales station openings, ranks, upgrade-list prices and renovation, and can smooth the first station''s early rank prices. Delivered as an object, so only newer clients receive it. A missing or invalid profile uses ordinary prices.',
  schema = '{
    "type": "object",
    "required": ["priceMultiplier", "smoothEarlyRanks"],
    "additionalProperties": false,
    "properties": {
      "priceMultiplier": {
        "type": "number", "exclusiveMinimum": 0, "default": 1,
        "description": "Multiplies campaign station opening, rank, upgrade-list and renovation prices. 1 is ordinary pricing; 0.6 is the Eatventure-style easy profile."
      },
      "smoothEarlyRanks": {
        "type": "boolean", "default": false,
        "description": "Linearly interpolates the first station''s early rank prices up to the first regular rank price above 10 rings."
      }
    },
    "examples": [{ "priceMultiplier": 0.6, "smoothEarlyRanks": true }]
  }'
WHERE key = 'difficulty_variant';

UPDATE remote_config SET format = 'json', description =
  'Interstitial ad policy as JSON text. Blank or {} uses the game defaults; each missing or invalid field falls back to its own default, and malformed JSON uses all defaults. All triggers respect purchase protection, No Ads, session grace and ad spacing.',
  schema = '{
    "type": "object",
    "additionalProperties": false,
    "properties": {
      "start": {
        "type": "object", "additionalProperties": false,
        "description": "When interstitials begin for a player.",
        "properties": {
          "campaignVenue": { "type": "integer", "minimum": 1, "default": 3, "description": "Campaign venue (starting at 1) where interstitials may begin." },
          "stationProgressPercent": { "type": "number", "minimum": 0, "maximum": 100, "default": 50, "description": "Station progress within that venue, in percent, before the first interstitial." }
        }
      },
      "triggers": {
        "type": "object", "additionalProperties": false,
        "description": "Moments that may show an interstitial. Upgrade triggers require a purchase during that visit.",
        "properties": {
          "doorUpgradeVisitFinished": { "type": "boolean", "default": true, "description": "After closing the door upgrade view, if something was bought." },
          "stationUpgradeVisitFinished": { "type": "boolean", "default": true, "description": "After closing a station upgrade view, if something was bought." },
          "generalUpgradeVisitFinished": { "type": "boolean", "default": true, "description": "After closing the general upgrade list, if something was bought." },
          "levelFinished": { "type": "boolean", "default": false, "description": "After the level-finished transition." },
          "offlineEarningsCollected": { "type": "boolean", "default": false, "description": "After a plain offline-earnings collection closes. Rewarded and ticket collections skip it." }
        }
      },
      "cooldowns": {
        "type": "object", "additionalProperties": false,
        "description": "Spacing between ads and after purchases.",
        "properties": {
          "afterInterstitialSeconds": { "type": "number", "minimum": 0, "default": 180, "description": "Seconds after an interstitial before the next one." },
          "afterRewardedAdSeconds": { "type": "number", "minimum": 0, "default": 180, "description": "Seconds after a rewarded ad before an interstitial." },
          "afterPurchaseDays": { "type": "number", "minimum": 0, "default": 15, "description": "Days without interstitials after any purchase." }
        }
      },
      "sessionGrace": {
        "type": "object", "additionalProperties": false,
        "description": "Quiet period at the start of a session.",
        "properties": {
          "activeSeconds": { "type": "number", "minimum": 0, "default": 120, "description": "Seconds of active play at session start without interstitials." },
          "reapplyAfterBackgroundSeconds": { "type": "number", "minimum": 0, "default": 300, "description": "Time in background, in seconds, after which the grace period applies again." }
        }
      },
      "showImmediatelyAfterPlayWithAds": {
        "type": "boolean", "default": false,
        "description": "When the Play with Ads warning closes, try one ad right away instead of restarting the spacing timer. If none is ready, the next eligible trigger can try again."
      }
    },
    "examples": [{
      "start": { "campaignVenue": 3, "stationProgressPercent": 50 },
      "triggers": { "doorUpgradeVisitFinished": true, "stationUpgradeVisitFinished": true, "generalUpgradeVisitFinished": true, "levelFinished": false, "offlineEarningsCollected": false },
      "cooldowns": { "afterInterstitialSeconds": 180, "afterRewardedAdSeconds": 180, "afterPurchaseDays": 15 },
      "sessionGrace": { "activeSeconds": 120, "reapplyAfterBackgroundSeconds": 300 },
      "showImmediatelyAfterPlayWithAds": false
    }]
  }'
WHERE key = 'interstitial_policy';

UPDATE remote_config SET format = 'json', description =
  'First campaign ×2 income boost as JSON text. Blank, malformed JSON or tutorialEnabled other than true keeps the ordinary offer. Players who already activated an income boost keep the ordinary offer. A free activation records reward_claim with source tutorial.',
  schema = '{
    "type": "object",
    "additionalProperties": false,
    "properties": {
      "tutorialEnabled": { "type": "boolean", "default": false, "description": "Give the first ×2 income boost free as a tutorial step." },
      "tutorialBoostMinutes": { "type": "integer", "minimum": 1, "default": 5, "description": "Length of the free tutorial boost in whole minutes. Missing or invalid uses the usual 5 minutes." }
    },
    "examples": [{ "tutorialEnabled": true, "tutorialBoostMinutes": 3 }]
  }'
WHERE key = 'x2_boost_config';
