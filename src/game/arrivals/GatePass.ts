export const passPerks = [
  { id: 'regulars', name: 'Regulars', detail: '+25% walk-ins per stamp', icon: 'people' },
  { id: 'seats', name: 'Fleet partner', detail: '+25% seats per stamp', icon: 'bus' },
  { id: 'invites', name: 'Guest list', detail: '+25% guest frequency per stamp', icon: 'guests' },
] as const;
export type Perk = typeof passPerks[number]['id'];
export interface GatePass {
  branches: number;
  lifetime: number;
  stamps: number;
  regulars: number;
  seats: number;
  invites: number;
}
export const newPass = (): GatePass => ({ branches: 0, lifetime: 0, stamps: 0, regulars: 0, seats: 0, invites: 0 });
export function branchReward(admitted: number) {
  return Math.min(1073741823, Math.floor(11 * (Math.max(0, admitted) / 100000) ** .7));
}
