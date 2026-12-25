/** Only the retired gate emitted route unlocks and gate_N branch-completion events. */
export function legacyAnalyticsVenue(value: unknown): number | undefined {
  const state = value as { version?: unknown; features?: unknown; pending?: unknown } | undefined;
  if (state?.version !== 1 || !Array.isArray(state.features)) return;
  const features = new Set(state.features);
  if (Array.isArray(state.pending)) {
    for (const event of state.pending) {
      const params = event?.params;
      if (event?.name === 'gate_reset' && Number.isSafeInteger(params?.from_gate) && params.from_gate >= 1 &&
          Number.isSafeInteger(params.to_gate) && params.to_gate === params.from_gate + 1) return 3;
      if (event?.name === 'level' && Number.isSafeInteger(params?.level) && params.level >= 2 &&
          params.level_name === 'gate_' + params.level) return 3;
      if (event?.name === 'feature_unlock') features.add(params?.feature_id);
    }
  }
  if (features.has('route_plane') || features.has('world_tours') || features.has('campaign')) return 3;
  // Either a final blade or a completed branch unlocked the gate pass.
  if (features.has('route_train') || features.has('route_metro') || features.has('new_gate') || features.has('gate_pass')) return 2;
  if (features.has('route_ferry') || features.has('route_bus') || features.has('automatic_rush')) return 1;
}
