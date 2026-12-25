import { sampleEditor, type PlanDisplay } from './samplePlan';
import type { Targets } from '../../experiments/results/planning';
import { baseGoals, describe, horizons } from '../../experiments/results/goals';
import itinerary from '../../../../src/game/data/city-itinerary.json';
import { hidden, html } from './html';

export type ResultPlan = { revision: number; goals: string[]; targets?: Targets; hours: number; configured_at: Date; actor: string };

export const families = [
  { id: 'retention', title: 'Retention', test: (k: string) => k.startsWith('retention_') },
  { id: 'revenue', title: 'Revenue and purchases', test: (k: string) => ['rpu', 'iap_rpu', 'rppu', 'iap_conversion'].includes(k) },
  { id: 'rewarded', title: 'Rewarded video', test: (k: string) => k.startsWith('rewarded_') },
  { id: 'interstitial', title: 'Interstitials', test: (k: string) => k.startsWith('interstitial_') },
] as const;
const adLabels: Record<string, string> = {
  rpu: 'Revenue / install',
  conversion: 'Watcher conversion',
  count: 'Watches / install',
  frequency: 'Watches / watcher',
};
const shortLabels: Record<string, string> = {
  rpu: 'Total revenue / install',
  iap_rpu: 'IAP revenue / install',
  rppu: 'IAP revenue / payer',
  iap_conversion: 'Payer conversion',
};
function chipLabel(key: string) {
  const retention = /^retention_(\d+)$/.exec(key);
  if (retention) return 'D' + retention[1];
  const ad = /^(?:rewarded|interstitial)_(\w+)$/.exec(key);
  return (ad && adLabels[ad[1]]) || shortLabels[key] || describe(key).label;
}
export const hourLabel = (h: number) => (h % 24 === 0 && h > 24 ? h / 24 + 'd' : h + 'h');
export const plural = (n: number, one: string, many = one + 's') => n.toLocaleString('en-US') + ' ' + (n === 1 ? one : many);
export const goalSummary = (goals: number, variants: number) =>
  goals ? `${plural(goals, 'goal')} · ${plural(goals * variants, 'comparison')}` : 'Choose at least one goal';

function segmented(name: string, title: string, options: [string, string][], chosen: string, note: string) {
  return html`<div class="setting" role="radiogroup" aria-labelledby="setting-${name}">
    <span class="setting-title" id="setting-${name}">${title}</span>
    <div class="segmented">
      ${options.map(
        ([value, label]) =>
          html`<label><input type="radio" name="${name}" value="${value}" ${value === chosen ? 'checked' : ''} /><span>${label}</span></label>`,
      )}
    </div>
    <small>${note}</small>
  </div>`;
}
/* Campaign levels are numbered across the whole route: each city on the itinerary has
   one stop per level template (seven), and the route repeats after the last city.
   This matches `analyticsLevel` in the game, which the funnel events report. */
const cities = itinerary as { name: string; stops: string[] }[];
const perCity = cities[0].stops.length;
export function levelPlace(level: number) {
  const location = Math.floor((level - 1) / perCity);
  const city = cities[location % cities.length];
  const pass = Math.floor(location / cities.length) + 1;
  return { city: city.name + (pass > 1 ? ` (visit ${pass})` : ''), stop: city.stops[(level - 1) % perCity] };
}
const tokenText = (basis: string, level: number) =>
  (basis === 'previous' ? `${level - 1} → ${level}` : `Level ${level}`) + ' · ' + levelPlace(level).city;
export const levelToken = (basis: string, level: number) =>
  html`<span class="token" data-token="${level}" title="${levelPlace(level).stop}">${tokenText(basis, level)}<button
      type="button" data-remove-token aria-label="Remove ${tokenText(basis, level)}">×</button></span>`;
function tokenField(basis: 'install' | 'previous', title: string, note: string, levels: number[]) {
  return html`<div class="token-field" data-tokens="${basis}" data-min="${basis === 'previous' ? 2 : 1}">
    <span class="token-title" id="tokens-${basis}">${title}</span>
    <div class="token-box">
      <input type="hidden" name="${basis}" value="${levels.join(', ')}" />
      ${levels.map((level) => levelToken(basis, level))}
      <button type="button" class="token-add" data-level-open aria-expanded="false" aria-controls="levels-${basis}"
        aria-describedby="tokens-${basis}">Add levels</button>
    </div>
    <small data-token-note data-note="${note}">${note}</small>
    <div class="level-picker" id="levels-${basis}" data-level-picker hidden>
      <input type="search" data-level-search autocomplete="off" placeholder="Search a city, stop or level number"
        aria-label="Search levels for ${title.toLowerCase()}" />
      <div class="level-list" data-level-list></div>
    </div>
  </div>`;
}
/** Every level of the first pass through the itinerary, cloned into a picker when it opens. */
function levelGrid() {
  return html`<template data-level-grid>
    ${cities.map((c, i) => {
      const first = i * perCity + 1;
      return html`<div class="city-row" data-search="${(c.name + ' ' + c.stops.join(' ')).toLowerCase()}">
        <span class="city-name">${c.name}<small>${first}–${first + perCity - 1}</small></span>
        <div class="level-cells">
          ${c.stops.map(
            (stop, k) =>
              html`<button type="button" class="level-cell" data-level="${first + k}" aria-pressed="false"
                title="Level ${first + k} · ${stop}">${first + k}</button>`,
          )}
        </div>
      </div>`;
    })}
  </template>`;
}

/** The goal editor. Field names match `readGoals`, so the form posts unchanged without the script. */
export function goalForm(plan: ResultPlan | undefined, csrf: string, newPlayers: boolean, groups: number, hasResults: boolean, sizing?: PlanDisplay) {
  const selected = new Set(plan?.goals ?? []);
  const on = (key: string) => selected.has(key) || selected.has('install_' + key);
  const installRetention = (plan?.goals ?? []).some((k) => k.startsWith('install_retention_')) || (!plan && newPlayers);
  const levels = (basis: string) =>
    (plan?.goals ?? [])
      .filter((k) => k.startsWith('level_') && k.endsWith('_' + basis))
      .map((k) => Number(k.split('_')[1]))
      .sort((a, b) => a - b);
  const funnelCount = levels('install').length + levels('previous').length;
  return html`<form method="post" class="goal-picker" data-goal-picker data-variants="${Math.max(1, groups - 1)}">
    ${hidden('csrf', csrf)}${hidden('revision', plan?.revision ?? 0)}
    <div class="picker-settings">
      ${segmented(
        'hours',
        'Observation window',
        horizons.map((h) => [String(h), hourLabel(h)]),
        String(plan?.hours ?? 24),
        'Revenue, ad and funnel goals count what happens this long after each player enrolls.',
      )}
      ${segmented(
        'retentionAnchor',
        'Retention clock',
        [
          ['enrollment', 'Since enrollment'],
          ['install', 'Since first open'],
        ],
        installRetention ? 'install' : 'enrollment',
        'Since first open measures new installs only, from their first session.',
      )}
    </div>
    <div class="goal-families">
      ${families.map((f) => {
        const goals = baseGoals.filter(([k]) => f.test(k));
        const count = goals.filter(([k]) => on(k)).length;
        return html`<div class="goal-family" role="group" aria-labelledby="family-${f.id}" data-family>
          <header>
            <h3 id="family-${f.id}">${f.title}</h3>
            <span class="family-count" data-family-count>${count}/${goals.length}</span>
            <label class="switch" title="Select every ${f.title.toLowerCase()} goal">
              <input type="checkbox" data-family-toggle ${count === goals.length ? 'checked' : ''}
                aria-label="Select every ${f.title.toLowerCase()} goal" /><span aria-hidden="true"></span>
            </label>
          </header>
          <div class="chips">
            ${goals.map(
              ([k, label, unit]) =>
                html`<label class="chip" title="${label}"><input type="checkbox" name="${k}" data-metric-unit="${unit}" ${on(k) ? 'checked' : ''} /><span>${chipLabel(k)}</span></label>`,
            )}
          </div>
        </div>`;
      })}
      <div class="goal-family funnels" role="group" aria-labelledby="family-funnels">
        <header>
          <h3 id="family-funnels">Level funnels</h3>
          <span class="family-count" data-funnel-count>${funnelCount}</span>
        </header>
        ${tokenField('install', 'Reached from enrollment', 'Share of enrolled installs that reach each level.', levels('install'))}
        ${tokenField('previous', 'Reached from the level before', 'Share of players at the level before who reach each level.', levels('previous'))}
        ${levelGrid()}
      </div>
    </div>
    ${sampleEditor(plan?.targets ?? {}, sizing)}
    <footer class="picker-foot">
      <p class="picker-summary ${selected.size ? '' : 'none'}" data-goal-summary aria-live="polite">${goalSummary(selected.size, Math.max(1, groups - 1))}</p>
      ${hasResults
        ? html`<p class="picker-note">Saving different goals recalculates every result from the start of enrollment and marks it exploratory.</p>`
        : ''}
      <button class="primary" data-goal-save>Save goals</button>
    </footer>
  </form>`;
}
