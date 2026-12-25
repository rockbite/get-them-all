/** Presentation edge detection: no restored/rebuilt-card chimes and at most one cue per run. */
export class FinishReadyCue {
  private run?: object;
  private announced = false;

  update(run: object, ready: boolean, presented: boolean) {
    if (run !== this.run) {
      this.run = run;
      this.announced = ready; // An already-ready restored venue is not a new unlock.
      return false;
    }
    if (!ready || !presented || this.announced) return false;
    this.announced = true;
    return true;
  }
}
