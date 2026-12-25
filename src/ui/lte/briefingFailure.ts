import type { Message } from '../../localization';
/** A failed download is retryable. Incompatible content or an ended event needs dismissal. */
export const briefingFailures: Record<string, [Message, Message]> = {
  changed: ['This event was updated. Check the new package.', 'Retry'],
  storage: ['Could not save event files. Check available storage.', 'Retry'],
  offline: ["Can't reach the server. Try again.", 'Retry'],
  server: ["Can't reach the server. Try again.", 'Retry'],
  network: ['Could not download the event. Check your connection.', 'Retry'],
  integrity: ['Could not download the event. Check your connection.', 'Retry'],
  download: ['Could not download the event. Check your connection.', 'Retry'],
  content: ['This event could not be loaded.', 'Close'],
  invalid: ['This event could not be loaded.', 'Close'],
  'update-required': ['Update the game to play this event.', 'Close'],
  client_update_required: ['Update the game to play this event.', 'Close'],
  stale: ['This evacuation has ended.', 'OK'],
  occurrence_ended: ['This evacuation has ended.', 'OK'],
  occurrence_closed: ['This evacuation has ended.', 'OK'],
  occurrence_cancelled: ['This evacuation has ended.', 'OK'],
  occurrence_not_found: ['This evacuation has ended.', 'OK'],
  save: ['Could not open your event save.', 'Close'],
  'campaign-busy': ['Finish your level at Home first.', 'Close'],
  join_busy: ['Try again in a moment.', 'Retry'],
};
