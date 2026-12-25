import { cert, getApps, initializeApp } from 'firebase-admin/app';
import { getMessaging } from 'firebase-admin/messaging';
import { readFile } from 'node:fs/promises';
import es from '../../../src/localization/es/player';
import hy from '../../../src/localization/hy/player';

const locales = new Set(['ar', 'de', 'fr', 'it', 'ja', 'ko', 'pl', 'pt-BR', 'ru', 'tr', 'uk', 'zh']);
type PushText = 'A new event is open.' | 'Someone sent you a poop.' | 'Clean it up, or climb the ranks and send one back.';
const catalogs = new Map<string,Record<string,string>>([['es',es],['hy',hy]]);
export async function pushText(locale: string,message: PushText) {
  if (!catalogs.has(locale) && locales.has(locale)) {
    const url = new URL('../../../src/localization/locales/' + locale + '.json', import.meta.url);
    catalogs.set(locale, JSON.parse(await readFile(url, 'utf8')).messages);
  }
  return catalogs.get(locale)?.[message] ?? message;
}

export function nativeSender() {
  const credential = process.env.FIREBASE_PUSH_SERVICE_ACCOUNT_JSON;
  if (!credential) return null;
  const name = 'get-them-out-reminders';
  const app =
    getApps().find((app) => app.name === name) ??
    initializeApp({ credential: cert(JSON.parse(credential)) }, name);
  return getMessaging(app);
}

export async function sendEventPush(token: string, locale: string, expires: number, now: number) {
  const sender = nativeSender();
  if (!sender) throw Error('Native push sender unavailable');
  await sender.send({
    token,
    notification: { title: 'Get Them Out', body: await pushText(locale,'A new event is open.') },
    data: { reminder: 'event' },
    android: { ttl: expires - now, notification: { tag: 'event', channelId: 'return_reminders' } },
    apns: { headers: { 'apns-expiration': String(Math.floor(expires / 1000)), 'apns-collapse-id': 'event' } },
  });
}
