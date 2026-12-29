import { ParkBuildTutorial } from './ParkBuildTutorial';

interface ArrivalCrowd {
  readonly arrivalsPending: boolean;
  welcomeVisitors(): void;
}
interface ArrivalView {
  focusArrivals(): void;
  focusAttraction(id: number): void;
}

/** Finish actual crowd movement, then give the camera time to reveal the build target. */
export class ParkArrivalIntro {
  private started = false;
  private focusedPlot = false;
  private settleTime = 0;
  ready = false;

  constructor(private readonly crowd: ArrivalCrowd, private readonly view: ArrivalView) {}

  update(dt: number) {
    if (this.ready || dt <= 0) return;
    if (!this.started) {
      this.started = true;
      this.crowd.welcomeVisitors();
      this.view.focusArrivals();
    }
    if (this.crowd.arrivalsPending) return;
    if (!this.focusedPlot) {
      this.focusedPlot = true;
      this.view.focusAttraction(ParkBuildTutorial.attraction.id);
    }
    this.settleTime += dt;
    this.ready = this.settleTime >= .8;
  }
}
