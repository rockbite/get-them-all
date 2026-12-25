// Reference ratings and contact drive. Bend angles use Three’s +Y rotor convention.
export const bladeProfiles = [
  { count: 4, ratedTip: 8, bend: 0, power: 1, minRpm: 0, push: 0, pump: 0, hubShare: 0 },
  { count: 4, ratedTip: 12, bend: -.349, power: 1.3, minRpm: 0, push: 6, pump: .12, hubShare: 0 },
  { count: 4, ratedTip: 22, bend: .838, power: 1.2, minRpm: 28, push: 11, pump: .45, hubShare: .30 },
  { count: 3, ratedTip: 28, bend: .524, power: 1.2, minRpm: 32, push: 13, pump: .50, hubShare: 0 },
  { count: 4, ratedTip: 34, bend: 1.92, power: 1, minRpm: 36, push: 20, pump: .70, hubShare: 0 },
  { count: 10, ratedTip: 42, bend: .6981317, power: 1.4, minRpm: 40, push: 22, pump: .75, hubShare: 0 },
] as const;

export function ratedAngularSpeed(level: number, radius: number) {
  const profile = bladeProfiles[level];
  return Math.max(profile.minRpm * Math.PI / 30, profile.ratedTip / Math.max(.5, radius - .05));
}
