import { Capacitor, registerPlugin } from '@capacitor/core';
import { nativePlatform } from './NativePlatform';

type Style = 'soft' | 'crisp';
const haptics = registerPlugin<{ pulse(options: { style: Style; strength: number }): Promise<void> }>('RockbiteHaptics');
let pending = false;
let available = true;
let enabled = () => true;

/** The app owns the preference; scenes use the shared pulse service. */
export function bindHapticPreference(read: () => boolean, signal: AbortSignal) {
  enabled = read;
  signal.addEventListener('abort', () => { if (enabled === read) enabled = () => true; }, { once: true });
}

export function pulseWheel(speed: number, accent: boolean) {
  const strength = .18 + .12 * speed + (accent ? .09 : 0);
  pulse(accent ? 'crisp' : 'soft', nativePlatform.platform === 'android' ? strength * 1.12 : strength);
}

export function pulse(style: Style, strength: number) {
  if (document.hidden || !enabled()) return;
  if (!nativePlatform.isNative) {
    navigator.vibrate?.(Math.round(3 + strength * 9));
    return;
  }
  if (pending || !available || !Capacitor.isPluginAvailable('RockbiteHaptics')) return;
  pending = true;
  void haptics.pulse({ style, strength }).catch(error => {
    available = false;
    console.warn('Touch feedback unavailable.', error);
  }).finally(() => { pending = false; });
}
