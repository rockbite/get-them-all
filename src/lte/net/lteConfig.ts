import { productionBaseUrl, stagingBaseUrl } from '../../../config/lte.json';
import { stagingBuild } from '../../shared/constants';

export const defaultGameApi = stagingBuild ? stagingBaseUrl : productionBaseUrl;

export function readLteConfig(env: Record<string, unknown>, platform = 'web') {
  const endpoint = platform === 'android'
    ? env.VITE_ANDROID_LTE_BASE_URL ?? defaultGameApi
    : env.VITE_LTE_BASE_URL;
  const baseUrl = String(endpoint ?? '')
    .trim()
    .replace(/\/+$/, '');
  const nativeStaging = stagingBuild && !env.DEV && platform !== 'web';
  if ((env.VITE_BUILD_CHANNEL || (nativeStaging && baseUrl)) && baseUrl !== defaultGameApi)
    throw Error('Game backend does not match the packaged environment');
  return { enabled: !!baseUrl, baseUrl, disabledReason: baseUrl ? null : 'VITE_LTE_BASE_URL is empty' };
}
