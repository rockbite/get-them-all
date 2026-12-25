import { beatChart, crowdChart, doorChart, esc, frame, incomeChart, playerSlot, waitChart } from './charts';
import { config, players } from './config';
import { duration, headcount, plainAmount, rate, rings } from './format';
import type { Played } from './simulate';
import { levelTitle, rows, statsOf, type Stats } from './summary';

const style = `
:root { color-scheme: light dark; --page:#f9f9f7; --surface:#fcfcfb; --ink:#0b0b0b; --ink2:#52514e; --muted:#898781;
  --grid:#e1e0d9; --axis:#c3c2b7; --border:rgba(11,11,11,.10); --s1:#2a78d6; --s2:#eb6834; --s3:#1baf7a; }
@media (prefers-color-scheme: dark) { :root { --page:#0d0d0d; --surface:#1a1a19; --ink:#f0efec; --ink2:#c3c2b7; --muted:#898781;
  --grid:#2c2c2a; --axis:#383835; --border:rgba(255,255,255,.10); --s1:#3987e5; --s2:#d95926; --s3:#199e70; } }
* { box-sizing: border-box; }
body { margin: 0; background: var(--page); color: var(--ink); font: 14px/1.5 system-ui, -apple-system, "Segoe UI", sans-serif; }
main { max-width: 1040px; margin: 0 auto; padding: 32px 16px 64px; }
h1 { font-size: 26px; margin: 0 0 8px; }
h2 { font-size: 20px; margin: 48px 0 12px; }
h3 { font-size: 15px; margin: 0; }
p { margin: 8px 0; max-width: 76ch; color: var(--ink2); }
a { color: inherit; }
.card { background: var(--surface); border: 1px solid var(--border); border-radius: 8px; padding: 16px; margin: 12px 0; }
.scroll { overflow-x: auto; }
table { border-collapse: collapse; width: 100%; font-variant-numeric: tabular-nums; }
th, td { text-align: left; padding: 6px 12px 6px 0; border-bottom: 1px solid var(--grid); vertical-align: top; }
th { color: var(--ink2); font-weight: 600; white-space: nowrap; }
td.name { color: var(--ink2); }
tr:last-child td { border-bottom: 0; }
figure { margin: 20px 0 0; }
figcaption p { margin: 2px 0 6px; font-size: 13px; }
.legend { display: flex; flex-wrap: wrap; gap: 4px 16px; font-size: 12px; color: var(--ink2); margin: 0 0 4px; }
.key { display: inline-flex; align-items: center; gap: 6px; }
.key i { display: inline-block; width: 16px; height: 2px; border-radius: 1px; background: var(--ink2); }
.key i.box { width: 12px; height: 12px; border-radius: 2px; }
.charts { position: relative; }
svg.panel { display: block; width: 100%; height: auto; }
.grid { stroke: var(--grid); stroke-width: 1; }
.axis { stroke: var(--axis); stroke-width: 1; }
.tick { font-size: 11px; fill: var(--muted); font-variant-numeric: tabular-nums; }
.label { font-size: 12px; fill: var(--ink2); paint-order: stroke; stroke: var(--surface); stroke-width: 3px; stroke-linejoin: round; }
.line { fill: none; stroke-width: 1.5; stroke-linejoin: round; stroke-linecap: round; }
.line.main { stroke-width: 2; }
.s1 { stroke: var(--s1); } .s2 { stroke: var(--s2); } .s3 { stroke: var(--s3); } .ink { stroke: var(--ink2); }
.f1 { fill: var(--s1); } .f2 { fill: var(--s2); } .f3 { fill: var(--s3); } .fink { fill: var(--ink2); }
.dot { stroke: var(--surface); stroke-width: 2; }
.wash { fill: var(--ink2); opacity: .13; } .key i.wash { background: var(--ink2); opacity: .25; }
.lane-limit { fill: var(--ink2); } .lane-hand { fill: var(--muted); opacity: .6; }
.beat { fill: var(--s1); } .gap { fill: var(--muted); opacity: .55; } .key i.gapkey { background: var(--muted); opacity: .55; height: 3px; }
.cross { stroke: var(--ink2); stroke-width: 1; visibility: hidden; pointer-events: none; }
.tip { position: absolute; z-index: 1; pointer-events: none; background: var(--surface); border: 1px solid var(--border); border-radius: 6px;
  padding: 8px 10px; font-size: 12px; line-height: 1.45; box-shadow: 0 2px 10px rgba(0,0,0,.14); max-width: 320px; }
.tip div { display: flex; align-items: center; gap: 6px; color: var(--ink2); }
.tip b { color: var(--ink); font-weight: 600; }
.tip i { display: inline-block; width: 12px; height: 2px; flex: none; }
.tip .when { color: var(--ink); font-weight: 600; margin-bottom: 2px; }
i.b1 { background: var(--s1); } i.b2 { background: var(--s2); } i.b3 { background: var(--s3); }
details { margin-top: 16px; } summary { cursor: pointer; color: var(--ink2); }
details table { font-size: 12px; margin-top: 8px; }
`;

/** The hover line and readout. One readout serves every chart of a level, because they share a time axis. */
const script = `
for (const box of document.querySelectorAll('.charts')) {
  const data = JSON.parse(box.querySelector('script').textContent), tip = box.querySelector('.tip'), lines = box.querySelectorAll('.cross');
  const last = (times, t) => { let lo = 0, hi = times.length - 1; while (lo < hi) { const mid = lo + hi + 1 >> 1; if (times[mid] <= t) lo = mid; else hi = mid - 1; } return lo; };
  const clock = t => t < 60 ? Math.round(t) + ' s' : t < 3600 ? Math.floor(t / 60) + ' min ' + Math.round(t % 60) + ' s' : Math.floor(t / 3600) + ' h ' + Math.round(t % 3600 / 60) + ' min';
  function row(value, text, key) {
    const line = document.createElement('div');
    if (key) { const mark = document.createElement('i'); mark.className = key; line.append(mark); }
    if (value) { const strong = document.createElement('b'); strong.textContent = value; line.append(strong); }
    line.append(document.createTextNode(text));
    tip.append(line);
    return line;
  }
  function hide() { tip.hidden = true; for (const line of lines) line.style.visibility = 'hidden'; }
  function move(event) {
    const svg = event.currentTarget.getBoundingClientRect(), x = (event.clientX - svg.left) / svg.width * data.width;
    const t = (x - data.left) / data.plot * data.span;
    if (t < 0 || t > data.span) return hide();
    for (const line of lines) { line.setAttribute('x1', x); line.setAttribute('x2', x); line.style.visibility = 'visible'; }
    tip.replaceChildren();
    row('', clock(t)).className = 'when';
    for (const player of data.players) row(t > player.end ? '' : player.rings[last(player.times, t)], t > player.end ? player.name + ' has finished' : ' rings per second, ' + player.name, 'b' + player.slot);
    const main = data.main, i = last(main.times, t);
    if (t <= main.end) {
      row(main.sent[i], ' walkers per second sent by the stations');
      row(main.door[i], ' walkers admitted per second' + (main.hand[i] ? ', cranked by hand' : ''));
      if (main.limited[i]) row('', 'The door is the limit');
      row(main.crowd[i], ' live walkers, where the plaza can hold ' + main.holds[i]);
      if (main.next[i]) row('', 'Saving for: ' + main.next[i]);
    }
    tip.hidden = false;
    const area = box.getBoundingClientRect();
    tip.style.left = Math.max(0, Math.min(event.clientX - area.left + 14, area.width - tip.offsetWidth)) + 'px';
    tip.style.top = event.clientY - area.top + 16 + 'px';
  }
  for (const svg of box.querySelectorAll('svg.panel')) { svg.addEventListener('pointermove', move); svg.addEventListener('pointerleave', hide); }
}
`;

const key = (mark: string, text: string) => `<span class="key"><i class="${mark}"></i>${esc(text)}</span>`;
const figure = (title: string, about: string, legend: string, svg: string) =>
  `<figure><figcaption><h3>${esc(title)}</h3><p>${esc(about)}</p>${legend && `<div class="legend">${legend}</div>`}</figcaption>${svg}</figure>`;

function table(head: string[], body: string[][]) {
  return `<div class="scroll"><table><thead><tr>${head.map(cell => `<th>${esc(cell)}</th>`).join('')}</tr></thead><tbody>`
    + body.map(cells => `<tr>${cells.map((cell, k) => `<td${k ? '' : ' class="name"'}>${esc(cell)}</td>`).join('')}</tr>`).join('')
    + '</tbody></table></div>';
}

const sameRun = (a: Played, b: Played) => a.seconds === b.seconds && a.bought.length === b.bought.length;

/** What the hover readout needs, as text ready to show. */
function readout(subject: Stats, shown: readonly Stats[], span: number) {
  const { played } = subject, moments = [played.start, ...played.bought];
  return {
    width: frame.width, left: frame.left, plot: frame.width - frame.left - frame.right, span,
    players: shown.map(({ played: run }) => ({
      name: run.player.name, slot: playerSlot[run.player.id], end: run.seconds,
      times: [0, ...run.bought.map(bought => bought.time)],
      rings: [run.start, ...run.bought].map(moment => rings(moment.ringsPerSecond)),
    })),
    main: {
      end: played.seconds,
      times: [0, ...played.bought.map(bought => bought.time)],
      sent: moments.map(moment => rate(moment.sent)),
      door: moments.map(moment => rate(moment.passed)),
      limited: moments.map(moment => moment.doorLimited ? 1 : 0),
      hand: moments.map(moment => moment.cranking ? 1 : 0),
      crowd: moments.map(moment => headcount(moment.crowd)),
      holds: moments.map(moment => headcount(moment.crowdCapacity)),
      next: moments.map((_, i) => {
        const next = played.bought[i];
        return next ? `${next.label}, ${rings(next.price)} rings, a wait of ${duration(next.waited)}` : '';
      }),
    },
  };
}

function levelSection(level: readonly Stats[]): string {
  const subject = statsOf(level, 'boost'), number = subject.played.level;
  // A player whose run is identical to the subject's would only hide under its line.
  const same = level.filter(stats => stats !== subject && sameRun(stats.played, subject.played));
  const shown = [subject, ...level.filter(stats => stats !== subject && !same.includes(stats))];
  // The subject fills the width. A slower player's line runs off the right edge, and says so.
  // A level that stopped the moment it began still gets a time axis, one second long.
  const span = subject.played.seconds || 1;
  const playerKeys = shown.map(({ played }) => key(`b${playerSlot[played.player.id]}`, played.player.name)).join('')
    + same.map(({ played }) => `<span class="key">${esc(`${played.player.name}: the same as ${subject.played.player.name} on this level`)}</span>`).join('');
  const notes = level.flatMap(({ played }) => [
    ...(played.stopped ? [`${played.player.name} did not finish. ${played.stopped}`] : []),
    `${played.player.name} never bought: ${played.unbought.join('; ') || 'nothing was left'}.`,
  ]);
  const log = subject.played.bought.map(bought => [
    duration(bought.time), duration(bought.waited), bought.label, bought.beat, rings(bought.price), rings(bought.ringsPerSecond),
    rate(bought.sent), rate(bought.doorCapacity), bought.doorLimited ? 'yes' : 'no', headcount(bought.crowd), headcount(bought.crowdCapacity),
  ]);
  const name = subject.played.player.name;
  return `<section id="level-${number}"><h2>${esc(levelTitle(subject))}</h2><div class="card">`
    + table(['', ...level.map(stats => stats.played.player.name)], rows.map(row => [row.name, ...level.map(stats => row.cell(stats, subject))]))
    + notes.map(note => `<p>${esc(note)}</p>`).join('')
    + '</div><div class="card charts">'
    + `<script type="application/json">${JSON.stringify(readout(subject, shown, span)).replace(/</g, '\\u003c')}</script>`
    + figure('Walkers against the door', `${name} player. Walkers per second, on a log scale: each doubling is the same height.`,
      key('b1', 'Stations send') + key('', 'Door admits') + key('box wash', 'The door is the limit'), doorChart(subject, span))
    + figure('The crowd', subject.played.def.campaign
      ? `${name} player. Estimated live walkers across the venue. Each route uses its admitted flow and measured walker lifetime. The capacity line includes held inventory. A game replay counts the people waiting at a backed-up wheel.`
      : `${name} player. The sample plaza holds a full queue when the door limits flow. Otherwise it shows ${config.secondsOnTheWay} seconds of traffic.`,
      key('b1', 'On route') + key('', 'Plaza can hold') + key('box wash', 'The door is the limit'), crowdChart(subject, span))
    + figure('Income', 'Rings per second, on a log scale: each gridline is ten times the one below.', playerKeys, incomeChart(shown, span))
    + figure('Wait for each purchase', `${name} player. One bar for each purchase: as wide as the time spent saving for it, and as high. Log scale.`, '', waitChart(subject, span))
    + figure('Beats', `Every purchase the ${name} player made, on the row of its size.`,
      key('gapkey', 'Longest stretch with no beat of that size or bigger'), beatChart(subject, span))
    + '<div class="tip" hidden></div>'
    + `<details><summary>Every purchase the ${esc(name)} player made, as a table</summary>`
    + table(['Time', 'Waited', 'Purchase', 'Beat', 'Price', 'Rings per second after', 'Walkers per second the stations send',
      'Wheel slots per second', 'Door is the limit', 'Live walkers', 'People the plaza can hold'], log)
    + `</details><p>All three players, purchase by purchase: <a href="level-${number}.csv">level-${number}.csv</a></p></div></section>`;
}

/** The whole report as one self-contained page. `levels[n]` holds one entry per player. */
export function reportHtml(levels: readonly (readonly Stats[])[], date: string): string {
  const time = ({ played }: Stats) => played.finished ? duration(played.seconds) : 'not finished';
  const against = (a: Stats, b: Stats) => a.played.finished && b.played.finished ? `x${(a.played.seconds / b.played.seconds).toFixed(2)}` : '-';
  const overview = levels.map(level => {
    const free = statsOf(level, 'free'), boost = statsOf(level, 'boost'), engaged = statsOf(level, 'engaged');
    return [`Level ${boost.played.level}`, time(free), time(boost), time(engaged), against(free, boost), against(boost, engaged)];
  });
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">`
    + `<title>Level simulation</title><style>${style}</style></head><body><main>`
    + `<h1>How each level plays out</h1>`
    + `<p>Every level played by three scripted players, from the game's own rules and balance files. Written by <code>npm run sim</code> on ${esc(date)}. `
    + `The door is not simulated: what it can pass comes from the measured door table.</p>`
    + `<p>Stations send passengers. Each passenger pays on admission. A measured wheel slot can serve a different number of passengers from each station. `
    + `A walker stands for a group of people. The group size sets how big the crowd is and changes nothing about the door or the income.</p>`
    + `<div class="card">${table(['', ...players.map(player => player.name), 'No ads, times as long as Boost', 'Boost, times as long as Engaged'], overview)}</div>`
    + `<h2>The players</h2><div class="card">`
    + table(['Player', 'What they do'], players.map(player => [player.name, player.about]))
    + `<p>All three buy by the same rule. They aim for whatever adds the most income for its price, counting the door's limit`
    + `${config.buysOnTheWay ? ', and on the way they buy anything that pays for itself before they would have got there' : ', and buy nothing else until they can afford it'}. `
    + `When nothing adds income they buy the cheapest station level, because every station must reach its top level before the level can be finished.</p>`
    + `<p>A cranking player circles the door ${config.handTurnsPerSecond} times a second. Ads start on level ${config.adsFromLevel}: `
    + `the boost multiplies income by ${config.boostMultiplier}, and a balloon worth ${config.balloonSeconds} seconds of production arrives every ${config.balloonEvery} seconds. `
    + `Each level starts with no rings. A level still unfinished after ${duration(config.giveUpAfter)} is reported as not finished.</p></div>`
    + levels.map(levelSection).join('')
    + `</main><script>${script}</script></body></html>\n`;
}

/** One level's purchases, for every player, as CSV. */
export function levelCsv(level: readonly Stats[]): string {
  const quote = (cell: string) => /[",\n]/.test(cell) ? `"${cell.replace(/"/g, '""')}"` : cell;
  const lines = [['time (seconds)', 'player', 'purchase', 'price', 'rings per second after', 'walkers per second after',
    'door capacity (wheel slots per second)', 'door limited', 'live walkers after', 'plaza can hold (people)', 'beat size']];
  for (const { played } of level) {
    for (const bought of played.bought) {
      lines.push([bought.time.toFixed(2), played.player.name, bought.label, plainAmount(bought.price), plainAmount(bought.ringsPerSecond),
        rate(bought.sent), rate(bought.doorCapacity), bought.doorLimited ? 'yes' : 'no',
        String(Math.round(bought.crowd)), String(Math.round(bought.crowdCapacity)), bought.beat]);
    }
  }
  return lines.map(cells => cells.map(quote).join(',')).join('\n') + '\n';
}
