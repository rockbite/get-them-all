import { App } from '@capacitor/app';
import { registerPlugin } from '@capacitor/core';
import { currentLocale, onLocaleChange } from '../../localization';
import { CLIENT_VERSION } from '../../shared/constants';
import { supportArticle, SupportService, type SupportContext, type SupportPlugin } from './SupportService';

const plugin = registerPlugin<SupportPlugin>('RockbiteHelpshift');

export function nativeSupport(player: () => string | undefined | null, context: () => SupportContext, signal: AbortSignal) {
  const support = new SupportService(plugin, CLIENT_VERSION, player, context, currentLocale);
  const stopLanguage = onLocaleChange(() => support.updateLanguage());
  // BridgeActivity and SceneDelegate both forward cold-start URLs to this retained Capacitor event.
  const links = App.addListener('appUrlOpen', ({ url }) => {
    const faqId = supportArticle(url);
    if (faqId) void support.show('article', faqId);
  });
  signal.addEventListener('abort', () => {
    stopLanguage();
    support.dispose();
    void links.then(handle => handle.remove()).catch(() => {});
  }, { once: true });
  return support;
}
