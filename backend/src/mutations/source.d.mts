import type { MutationMetadata } from '../../../src/game-data/balance/contracts';
export function normalizeMutationSource(value: unknown): { source: string; sourceHash: string };
export function validateMutationMetadata(value: unknown): MutationMetadata;
