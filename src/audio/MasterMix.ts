import authored from './mix.json' with { type: 'json' };
import { masterParameters, readMasterSettings } from './MasterSettings';

let saved = readMasterSettings(authored.master);
export const masterMix = readMasterSettings(saved);
export function acceptMasterMix(value: unknown) { saved = readMasterSettings(value); }
export function resetMasterMix() { Object.assign(masterMix, readMasterSettings(saved)); }
if (import.meta.hot) import.meta.hot.accept('./mix.json', module => {
  if (!module) return;
  const clean = masterParameters.every(({ key }) => masterMix[key] === saved[key]);
  acceptMasterMix(module.default.master);
  if (clean) resetMasterMix();
});
