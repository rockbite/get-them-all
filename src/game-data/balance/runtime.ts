import { bundledBalance, type BalanceData } from './source';
import type { BalanceArtifact } from './contracts';

type Binding = (data: BalanceData) => void;
const bindings: Binding[] = [];
let current = bundledBalance;
let artifact: BalanceArtifact | undefined;
/** Cold startup bindings refresh derived catalogs in dependency registration order. Hot reads use ordinary ES bindings. */
export function bindBalance(binding: Binding) { binding(current); bindings.push(binding); }
export function activeBalance() { return current; }
export function activeBalanceArtifact() { return artifact; }
export function activateBalance(data: BalanceData, next?: BalanceArtifact) {
  const previous = current, previousArtifact = artifact;
  try {
    current = data;
    for (const binding of bindings) binding(data);
    artifact = next;
  } catch (error) {
    current = previous;
    for (const binding of bindings) binding(previous);
    artifact = previousArtifact;
    throw error;
  }
}

export let economy = current.economy;
export let shops = current.shops;
export let wheel = current.wheel;
export let earlyWheel = current.earlyWheel;
export let progression = current.progression;
export let managers = current.managers;
bindBalance(data => {
  economy = data.economy; shops = data.shops; wheel = data.wheel; earlyWheel = data.earlyWheel;
  progression = data.progression; managers = data.managers;
});
