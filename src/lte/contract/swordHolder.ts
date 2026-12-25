import type { StandingEntry } from './competition';
export type SwordTarget = Omit<StandingEntry,'self'>;

export interface PoopDelivery {
  id: string;
  name: string;
  rank: number;
}

export interface SwordState {
  senderRanks: number;
  place: number;
  readyAt: number;
  targets: SwordTarget[];
  deliveries: PoopDelivery[];
}
