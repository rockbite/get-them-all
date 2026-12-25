import { t } from '../../localization';
import type { VideoOffer } from '../../ui/AdBreakDialog';

function descriptionParts() {
  // Keep the entire sentence together so translations can move and inflect the highlighted word.
  const marked = t('Claim {freeStart}free{freeEnd} rings from balloon!', { freeStart: '\u0001', freeEnd: '\u0002' });
  const [before, free, after] = marked.split(/[\u0001\u0002]/);
  return [{ text: before }, { text: free, color: 0xff8800 }, { text: after }];
}

/** Opt-in copy for Hayk ring offers. Getters follow language changes while the dialog is open. */
export const haykBalloonDialog: Pick<VideoOffer, 'watchLabel' | 'description' | 'descriptionParts'> = {
  get watchLabel() { return t('Claim'); },
  get description() { return descriptionParts().map(part => part.text).join(''); },
  get descriptionParts() { return descriptionParts(); },
};
