import { randomBytes, randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { BigNumber } from '../../../src/game-data/BigNumber';
import { parseJoinResponse, parseScoreResponse, parseStandingsResponse } from '../../../src/lte/contract/competition';
import type { Options } from './guard';
import { playerId, type Fixture } from './fixture';
import { Client } from './client';

export class Workload {
  revisions = new Map<number, number>();
  scores = new Map<number, BigNumber>();
  claimed = 0;
  joins = 0;
  private one = new BigNumber('1');
  private padding: string;
  constructor(readonly client: Pick<Client, 'request'>, readonly f: Fixture, readonly opts: Options) {
    this.padding = randomBytes(Math.ceil(opts.saveBytes * 3 / 4)).toString('base64').slice(0, opts.saveBytes);
  }
  actor(index: number) {
    const n = this.opts.scenario === 'hot-bucket' ? 200 : this.f.players;
    // Visit different buckets consecutively, rather than hammering 200 neighbors first.
    const buckets = Math.ceil(n / 200);
    const slot = index % n;
    const spread = (slot % buckets) * 200 + Math.floor(slot / buckets);
    return n % 200 === 0 ? spread : slot;
  }
  private path(suffix: string) { return '/v1/occurrences/' + this.f.occurrenceId + '/' + suffix; }
  snapshot(n: number, applied: string[] = []) {
    return { playerId: playerId(this.f, n), revision: this.revisions.get(n) ?? 0, sourceRevision: this.revisions.get(n) ?? 0,
      snapshot: { version: 1, profile: { name: 'Perf Player', avatar: 'pilot', introduced: true }, events: [],
        campaign: { version: 3, location: 0, levelIndex: 2, run: { stations: [1, 1, 1] },
          gems: new BigNumber('0').toSaveString(), lteAwardsApplied: applied, benchmarkPadding: this.padding } } };
  }
  private async score(n: number, milestone = false) {
    const amount = milestone ? new BigNumber(this.f.threshold) : BigNumber.fromSaveString(this.scores.get(n)?.toSaveString() ?? '0').add(this.one);
    const result = await this.client.request('lte-score', n, this.path('score'), 'PUT', { score: amount.toIntegerString() }, value => {
      parseScoreResponse(value);
      if (value.result !== 'accepted' || value.score !== amount.toIntegerString()) throw Error('score_not_accepted');
    });
    this.scores.set(n, amount);
    return result;
  }
  private async save(n: number) {
    const result = await this.client.request('save', n, '/v1/account/backup', 'PUT', this.snapshot(n), value => {
      if (value.playerId !== playerId(this.f, n) || value.revision !== (this.revisions.get(n) ?? 0) + 1) throw Error('save_revision');
    });
    this.revisions.set(n, result.revision);
  }
  async step(index: number, n: number, scenario = this.opts.scenario) {
    let kind: string = scenario;
    if (kind === 'lte-mixed') {
      const slot = (index + Math.floor(index / this.f.players) * 37) % 100;
      kind = slot < 40 ? 'scores' : slot < 65 ? 'standings' : slot < 75 ? 'calendar' : slot < 85 ? 'saves' : slot < 95 ? 'account' : 'campaign';
    }
    if (kind === 'finalization') kind = index % 4 === 0 ? 'saves' : index % 2 ? 'account' : 'calendar';
    if (kind === 'account-calendar') kind = index % 2 ? 'account' : 'calendar';
    if (kind === 'hot-bucket') kind = (index + Math.floor(index / 200)) % 4 === 0 ? 'scores' : 'standings';
    if (kind === 'scores') { await this.score(n); return; }
    if (kind === 'standings' || kind === 'cold-standings') {
      await this.client.request('lte-standings', n, this.path('standings?top=10&around=3'), 'GET', undefined, value => {
        parseStandingsResponse(value);
        if (value.self.score !== (this.scores.get(n)?.toIntegerString() ?? '0')) throw Error('standing_score');
      }); return;
    }
    if (kind === 'joins') {
      await this.client.request('lte-join', n, this.path('join'), 'POST', undefined, value => {
        parseJoinResponse(value); if (!value.created) throw Error('join_was_not_new');
      }); this.joins++; return;
    }
    if (kind === 'milestones-claims') {
      const result = await this.score(n, true);
      const ids = result.vestedAwards.map((a: { id: string }) => a.id);
      if (!ids.length) throw Error('milestone_award_missing');
      const body = { ...this.snapshot(n, ids), requestId: randomUUID(), awardIds: ids };
      const first = await this.client.request('claim', n, '/v1/account/award-claims', 'POST', body, value => {
        if (value.revision !== body.revision + 1 || value.requestId !== body.requestId) throw Error('claim_revision');
      });
      this.revisions.set(n, first.revision); this.claimed++;
      await this.client.request('claim-replay', n, '/v1/account/award-claims', 'POST', body, value => {
        if (!isDeepStrictEqual(value, first)) throw Error('claim_replay_changed');
      }); return;
    }
    if (kind === 'saves') { await this.save(n); return; }
    if (kind === 'campaign') {
      if (index % 2) {
        await this.client.request('campaign-progress', n, '/v1/account/campaign-progress', 'PUT', {
          location: 0, levelIndex: 2, stations: [Math.min(75, 1 + Math.floor(index / this.f.players)), 1, 1],
          revision: this.revisions.get(n) ?? 0,
        }); return;
      }
      await this.client.request('campaign', n, '/v1/account/campaign-leaderboard', 'GET', undefined, value => {
        if (!Array.isArray(value.entries) || !value.self || value.self.id !== playerId(this.f, n)) throw Error('campaign_rank_missing');
      }); return;
    }
    if (kind === 'downloads') {
      await this.client.request('asset-range', n, this.f.assetPath, 'GET', undefined, value => {
        if (!value.contentRange || value.bytes <= 0 || value.bytes > 65536) throw Error('asset_range_invalid');
      }, 'bytes=0-65535'); return;
    }
    await this.client.request(kind, n, kind === 'calendar' ? '/v1/calendar' : '/v1/account');
  }
}
