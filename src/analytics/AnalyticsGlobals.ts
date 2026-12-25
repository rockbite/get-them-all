/** Wall-clock time in the player's timezone, without interpreting it in the receiver's timezone. */
export function formatLocalTime(value: number | string): string {
  return typeof value === 'string' ? value : new Date(value).toISOString().slice(0, 19).replace('T', ' ');
}

/** Move captured local time to a confirmed outcome, retaining the player's captured UTC offset. */
export function localTimeAt(local: number | string, captured: number, time: number): string {
  const origin = typeof local === 'number' ? local : Date.parse(local.replace(' ', 'T') + 'Z');
  const source = typeof local === 'number' ? captured : Math.floor(captured / 1000) * 1000;
  return formatLocalTime(origin + time - source);
}

/** Apply the public globals contract to new records and retained records at the delivery boundary. */
export function analyticsGlobals<T extends object>(params: T): Omit<T, 'deployment' | 'analytics_schema_version' | 'asset_build_id' | 'local_time'> & { local_time?: string } {
  const { deployment: _deployment, analytics_schema_version: _schemaVersion, asset_build_id: _assetBuild, local_time, ...rest } =
    params as T & { deployment?: unknown; analytics_schema_version?: unknown; asset_build_id?: unknown; local_time?: unknown };
  return { ...rest, ...(typeof local_time === 'number' || typeof local_time === 'string' ? { local_time: formatLocalTime(local_time) } : {}) };
}
