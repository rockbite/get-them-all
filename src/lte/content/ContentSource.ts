import { rangeHeader, checkRange, type ByteRange } from './PackageFiles';
import type { ContentKind } from './types';
export interface ContentSource {
  doc(kind: ContentKind, id: string, version: number, range?: ByteRange): Promise<Uint8Array>;
  asset(skinId: string, version: number, file: string, range?: ByteRange): Promise<Uint8Array>;
}
/** Production base is the service origin; dev uses the Vite middleware. */
export class HttpContentSource implements ContentSource {
  constructor(
    private baseUrl = '',
    private headers: () => HeadersInit | Promise<HeadersInit> = () => ({}),
    private prefix = '/v1/content'
  ) {}
  private async read(path: string, range?: ByteRange) {
    const headers = new Headers(await this.headers());
    if (range) headers.set('Range', rangeHeader(range));
    const response = await fetch(this.baseUrl.replace(/\/$/, '') + this.prefix + '/' + path, {
      headers, cache: 'no-store', signal: AbortSignal.timeout(15000),
    });
    if (!response.ok) throw Error('Content HTTP ' + response.status);
    checkRange(response.status, response.headers.get('content-range'), range);
    return new Uint8Array(await response.arrayBuffer());
  }
  doc(kind: ContentKind, id: string, version: number, range?: ByteRange) {
    return this.read(kind + '/' + encodeURIComponent(id) + '/' + version, range);
  }
  asset(id: string, version: number, file: string, range?: ByteRange) {
    return this.read(
      'skin/' + encodeURIComponent(id) + '/' + version + '/assets/' + encodeURIComponent(file), range
    );
  }
}
export class DevContentSource extends HttpContentSource {
  constructor() {
    super('', undefined, '/__lte/content');
  }
}
