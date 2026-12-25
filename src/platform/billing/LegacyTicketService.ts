import type { LegacyTicketApi, LegacyTicketBalance, LegacyTicketOperation } from '../../app/LegacyTicketWallet';
import { BigNumber } from '../../game-data/BigNumber';
import type { LteHttp } from '../../lte/net/LteHttp';
import type { StorePurchase } from './StoreAdapter';
import { LEGACY_NO_ADS_ID } from './NoAdsProduct';

const route = '/v1/legacy-ad-tickets';
const statuses = new Set(['reserved', 'committed', 'refunded', 'exhausted']);

function readBalance(raw: LegacyTicketBalance): LegacyTicketBalance {
  if (!raw || !/^[a-f0-9]{64}$/.test(raw.receiptId) || !Number.isSafeInteger(raw.revision) || raw.revision < 0 ||
      typeof raw.remaining !== 'string' || !/^(0|[1-9][0-9]{0,2}|1000)$/.test(raw.remaining))
    throw Error('Invalid legacy ticket balance.');
  return { receiptId: raw.receiptId, revision: raw.revision, remaining: new BigNumber(raw.remaining).toSaveString() };
}

export class LegacyTicketService implements LegacyTicketApi {
  constructor(private readonly http: Pick<LteHttp, 'request'> & Partial<Pick<LteHttp, 'currentPlayerId'>>,
    private readonly restoreProtection?: (receiptId: string | null) => void) {}

  async read() {
    const before = this.http.currentPlayerId;
    const result = await this.http.request<LegacyTicketBalance | null>('GET', route);
    if (before && before !== this.http.currentPlayerId) throw Error('Ticket account changed.');
    const wallet = result === null ? null : readBalance(result);
    this.restoreProtection?.(wallet?.receiptId ?? null);
    return wallet;
  }

  async claim(purchase: StorePurchase) {
    if (purchase.productId !== LEGACY_NO_ADS_ID || purchase.pending) throw Error('Ineligible legacy purchase.');
    const body = purchase.platform === 'android' ? { purchaseToken: purchase.proof } : { signedTransactionInfo: purchase.receipt };
    return readBalance(await this.http.request<LegacyTicketBalance>('POST', route + '/claim', body));
  }

  reserve(receiptId: string, operationId: string) {
    return this.operation('/reserve', { receiptId, operationId });
  }

  settle(receiptId: string, operationId: string, committed: boolean) {
    return this.operation('/settle', { receiptId, operationId, committed });
  }

  private async operation(path: string, body: {receiptId: string; operationId: string; committed?: boolean}) {
    const result = await this.http.request<LegacyTicketOperation>('POST', route + path, body);
    const balance = readBalance(result);
    if (balance.receiptId !== body.receiptId || !statuses.has(result.status)) throw Error('Invalid legacy ticket operation.');
    return { ...balance, status: result.status };
  }
}
