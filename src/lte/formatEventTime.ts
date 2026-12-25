import { t } from '../localization';

export function formatEventTime(seconds: number) {
  const s = Math.max(0, Math.floor(seconds));
  const m = Math.floor(s / 60),
    h = Math.floor(m / 60);
  if (h >= 24) return t('{days}d {hours}h', { days: Math.floor(h / 24), hours: h % 24 });
  if (h >= 1) return t('{hours}h {minutes}m', { hours: h, minutes: m % 60 });
  return String(m).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0');
}
