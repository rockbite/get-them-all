import { readFileSync, writeFileSync } from 'node:fs';
import { loadEnv } from 'vite';
import integrations from '../config/integrations.json' with { type: 'json' };

// Capacitor loads the shared config once even when copying both native platforms.
if (process.env.CAPACITOR_PLATFORM_NAME === 'android') {
  const defaults = JSON.parse(readFileSync('config/android-auth.json', 'utf8'));
  const path = 'android/app/src/main/assets/capacitor.config.json';
  const config = JSON.parse(readFileSync(path, 'utf8'));
  const auth = config.plugins.RockbiteFirebaseIdentity;
  const env = integrations.externalServicesEnabled ? { ...loadEnv('production', process.cwd(), ''), ...process.env } : {};
  config.plugins.RockbiteFirebaseIdentity = {
    ...defaults,
    ...auth,
    providers: env.NATIVE_AUTH_PROVIDERS?.trim() ? auth.providers : defaults.providers,
  };
  writeFileSync(path, JSON.stringify(config, null, '\t') + '\n');
}
