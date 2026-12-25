/** Street-side band whose occupants press the front of the queue into the door. */
export const entryPressureDepth = 4;

export function entrancePace(pressure: number) {
  return 1 + 3 * pressure;
}

export function drumPace(tipSpeed: number) {
  return Math.min(2, 1 + .25 * tipSpeed);
}
