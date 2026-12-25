export function requireRuntimeEntry<T>(entries: ReadonlyMap<string, T>, id: string, label: string): T {
  const entry = entries.get(id);
  if (entry === undefined) throw new Error(`Unknown LTE ${label} '${id}'.`);
  return entry;
}
