import { remoteConfig } from '../../remote-config/RemoteConfig';
import type { PlayerData } from '../../storage/PlayerSave';

export const campaignVaultKey = 'campaign_vault_enabled';

/** A local playtest override takes precedence over the launch's experiment assignment. */
export function vaultEnabled(data: Pick<PlayerData, 'vaultTestMode'>) {
  return data.vaultTestMode ? data.vaultTestMode === 'on' : remoteConfig.flag(campaignVaultKey, true);
}
