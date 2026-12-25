export type TutorialEvent = 'level-started' | 'people-admitted' | 'admission-quest-claimed' | 'wheel-turned' | 'station-affordable' | 'station-upgraded'
  | 'gem-earned' | 'upgrade-affordable' | 'income-boost-available' | 'balloon-offer-available';

const notify = (listener: () => void) => listener();

// Milestone names are the whole event. Dispatch reuses the listeners without
// allocating payload objects, iterators or listener snapshots.
export class TutorialEvents {
  private readonly listeners = new Map<TutorialEvent, Set<() => void>>();

  on(event: TutorialEvent, listener: () => void) {
    let listeners = this.listeners.get(event);
    if (!listeners) {
      listeners = new Set();
      this.listeners.set(event, listeners);
    }
    listeners.add(listener);
    return () => listeners.delete(listener);
  }

  emit(event: TutorialEvent) {
    this.listeners.get(event)?.forEach(notify);
  }
}
