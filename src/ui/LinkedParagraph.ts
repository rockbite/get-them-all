import type { Container } from 'pixi.js';
import { rightToLeft } from '../localization/direction';
import { type HudKit, ink } from './HudKit';

/** A stretch of one sentence. A run with `link` is drawn as that link and reported with its tap areas. */
export interface ParagraphRun { readonly text: string; readonly link?: string }
export interface LinkArea { readonly link: string; readonly x: number; readonly y: number; readonly width: number; readonly height: number }

export const linkBlue = 0x2a6cc6;
const closeUp = /^[\s、。，．・：；？！）」』】%]/u;
const segmenters = new Map<string, Intl.Segmenter>();

/** Break points: after spaces, and between words for scripts written without them. */
export function paragraphTokens(text: string) {
  if (!/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(text) || typeof Intl.Segmenter !== 'function') {
    return text.match(/\S+\s*|\s+/gu) ?? [];
  }
  const locale = /[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(text) ? 'ja' : 'zh';
  let segmenter = segmenters.get(locale);
  if (!segmenter) segmenters.set(locale, segmenter = new Intl.Segmenter(locale, { granularity: 'word' }));
  const words: string[] = [];
  for (const { segment } of segmenter.segment(text)) {
    if (words.length && closeUp.test(segment)) words[words.length - 1] += segment;
    else words.push(segment);
  }
  return words;
}

/** Split a translated sentence at named placeholders, each of which becomes a link showing its own text. */
export function linkRuns(sentence: string, links: Readonly<Record<string, string>>): ParagraphRun[] {
  const runs: ParagraphRun[] = [];
  for (const part of sentence.split(/(\{\w+\})/u)) {
    if (!part) continue;
    const link = /^\{\w+\}$/u.test(part) ? part.slice(1, -1) : undefined;
    if (link === undefined) { runs.push({ text: part }); continue; }
    if (!(link in links)) throw Error(`The sentence has no link named ${link}: ${sentence}`);
    runs.push({ text: links[link], link });
  }
  return runs;
}

type Piece = { text: string; link?: string };

/**
 * Wraps runs into lines of `width`, starting at (x, y) on the reading edge. Adjacent words of one run share a
 * label so Arabic keeps its shaping, and a link that wraps reports one tap area per line.
 */
export function linkedParagraph(kit: HudKit, parent: Container, runs: readonly ParagraphRun[], x: number, y: number,
  width: number, size: number, color = ink) {
  const lineHeight = Math.round(size * 1.3);
  const probe = kit.label(parent, '', 0, 0, size);
  const measure = (text: string) => {
    probe.text = text;
    return probe.width;
  };
  // Bitmap layout leaves out spaces at either end of a label, so the paragraph adds them itself.
  const space = Math.max(0, measure('x x') - measure('xx'));
  const extent = (text: string) => {
    const core = text.trim();
    return {
      core, width: core ? measure(core) : 0,
      lead: (text.length - text.trimStart().length) * space,
      trail: core ? (text.length - text.trimEnd().length) * space : 0,
    };
  };
  const lineWidth = (line: readonly Piece[]) => line.reduce((sum, piece, index) => {
    const { lead, width, trail } = extent(piece.text);
    return sum + lead + width + (index === line.length - 1 ? 0 : trail);
  }, 0);
  const lines: Piece[][] = [[]];
  for (const run of runs) {
    for (const token of paragraphTokens(run.text)) {
      let line = lines[lines.length - 1];
      const tail = line.at(-1);
      const next = tail && tail.link === run.link ? [...line.slice(0, -1), { link: run.link, text: tail.text + token }]
        : [...line, { link: run.link, text: token }];
      if (line.length && lineWidth(next) > width) {
        if (!token.trim()) continue;
        lines.push(line = []);
      } else if (line.length) {
        lines[lines.length - 1] = next;
        continue;
      }
      if (token.trim()) line.push({ link: run.link, text: token.trimStart() });
    }
  }
  const areas: LinkArea[] = [];
  const rtl = rightToLeft();
  lines.forEach((line, row) => {
    const centre = y + lineHeight * (row + .5);
    let cursor = rtl ? x + width : x;
    for (const piece of line) {
      const { core, width: drawn, lead, trail } = extent(piece.text);
      const left = rtl ? cursor - lead - drawn : cursor + lead;
      kit.label(parent, core, left, centre, size, piece.link ? linkBlue : color);
      if (piece.link) {
        kit.rule(parent, left, Math.round(centre + size * .55), drawn, 1, linkBlue);
        areas.push({ link: piece.link, x: left - 3, y: centre - lineHeight / 2 - 4, width: drawn + 6, height: lineHeight + 8 });
      }
      cursor += (rtl ? -1 : 1) * (lead + drawn + trail);
    }
  });
  probe.destroy();
  return { height: lines.length * lineHeight, areas };
}
