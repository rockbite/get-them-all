import type { ContentRef } from '../contract/calendar';
import type { LteHttp } from '../net/LteHttp';
import { parseJoinResponse, parseScoreResponse, parseStandingsResponse } from '../contract/competition';
export class CompetitionClient {
  constructor(private readonly http: Pick<LteHttp, 'request'>) {}
  private path(id: string) {
    return '/v1/occurrences/' + encodeURIComponent(id);
  }
  async join(id: string, playedSkin?: ContentRef) {
    return parseJoinResponse(await this.http.request('POST', this.path(id) + '/join', playedSkin && {playedSkin}));
  }
  async reportScore(id: string, score: string) {
    return parseScoreResponse(await this.http.request('PUT', this.path(id) + '/score', { score }));
  }
  async standings(id: string, top = 10, around = 3) {
    return parseStandingsResponse(
      await this.http.request('GET', this.path(id) + '/standings?top=' + top + '&around=' + around)
    );
  }
}
