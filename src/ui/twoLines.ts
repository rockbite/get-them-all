import type { GameLabel } from './GameLabel';

const cjk = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u;
const kana = /[\p{Script=Hiragana}\p{Script=Katakana}]/u;
const closing = /^[、。，．・：；？！ー々ぁぃぅぇぉっゃゅょァィゥェォッャュョ）］｝〉》」』】％%]/u;
const opening = /[（［｛〈《「『【]$/u;
const segmenters = new Map<string, Intl.Segmenter>();

/** Keep punctuation, compact numbers and Latin abbreviations intact on narrow Japanese and Chinese cards. */
function cjkBreak(title: string) {
  const locale = kana.test(title) ? 'ja' : 'zh';
  let segmenter = segmenters.get(locale);
  if (!segmenter && typeof Intl.Segmenter === 'function') {
    segmenter = new Intl.Segmenter(locale, { granularity: 'word' });
    segmenters.set(locale, segmenter);
  }
  const edges = segmenter ? Array.from(segmenter.segment(title), part => part.index) : [];
  const fits = (at: number) => {
    if (!at || at >= title.length || opening.test(title.slice(0, at)) || closing.test(title.slice(at))) return false;
    return !(/[A-Za-z0-9.,]$/.test(title.slice(0, at)) && /^[A-Za-z0-9.,]/.test(title.slice(at)));
  };
  // Prefer whole words; fall back to character boundaries for a single long compound.
  let candidates = edges.filter(fits);
  if (!candidates.length) {
    let at = 0;
    for (const char of title) {
      at += char.length;
      if (fits(at)) candidates.push(at);
    }
  }
  return candidates.reduce((best, at) => best < 0 || Math.abs(at - title.length / 2) < Math.abs(best - title.length / 2) ? at : best, -1);
}

/** Balance a two-line caption at a word boundary appropriate to its script. */
export function twoLines(title: string) {
  if (title.includes('\n')) return title;
  if (cjk.test(title)) {
    const at = cjkBreak(title);
    return at < 0 ? title : title.slice(0, at).trimEnd() + '\n' + title.slice(at).trimStart();
  }
  const middle = (title.length - 1) / 2;
  let split = -1;
  for (let at = title.indexOf(' '); at >= 0; at = title.indexOf(' ', at + 1)) {
    if (split < 0 || Math.abs(at - middle) < Math.abs(split - middle)) split = at;
  }
  if (split >= 0) return title.slice(0, split) + '\n' + title.slice(split + 1);
  const hyphen = title.indexOf('-');
  return hyphen > 0 && hyphen < title.length - 1
    ? title.slice(0, hyphen + 1) + '\n' + title.slice(hyphen + 1)
    : title;
}

export function usesCjkBreaks(text: string) { return cjk.test(text); }

/** Fit a label in `width`: one line when it fits, else two balanced lines, then shrink.
 * Returns whether it wrapped, so the caller can make room for the second line. */
export function wrapToFit(label: Pick<GameLabel, 'text' | 'scale' | 'getLocalBounds'>, text: string, width: number) {
  label.text = text;
  label.scale.set(1);
  if (label.getLocalBounds().width > width) label.text = twoLines(text);
  label.scale.set(Math.min(1, width / Math.max(1, label.getLocalBounds().width)));
  return label.text.includes('\n');
}
