export function readConfig(env: NodeJS.ProcessEnv) {
  function setting(key: string, empty = false) {
    const value = env[key];
    if (value === undefined || (!empty && !value.trim())) throw Error('Missing ' + key);
    return value.trim();
  }
  function integer(key: string, min = 1) {
    const value = Number(setting(key));
    if (!Number.isSafeInteger(value) || value < min) throw Error('Invalid ' + key);
    return value;
  }
  function connection(key: string, protocols: readonly string[]) {
    const raw = setting(key);
    try {
      if (protocols.includes(new URL(raw).protocol)) return raw;
    } catch {
      /* Report the setting name below. */
    }
    throw Error('Invalid ' + key);
  }
  const port = integer('PORT');
  if (port > 65535) throw Error('Invalid PORT');
  const corsOrigins = setting('LTE_CORS_ORIGINS', true)
    .split(',')
    .map((v) => v.trim())
    .filter(Boolean);
  for (const origin of corsOrigins) {
    try {
      const url = new URL(origin);
      if (url.origin === origin && ['http:', 'https:'].includes(url.protocol)) continue;
    } catch {
      /* Invalid origin. */
    }
    throw Error('Invalid LTE_CORS_ORIGINS');
  }
  const awardRetentionDays = Number(env.AWARD_RETENTION_DAYS ?? '30');
  if (!Number.isSafeInteger(awardRetentionDays) || awardRetentionDays < 1)
    throw Error('Invalid AWARD_RETENTION_DAYS');
  const mode = setting('LTE_ENV');
  if (!['local', 'staging', 'production'].includes(mode)) throw Error('Invalid LTE_ENV');
  const proxy = setting('LTE_TRUST_PROXY');
  if (!['true', 'false'].includes(proxy)) throw Error('Invalid LTE_TRUST_PROXY');
  // Enable only after every API replica has the aggregate-revision reader.
  const concurrentScores = env.LTE_CONCURRENT_SCORES ?? 'false';
  if (!['true', 'false'].includes(concurrentScores)) throw Error('Invalid LTE_CONCURRENT_SCORES');
  const sharedBucketFinalization = env.LTE_SHARED_BUCKET_FINALIZATION ?? 'false';
  if (!['true', 'false'].includes(sharedBucketFinalization)) throw Error('Invalid LTE_SHARED_BUCKET_FINALIZATION');
  const experimentWorkerDigest = env.EXPERIMENT_RESULTS_KEY_SHA256;
  // Opt-in: existing deployments do not expose metrics or start collectors.
  const metricsToken = env.METRICS_TOKEN;
  if (metricsToken !== undefined && !/^[A-Za-z0-9_-]{32,128}$/.test(metricsToken))
    throw Error('Invalid METRICS_TOKEN');
  if (experimentWorkerDigest && !/^[a-f0-9]{64}$/.test(experimentWorkerDigest))
    throw Error('Invalid EXPERIMENT_RESULTS_KEY_SHA256');
  const googleDomain = (env.ADMIN_GOOGLE_DOMAIN ?? 'rockbitegames.com').trim().toLowerCase();
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(googleDomain)) throw Error('Invalid ADMIN_GOOGLE_DOMAIN');
  return {
    moderators: (env.PLAYER_MODERATORS ?? '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean),
    nicknameSearch: (env.ADMIN_NICKNAME_SEARCH ?? 'true') === 'true',
    playerDataOperators: (env.PLAYER_DATA_OPERATORS ?? '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean),
    metricsToken,
    concurrentScores: concurrentScores === 'true',
    sharedBucketFinalization: sharedBucketFinalization === 'true',
    experimentWorkerDigest,
    /** The public OAuth client ID for operator sign-in. Sign-in is unavailable without it. */
    googleClientId: env.GOOGLE_CLIENT_ID?.trim() || undefined,
    /** Only this Google Workspace domain can join without an invitation. */
    googleDomain,
    resendApiKey: env.RESEND_API_KEY?.trim() || undefined,
    emailFrom: env.EMAIL_FROM?.trim(),
    adminDashboardUrl: env.ADMIN_DASHBOARD_URL?.trim(),
    appAppleId: env.APPLE_APP_ID ? integer('APPLE_APP_ID') : undefined,
    purchaseValidatorUrl: (env.PURCHASE_VALIDATION_BASE_URL ?? '').replace(/\/+$/, ''),
    awardRetentionDays,
    env: mode,
    host: setting('HOST'),
    port,
    databaseUrl: connection('DATABASE_URL', ['postgres:', 'postgresql:']),
    dbPoolMax: env.LTE_DB_POOL_MAX === undefined ? 10 : integer('LTE_DB_POOL_MAX'),
    redisUrl: connection('REDIS_URL', ['redis:', 'rediss:']),
    redisPrefix: setting('LTE_REDIS_PREFIX'),
    gameClientId: setting('LTE_GAME_CLIENT_ID'),
    contentDir: setting('LTE_CONTENT_DIR'),
    corsOrigins,
    trustProxy: proxy === 'true',
    calendarPollS: integer('LTE_CALENDAR_POLL_S'),
    nextLookaheadDays: integer('LTE_NEXT_LOOKAHEAD_DAYS'),
    minLeadS: integer('LTE_MIN_LEAD_S', 0),
    minDurationS: integer('LTE_MIN_DURATION_S'),
    endChangeNoticeS: integer('LTE_END_CHANGE_NOTICE_S'),
    finalizeGraceS: integer('LTE_FINALIZE_GRACE_S'),
    sweepMs: integer('LTE_SWEEP_MS'),
  };
}
export type Config = ReturnType<typeof readConfig>;
