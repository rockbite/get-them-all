import { loadEnv } from 'vite';
import identity from './config/app.json' with { type: 'json' };
import integrations from './config/integrations.json' with { type: 'json' };
import androidAds from './config/android-ads.json' with { type: 'json' };

const env = { ...loadEnv('production', process.cwd(), ''), ...process.env };
function value(name) {
  if (!integrations.externalServicesEnabled) return undefined;
  const raw = env[name]?.trim();
  return raw && !/placeholder|replace_me|your_/i.test(raw) ? raw.replace(/\\n/g, '\n') : undefined;
}

const publicKey = value('CAPAWESOME_LIVE_UPDATE_PUBLIC_KEY');
const config = {
  ...identity, webDir: 'dist', backgroundColor: '#f8eddf', loggingBehavior: 'none',
  android: { backgroundColor: '#f8eddf' },
  ios: { contentInset: 'never', backgroundColor: '#f8eddf' },
  plugins: {
    RockbiteHelpshift: {
      domain: value('HELPSHIFT_DOMAIN'),
      androidPlatformId: value('HELPSHIFT_ANDROID_PLATFORM_ID'),
      iosPlatformId: value('HELPSHIFT_IOS_PLATFORM_ID'),
    },
    RockbitePrivacy: { admobAndroidAppId: value('VITE_ADMOB_ANDROID_APP_ID') ?? androidAds.admobAppId },
    RockbitePlayerIdentity: { projectId: value('PLAY_GAMES_PROJECT_ID'), serverClientId: value('PLAY_GAMES_SERVER_CLIENT_ID') },
    SystemBars: { insetsHandling: 'disable' },
    SplashScreen: { launchAutoHide: true, launchShowDuration: 3000, launchFadeOutDuration: 0, showSpinner: false, backgroundColor: '#f8eddf' },
    LiveUpdate: {
      appId: publicKey ? value('CAPAWESOME_LIVE_UPDATE_APP_ID') : undefined,
      publicKey, autoUpdateStrategy: 'none', readyTimeout: 30000,
      autoBlockRolledBackBundles: true, autoDeleteBundles: true,
    },
    RockbiteFirebaseIdentity: {
      providers: value('NATIVE_AUTH_PROVIDERS') || '',
      googleIosClientId: value('NATIVE_GOOGLE_IOS_CLIENT_ID'), googleWebClientId: value('NATIVE_GOOGLE_WEB_CLIENT_ID'), projectId: value('VITE_FIREBASE_PROJECT_ID'),
      senderId: value('VITE_FIREBASE_SENDER_ID'),
      androidAppId: value('NATIVE_FIREBASE_ANDROID_APP_ID'), iosAppId: value('VITE_FIREBASE_IOS_APP_ID'),
      androidApiKey: value('NATIVE_FIREBASE_ANDROID_API_KEY'), iosApiKey: value('VITE_FIREBASE_API_KEY'),
      facebookAppId: value('FACEBOOK_APP_ID'), facebookClientToken: value('FACEBOOK_CLIENT_TOKEN'),
    },
    PushNotifications: { presentationOptions: [] },
  },
};
// Capacitor 8 loads its JavaScript config through require().
export { config as 'module.exports' };
