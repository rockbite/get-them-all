import { hasUsableIntegrationValue, type DeploymentEnvironment } from '../runtimeConfig';

export function readPrivacyConfig(deployment: DeploymentEnvironment) {
  return { rulesetId: 'JZU4cW_IxJgAzW', debug: deployment === 'local' };
}

export type PrivacyConfig = ReturnType<typeof readPrivacyConfig> | { settingsId: string; debug: true };

export function list(value: string | boolean | undefined): string[] {
  return text(value).split(',').map(item => item.trim()).filter(hasUsableIntegrationValue);
}

function text(value: string | boolean | undefined): string {
  return typeof value === 'string' ? value.trim() : '';
}
