import { STORAGE_PREFIX } from '../../shared/constants';

/** The backend rejects replacements that arrived out of order (e.g. background then immediate return). */
export function nextReminderRevision() {
  const key = STORAGE_PREFIX + '-reminders:revision';
  const next = Math.max(Date.now() * 1000, (Number(localStorage.getItem(key)) || 0) + 1);
  localStorage.setItem(key, String(next));
  return next;
}
