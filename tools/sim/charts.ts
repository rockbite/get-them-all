import { BigNumber } from '../../src/game-data/BigNumber';
import { duration, headcount, log10Of, rate, rings, share } from './format';
import { beatSizes } from './purchases';
import type { Moment, Played } from './simulate';
import { gapSizes, type Stats } from './summary';

/** Every chart of a level shares this frame and one time span, so their time axes line up down the page. */
export const frame = { width: 960, left: 64, right: 176 };
const plotWidth = frame.width - frame.left - frame.right, plotRight = frame.left + plotWidth;
/** Room under each plot for the time labels. */
const axisBand = 24;

export const esc = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
/** A coordinate, to a tenth of a pixel. */
const n = (value: number) => String(Math.round(value * 10) / 10);

type Scale = (value: number) => number;
const timeScale = (span: number): Scale => time => frame.left + plotWidth * time / span;
/** Maps powers of ten onto the plot. Anything below `least` sits on the bottom edge. */
const logScale = (least: number, most: number, top: number, bottom: number): Scale =>
  power => bottom - (Math.max(power, least) - least) / (most - least) * (bottom - top);

/** The colour slot of each player: the Boost player is the subject of every chart. */
export const playerSlot = { boost: 1, free: 2, engaged: 3 } as const;

function timeTicks(span: number) {
  const steps = [15, 30, 60, 120, 300, 600, 900, 1800, 3600, 7200, 3 * 3600, 6 * 3600, 12 * 3600, 86400, 2 * 86400, 7 * 86400];
  const step = steps.find(candidate => span / candidate <= 8) ?? steps[steps.length - 1];
  const hours = span > 2 * 3600, unit = hours ? 3600 : 60, name = hours ? 'h' : 'min';
  const ticks: { time: number; text: string }[] = [];
  // Minutes, or hours for a long level. Steps under a minute are spelled out, as "1 min 30 s".
  for (let time = 0; time <= span; time += step) {
    ticks.push({ time, text: !time ? '0' : step < 60 ? duration(time) : `${Number((time / unit).toFixed(2))} ${name}` });
  }
  return ticks;
}

interface Tick { y: number; text: string }

/** One chart: gridlines and their labels, the time axis, the marks, and the hover line. */
function panel(name: string, height: number, top: number, span: number, ticks: Tick[], marks: string) {
  const bottom = height - axisBand, x = timeScale(span);
  const grid = ticks.map(tick => `<line class="grid" x1="${frame.left}" x2="${plotRight}" y1="${n(tick.y)}" y2="${n(tick.y)}"/>`
    + `<text class="tick" x="${frame.left - 8}" y="${n(tick.y + 4)}" text-anchor="end">${esc(tick.text)}</text>`).join('');
  const times = timeTicks(span).map(tick => `<line class="axis" x1="${n(x(tick.time))}" x2="${n(x(tick.time))}" y1="${bottom}" y2="${bottom + 4}"/>`
    + `<text class="tick" x="${n(x(tick.time))}" y="${bottom + 17}" text-anchor="middle">${tick.text}</text>`).join('');
  return `<svg class="panel" viewBox="0 0 ${frame.width} ${height}" role="img" aria-label="${esc(name)}">${grid}`
    + `<line class="axis" x1="${frame.left}" x2="${plotRight}" y1="${bottom}" y2="${bottom}"/>${times}${marks}`
    + `<line class="cross" x1="0" x2="0" y1="${top}" y2="${bottom}"/></svg>`;
}

/** The level from its start, as the moments between purchases. */
function momentsOf(played: Played): (Moment & { time: number })[] {
  return [{ time: 0, ...played.start }, ...played.bought];
}

/** A line that holds each value until the next point, and the last one until `end`. It stops at the right edge of the plot. */
function stepPath(points: readonly { time: number; y: number }[], end: number, span: number) {
  const x = timeScale(span);
  let path = '';
  for (const point of points) {
    if (point.time > span) break;
    path += path ? `H${n(x(point.time))}V${n(point.y)}` : `M${n(x(point.time))} ${n(point.y)}`;
  }
  return path && `${path}H${n(x(Math.min(end, span)))}`;
}

interface EndLabel {
  x: number;
  y: number;
  slot: string;
  text: string;
  /** The line ends here. Without it the line runs on past the edge of the plot. */
  dot: boolean;
}

/**
 * The name and last value beside the end of each line, with a dot on the end. List the subject
 * first: its dot is drawn on top. Labels that would overlap are moved apart.
 */
function endLabels(labels: EndLabel[], top: number, bottom: number) {
  const placed: { from: number; to: number; y: number }[] = [];
  const texts = [...labels].sort((a, b) => a.y - b.y).map(label => {
    // About 6.6 px for each character at this size.
    const width = label.text.length * 6.6;
    // A line that ends short of the right edge, with too little room left for its label, is named above its end instead.
    const above = label.x < plotRight - 1 && label.x + 9 + width > plotRight;
    const from = above ? label.x - 4 - width : label.x + 9, to = from + width;
    let y = Math.min(Math.max(label.y + (above ? -9 : 4), top + 10), bottom - 3);
    for (const other of placed) if (from < other.to && other.from < to && Math.abs(y - other.y) < 15) y = other.y + 15;
    placed.push({ from, to, y });
    return `<text class="label" x="${n(from)}" y="${n(y)}">${esc(label.text)}</text>`;
  });
  const dots = [...labels].reverse().map(label => label.dot ? `<circle class="dot f${label.slot}" cx="${n(label.x)}" cy="${n(label.y)}" r="4"/>` : '');
  return dots.join('') + texts.join('');
}

/** Runs of consecutive moments that pass `test`, as [from, to] in seconds. */
function stretches(played: Played, test: (moment: Moment) => boolean) {
  const runs: [number, number][] = [], moments = momentsOf(played);
  moments.forEach((moment, i) => {
    if (!test(moment)) return;
    const to = moments[i + 1]?.time ?? played.seconds, last = runs[runs.length - 1];
    if (last && last[1] === moment.time) last[1] = to;
    else if (to > moment.time) runs.push([moment.time, to]);
  });
  return runs;
}

/**
 * A log scale for two quantities of one player's run, with gridlines at 1, 2 and 5 times each
 * power of ten, from just under the smallest value to just over the largest.
 */
function logAxis(played: Played, a: (moment: Moment) => number, b: (moment: Moment) => number, top: number, bottom: number) {
  const values = momentsOf(played).flatMap(moment => [a(moment), b(moment)]).filter(value => value > 0);
  const marks: number[] = [];
  for (let power = -3; power <= 6; power++) for (const digit of [1, 2, 5]) marks.push(digit * 10 ** power);
  const low = Math.min(...values), high = Math.max(...values);
  const least = [...marks].reverse().find(mark => mark <= low) ?? marks[0];
  // Above `least` even when every value sits on one gridline, so the scale always has a height.
  const most = marks.find(mark => mark >= high && mark > least) ?? marks[marks.length - 1];
  const y = logScale(Math.log10(least), Math.log10(most), top, bottom), at = (value: number) => y(Math.log10(value));
  return { at, ticks: marks.filter(mark => mark >= least && mark <= most).map(mark => ({ y: at(mark), text: mark.toLocaleString('en-US') })) };
}

const bars = (runs: [number, number][], name: string, x: Scale, top: number, height: number) => runs.map(([from, to]) =>
  `<rect class="${name}" x="${n(x(from))}" y="${top}" width="${n(Math.max(1, x(to) - x(from)))}" height="${height}"/>`).join('');

/** One quantity of a player's run as a stepped line. `y` places a moment on the plot. */
const stepLine = (name: string, played: Played, span: number, y: (moment: Moment) => number) =>
  `<path class="line ${name}" d="${stepPath(momentsOf(played).map(moment => ({ time: moment.time, y: y(moment) })), played.seconds, span)}"/>`;

/** (a) Walkers per second the stations send against those the door admits, for one player. */
export function doorChart(stats: Stats, span: number): string {
  const { played } = stats, top = 36, height = 242, bottom = height - axisBand, x = timeScale(span);
  const { at, ticks } = logAxis(played, moment => moment.sent, moment => moment.passed, top, bottom);
  const limited = stretches(played, moment => moment.doorLimited), byHand = stretches(played, moment => moment.cranking);
  const lane = (name: string, part: number, baseline: number) =>
    `<text class="tick" x="${frame.left - 8}" y="${baseline}" text-anchor="end">${name}</text>`
    + `<text class="tick" x="${plotRight + 8}" y="${baseline}">${share(part)} of the time</text>`;
  const end = x(played.seconds);
  return panel('Walkers per second the stations send, against those the door admits', height, top, span, ticks,
    bars(limited, 'wash', x, top, bottom - top) + bars(limited, 'lane-limit', x, 5, 5) + bars(byHand, 'lane-hand', x, 16, 5)
    + lane('Door limit', stats.doorLimitedShare, 11) + lane('By hand', stats.crankingShare, 22)
    + stepLine('ink', played, span, moment => at(moment.passed)) + stepLine('s1 main', played, span, moment => at(moment.sent))
    + endLabels([
      { x: end, y: at(stats.end.sent), slot: '1', text: `Stations send ${rate(stats.end.sent)}`, dot: true },
      { x: end, y: at(stats.end.passed), slot: 'ink', text: `Door admits ${rate(stats.end.passed)}`, dot: true },
    ], top, bottom));
}

/** (b) People on screen against what the plaza can hold, for one player. */
export function crowdChart(stats: Stats, span: number): string {
  const { played } = stats, top = 10, height = 220, bottom = height - axisBand, x = timeScale(span);
  const maximum = momentsOf(played).reduce((high, m) => Math.max(high, m.crowd, m.crowdCapacity), 1);
  const magnitude = 10 ** Math.floor(Math.log10(maximum / 4));
  const increment = ([1, 2, 5, 10].find(factor => factor * magnitude * 4 >= maximum) ?? 10) * magnitude;
  const at = (people: number) => bottom - (bottom - top) * people / (4 * increment);
  const ticks = [0, 1, 2, 3, 4].map(i => ({ y: at(i * increment), text: headcount(i * increment) }));
  const end = x(played.seconds);
  return panel('People on screen, against what the plaza can hold', height, top, span, ticks,
    bars(stretches(played, moment => moment.doorLimited), 'wash', x, top, bottom - top)
    + stepLine('ink', played, span, moment => at(moment.crowdCapacity)) + stepLine('s1 main', played, span, moment => at(moment.crowd))
    + endLabels([
      { x: end, y: at(stats.end.crowd), slot: '1', text: `On screen ${headcount(stats.end.crowd)}`, dot: true },
      { x: end, y: at(stats.end.crowdCapacity), slot: 'ink', text: `Plaza can hold ${headcount(stats.end.crowdCapacity)}`, dot: true },
    ], top, bottom));
}

/** (c) Rings per second over the level, on a log scale. `shown[0]` is the subject, and `span` is the subject's time. */
export function incomeChart(shown: readonly Stats[], span: number): string {
  const top = 10, height = 220, bottom = height - axisBand, x = timeScale(span);
  const series = shown.map(stats => ({
    stats,
    points: momentsOf(stats.played).map(moment => ({ time: moment.time, power: log10Of(moment.ringsPerSecond) })).filter(point => Number.isFinite(point.power)),
  }));
  const powers = series.flatMap(entry => entry.points.map(point => point.power));
  // A level where nobody ever earns a ring still gets its empty chart, from 1 to 10.
  if (!powers.length) powers.push(0);
  const least = Math.floor(Math.min(...powers)), most = Math.max(least + 1, Math.ceil(Math.max(...powers)));
  const y = logScale(least, most, top, bottom), every = most - least > 8 ? 3 : 1, ticks: Tick[] = [];
  for (let power = least; power <= most; power += every) ticks.push({ y: y(power), text: rings(new BigNumber().setLog10(power)) });
  const lines = series.map(({ stats, points }, k) => {
    const slot = playerSlot[stats.played.player.id];
    return `<path class="line s${slot}${k ? '' : ' main'}" d="${stepPath(points.map(point => ({ time: point.time, y: y(point.power) })), stats.played.seconds, span)}"/>`;
  });
  const labels = series.map(({ stats, points }): EndLabel => {
    const { played } = stats, ends = played.seconds <= span, last = points.filter(point => point.time <= span).pop();
    return {
      x: x(Math.min(played.seconds, span)), y: y(last ? last.power : least), slot: String(playerSlot[played.player.id]), dot: ends,
      text: ends ? `${played.player.name} ${rings(stats.end.ringsPerSecond)}` : `${played.player.name}, until ${duration(played.seconds)}`,
    };
  });
  // The subject is drawn last, on top.
  return panel('Rings per second over the level', height, top, span, ticks, lines.reverse().join('') + endLabels(labels, top, bottom));
}

const waitMarks = [
  { seconds: 1, text: '1 s' }, { seconds: 10, text: '10 s' }, { seconds: 60, text: '1 min' }, { seconds: 600, text: '10 min' },
  { seconds: 3600, text: '1 h' }, { seconds: 6 * 3600, text: '6 h' }, { seconds: 86400, text: '1 day' }, { seconds: 14 * 86400, text: '2 weeks' },
];

/** (d) How long one player saved for each purchase: a bar across the time spent saving, at the height of that time. */
export function waitChart(stats: Stats, span: number): string {
  const { played } = stats, top = 22, height = 200, bottom = height - axisBand, x = timeScale(span);
  const gap = stats.longestWithout.tick;
  const upper = waitMarks.find(mark => mark.seconds >= gap.seconds) ?? waitMarks[waitMarks.length - 1];
  const y = logScale(0, Math.max(1, Math.log10(upper.seconds)), top, bottom), at = (seconds: number) => y(Math.log10(seconds));
  const ticks = waitMarks.filter(mark => mark.seconds <= upper.seconds).map(mark => ({ y: at(mark.seconds), text: mark.text }));
  let bars = '', from = 0;
  for (const to of [...played.bought.map(bought => bought.time), played.seconds]) {
    // Purchases made in the same instant took no saving, and so have no width to draw.
    if (to > from) bars += `M${n(x(from))} ${n(at(to - from))}H${n(x(to))}`;
    from = to;
  }
  // The one wait worth naming: the longest.
  const waitedFor = played.bought.find(bought => bought.time === gap.to);
  const text = `Longest: ${duration(gap.seconds)}${waitedFor ? `, for ${waitedFor.label}` : ''}`;
  const leftHalf = x(gap.from) < frame.left + plotWidth / 2;
  const note = gap.seconds > 0 ? `<text class="label" x="${n(leftHalf ? x(gap.from) : x(gap.to))}" y="${n(at(gap.seconds) - 7)}"`
    + ` text-anchor="${leftHalf ? 'start' : 'end'}">${esc(text)}</text>` : '';
  return panel('Seconds waited for each purchase', height, top, span, ticks, `<path class="line s1 main" d="${bars}"/>${note}`);
}

const beatNames = { tick: 'Tick', small: 'Small', medium: 'Medium', large: 'Large', level: 'Level' };

/** (e) Every purchase of one player as a mark on the row of its beat size. */
export function beatChart(stats: Stats, span: number): string {
  const { played } = stats, top = 6, rowHeight = 26, x = timeScale(span);
  const order = [...beatSizes].reverse(), height = top + order.length * rowHeight + axisBand;
  const marks = order.map((size, row) => {
    const rowTop = top + row * rowHeight;
    const gap = gapSizes.find(candidate => candidate === size), longest = gap && stats.longestWithout[gap];
    const beats = played.bought.filter(bought => bought.beat === size).map(bought =>
      `<rect class="beat" x="${n(x(bought.time) - 1)}" y="${rowTop + 3}" width="2" height="14" rx="1"><title>${esc(`${duration(bought.time)}: ${bought.label}`)}</title></rect>`).join('');
    return `<text class="tick" x="${frame.left - 8}" y="${rowTop + 15}" text-anchor="end">${beatNames[size]}</text>`
      + (row ? `<line class="grid" x1="${frame.left}" x2="${plotRight}" y1="${rowTop}" y2="${rowTop}"/>` : '')
      + (longest ? `<rect class="gap" x="${n(x(longest.from))}" y="${rowTop + 20}" width="${n(Math.max(1, x(longest.to) - x(longest.from)))}" height="3" rx="1.5"/>`
        + `<text class="tick" x="${plotRight + 8}" y="${rowTop + 15}">longest gap ${duration(longest.seconds)}</text>` : '')
      + beats;
  }).join('');
  return panel('Every purchase, on the row of its beat size', height, top, span, [], marks);
}
