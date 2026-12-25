/** Announce newly presented rewards once; restored rewards and card rebuilds stay quiet. */
export class CollectReadyCue {
  private run?: object;
  private readonly announced = new Set<string>();

  update(run: object, quests: readonly { id: string }[], readyMask: number, presentedMask: number) {
    const restored = run !== this.run;
    if (restored) { this.run = run; this.announced.clear(); }
    let chime = false;
    for (let i = 0; i < quests.length; i++) {
      const id = quests[i].id, bit = 1 << i;
      if (!(readyMask & bit) || this.announced.has(id)) continue;
      if (!restored && !(presentedMask & bit)) continue;
      this.announced.add(id);
      chime ||= !restored;
    }
    return chime;
  }
}
