export interface MarkerContext {
  readonly nowMs: number;
  readonly flags: ReadonlySet<string>;
}

export interface GameMarkerProvider {
  readonly id: string;
  readonly children?: readonly string[];
  evaluate(context: MarkerContext): { count: number; nextRecheckAtMs?: number };
}

interface MarkerState {
  selfCount: number;
  count: number;
  nextRecheckAtMs?: number;
}

/** Compile the level's provider forest in child-first order, validating its wiring before any UI binds. */
function orderProviders(providers: readonly GameMarkerProvider[]) {
  const byId = new Map(providers.map(provider => [provider.id, provider]));
  if (byId.size !== providers.length) throw new Error('Duplicate game marker id');
  const children = new Set<string>(), visiting = new Set<string>(), done = new Set<string>();
  const ordered: GameMarkerProvider[] = [];
  function visit(provider: GameMarkerProvider) {
    if (visiting.has(provider.id)) throw new Error('Game marker cycle at ' + provider.id);
    if (done.has(provider.id)) return;
    visiting.add(provider.id);
    for (const id of provider.children ?? []) {
      const child = byId.get(id);
      if (!child) throw new Error('Missing child game marker ' + id);
      if (children.has(id)) throw new Error('Repeated child game marker ' + id);
      children.add(id);
      visit(child);
    }
    visiting.delete(provider.id);
    done.add(provider.id);
    ordered.push(provider);
  }
  providers.forEach(visit);
  return ordered;
}

export class GameMarkerManager {
  private providers: GameMarkerProvider[] = [];
  private readonly states = new Map<string, MarkerState>();
  private readonly listeners = new Map<string, Set<(count: number) => void>>();
  private readonly flags = new Set<string>();
  private timer?: ReturnType<typeof setTimeout>;
  private queued = false;
  private disposed = false;

  constructor(providers: readonly GameMarkerProvider[]) {
    this.setProviders(providers);
  }

  setProviders(providers: readonly GameMarkerProvider[]) {
    this.providers = orderProviders(providers);
    this.states.clear();
    this.refresh();
    for (const [id, listeners] of this.listeners) {
      if (!this.states.has(id)) listeners.forEach(notify => notify(0));
    }
  }

  state(id: string): Readonly<MarkerState> {
    const state = this.states.get(id);
    if (!state) throw new Error('Unknown game marker ' + id);
    return state;
  }

  inspect(id?: string) {
    if (id !== undefined) this.state(id);
    return this.providers.filter(provider => id === undefined || provider.id === id).map(provider => ({
      id: provider.id, children: provider.children ?? [], ...this.state(provider.id),
      registrations: this.listeners.get(provider.id)?.size ?? 0,
    }));
  }

  subscribe(id: string, notify: (count: number) => void) {
    const state = this.state(id);
    let listeners = this.listeners.get(id);
    if (!listeners) this.listeners.set(id, listeners = new Set());
    listeners.add(notify);
    notify(state.count);
    return () => {
      listeners.delete(notify);
      if (!listeners.size && this.listeners.get(id) === listeners) this.listeners.delete(id);
    };
  }

  setFlag(id: string, enabled: boolean) {
    if (this.flags.has(id) === enabled) return;
    if (enabled) this.flags.add(id);
    else this.flags.delete(id);
    this.requestRefresh();
  }

  readonly requestRefresh = () => {
    if (this.disposed || this.queued) return;
    this.queued = true;
    queueMicrotask(() => {
      this.queued = false;
      if (!this.disposed) this.refresh();
    });
  };

  private refresh() {
    clearTimeout(this.timer);
    const context = { nowMs: Date.now(), flags: this.flags };
    let earliest = Infinity;
    for (const provider of this.providers) {
      let selfCount = 0, next = Infinity;
      try {
        const result = provider.evaluate(context);
        if (Number.isFinite(result.count)) selfCount = Math.max(0, Math.floor(result.count));
        const time = result.nextRecheckAtMs;
        if (time !== undefined && Number.isFinite(time) && time > context.nowMs) next = time;
      } catch (error) {
        console.error('Could not evaluate game marker ' + provider.id, error);
      }
      let count = selfCount;
      for (const child of provider.children ?? []) {
        const state = this.state(child);
        count += state.count;
        next = Math.min(next, state.nextRecheckAtMs ?? Infinity);
      }
      earliest = Math.min(earliest, next);
      const previous = this.states.get(provider.id);
      const nextRecheckAtMs = next === Infinity ? undefined : next;
      if (previous && previous.count === count && previous.selfCount === selfCount && previous.nextRecheckAtMs === nextRecheckAtMs) continue;
      this.states.set(provider.id, { selfCount, count, nextRecheckAtMs });
      if (count !== previous?.count) this.listeners.get(provider.id)?.forEach(notify => notify(count));
    }
    if (earliest !== Infinity) this.timer = setTimeout(this.requestRefresh, Math.min(2_147_483_647, earliest - Date.now()));
  }

  dispose() {
    this.disposed = true;
    clearTimeout(this.timer);
    this.listeners.clear();
  }
}
