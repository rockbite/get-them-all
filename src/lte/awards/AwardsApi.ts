import { parseAwardList } from '../contract/awards';

interface Transport { request<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> }
export class AwardsApi {
  constructor(private readonly http: Transport) {}
  async list() { return parseAwardList(await this.http.request('GET', '/v1/awards')); }
}
