import type { AnalyticsEvents } from './AnalyticsEvents';
import { withOriginMode } from './GameModeContext';
import type { AnalyticsParams, RecordedAnalyticsEvent } from './RockbiteAnalytics';
import type { StorePurchase } from '../platform/billing/StoreAdapter';
import { STORAGE_PREFIX } from '../shared/constants';
import { sha256Bytes } from '../live-ops/Sha256';
import { uniquePayerValues, type UniquePayerValues } from './UniquePayerEvent';

type StoragePort = Pick<Storage, 'getItem' | 'setItem'>;
export type LteOfferRef = { offer_id: string; offer_instance_id: string };
interface Checkout {
  id: string;
  sku: string;
  context: AnalyticsParams;
  offer?: string | LteOfferRef;
}

// Several LTE offers share a price tier. A pending native order belongs to its reserved activation.
function checkoutKey(sku: string, contextId?: string) { return contextId ? sku + ':' + contextId : sku; }

function offerFields({ sku, offer }: Checkout): AnalyticsParams | undefined {
  if (!offer) return;
  return typeof offer === 'string' ? { offer_id: sku, offer_instance_id: offer } : { ...offer, sku };
}
interface Transaction {
  checkout: Checkout;
  grant?: boolean;
  fulfilled?: boolean;
  attributionEligible?: boolean;
}
interface FirstPurchase {
  transaction: string;
  values: UniquePayerValues;
  /** Approved authored USD tier, frozen when known; never the localized store quote. */
  priceUsd?: number;
}
interface State {
  version: 1;
  payer: boolean;
  periods: Record<string, { id: string; shown: boolean }>;
  checkouts: Record<string, Checkout>;
  transactions: Record<string, Transaction>;
  pending: RecordedAnalyticsEvent[];
  firstPurchase?: FirstPurchase;
  firstPurchaseBaseline?: boolean;
}

/** Durable purchase intent and grant receipts, independent of the store and attribution SDK. */
export class PurchaseAnalytics {
  private readonly key: string;
  private state: State;
  private committed: string;

  constructor(private readonly events: AnalyticsEvents, private readonly storage: StoragePort, userId: string) {
    this.key = STORAGE_PREFIX + ':purchase-analytics:' + userId;
    const raw = storage.getItem(this.key);
    this.state = raw ? JSON.parse(raw) as State : {
      version: 1, payer: false, periods: {}, checkouts: {}, transactions: {}, pending: [],
    };
    if (this.state.version !== 1 || !Array.isArray(this.state.pending)) throw Error('Purchase analytics journal is unreadable.');
    // Existing real buyers are not new first purchasers. Old sandbox-only history stays eligible
    // for its next fresh receipt; already fulfilled receipts are never replayed during cutover.
    if (this.state.payer && !this.state.firstPurchase) this.state.firstPurchaseBaseline = true;
    this.committed = JSON.stringify(this.state);
    this.retry();
  }

  get isPayer() { return this.state.payer; }

  /** Only called by the initial standalone ad-choice placement, never the shop. */
  available(sku: string) {
    if (this.state.periods[sku]) return;
    const event = this.events.capture('offer', { action: 'available', offer_id: sku });
    const id = event.eventClientId;
    this.state.periods[sku] = { id, shown: false };
    this.state.pending.push({ ...event, params: { ...event.params, offer_instance_id: id } });
    this.persist();
    this.retry();
  }

  /** Actual visible contents and a loaded price; repeated layouts cannot repeat exposure. */
  shown(sku: string) {
    const period = this.state.periods[sku];
    if (!period || period.shown) return;
    period.shown = true;
    this.append('offer', { action: 'shown', offer_id: sku, offer_instance_id: period.id }, 'offer-shown:' + period.id);
    this.persist();
    this.retry();
  }

  /** Freeze the tap before waiting for the billing queue. Only a new checkout consumes it. */
  captureIntent() { return this.events.capture('purchase_intent'); }

  begin(sku: string, standalone: boolean, captured = this.captureIntent(), lteOffer?: LteOfferRef, contextId?: string): string {
    const key = checkoutKey(sku, contextId);
    if (contextId && this.state.checkouts[key]) return this.state.checkouts[key].id;
    const offer = lteOffer ?? (standalone ? this.state.periods[sku]?.id : undefined);
    const checkout: Checkout = { id: captured.eventClientId, sku, context: captured.params, ...(offer ? { offer } : {}) };
    this.state.checkouts[key] = checkout;
    const fields = offerFields(checkout);
    if (fields) this.state.pending.push({ ...captured, name: 'offer', eventClientId: 'offer-tap:' + checkout.id,
      params: { ...captured.params, action: 'purchase_tap', ...fields } });
    this.persist();
    this.retry();
    return checkout.id;
  }

  cancelled(sku: string, id: string, contextId?: string) {
    const key = checkoutKey(sku, contextId);
    if (this.state.checkouts[key]?.id !== id) return;
    delete this.state.checkouts[key];
    this.persist();
  }

  bind(purchase: StorePurchase) {
    const key = this.transactionKey(purchase);
    if (this.state.transactions[key]) return;
    const order = checkoutKey(purchase.productId, purchase.contextId);
    // Older journals stored only the SKU, including for orders that had a native context.
    const pending = this.state.checkouts[order] ? order : purchase.productId;
    const checkout = this.state.checkouts[pending] ?? {
      // Legacy unfinished payments have no original context: retain only their known identity.
      id: key, sku: purchase.productId, context: {},
    };
    this.state.transactions[key] = { checkout };
    delete this.state.checkouts[pending];
    this.persist();
  }

  validationContext(purchase: StorePurchase): AnalyticsParams {
    this.bind(purchase);
    // Validation precedes entitlement delivery. A pre-grant wallet is not a post-grant balance.
    const { balance: _balance, rings: _rings, is_payer: _payer, ...context } = this.transaction(purchase).checkout.context;
    return { ...context, ...(this.state.payer ? { is_payer: 1 } : {}) };
  }

  /** Save whether this is a newly delivered entitlement before the grant changes ownership. */
  prepare(purchase: StorePurchase, owned: boolean | undefined) {
    const transaction = this.transaction(purchase);
    if (transaction.grant !== undefined) return;
    transaction.grant = owned !== true;
    this.persist();
  }

  fulfilled(purchase: StorePurchase, transactionId: string, test: boolean | undefined,
    accounting?: { priceUsd?: number; skuGroup?: string }) {
    const transaction = this.transaction(purchase);
    if (test === false) this.state.payer = true;
    const key = this.transactionKey(purchase);
    const priceUsd = accounting?.priceUsd;
    const validUsd = typeof priceUsd === 'number' && Number.isFinite(priceUsd) && priceUsd >= 0;
    if (this.state.firstPurchase?.transaction === key && this.state.firstPurchase.priceUsd === undefined && validUsd)
      this.state.firstPurchase.priceUsd = priceUsd;
    if (transaction.fulfilled) { this.persist(); this.retry(); return; }
    transaction.attributionEligible = !purchase.restored && typeof test === 'boolean';
    if (!this.state.firstPurchase && test === false && purchase.restored) this.state.firstPurchaseBaseline = true;
    if (!this.state.firstPurchase && !this.state.firstPurchaseBaseline && !purchase.restored && typeof test === 'boolean') {
      const captured = this.events.capture('unique_pu');
      this.state.firstPurchase = { transaction: key,
        values: uniquePayerValues(purchase.productId, { ...captured.params, time: captured.time }, accounting?.skuGroup),
        ...(validUsd ? { priceUsd } : {}) };
    }
    const { checkout } = transaction;
    if (transaction.grant) {
      this.outcome('reward_claim', {
        reward_id: purchase.productId, reward_type: accounting?.skuGroup ?? 'no_ads', source: 'iap', value: 1,
        ...(test === undefined ? {} : { test }),
      }, 'iap-grant:' + transactionId + ':' + purchase.productId, checkout.context);
      const fields = offerFields(checkout);
      if (fields) this.outcome('offer', {
        action: 'purchase', ...fields,
        ...(test === undefined ? {} : { test }),
      }, 'offer-purchase:' + transactionId, { game_context: 'main', ...checkout.context });
    }
    transaction.fulfilled = true;
    this.persist();
    this.retry();
  }

  firstPurchase(purchase: StorePurchase) {
    const first = this.state.firstPurchase;
    return first?.transaction === this.transactionKey(purchase)
      ? { values: { ...first.values }, priceUsd: first.priceUsd } : undefined;
  }

  attributionEligible(purchase: StorePurchase) { return this.transaction(purchase).attributionEligible === true; }

  retry() {
    let accepted = 0;
    for (const event of this.state.pending) {
      if (!this.events.deliver(event)) break;
      accepted++;
    }
    if (!accepted) return;
    this.state.pending.splice(0, accepted);
    this.persist();
  }

  private outcome(name: string, params: AnalyticsParams, id: string, origin: AnalyticsParams) {
    const event = this.events.capture(name, params, id);
    const { rings, balance, local_time, time } = event.params;
    const values: Record<string, string | number | boolean | null> = {
      ...origin, ...withOriginMode(event.params, origin), ...params, is_payer: Number(this.state.payer),
    };
    // Retain the purchase's originating session/progression; only wallet and time describe fulfillment.
    for (const field of ['session_id', 'session_number', 'level', 'gameplay_time', 'client_version', 'build_id']) {
      if (origin[field] !== undefined) values[field] = origin[field];
    }
    for (const [field, value] of Object.entries({ rings, balance, local_time, time })) {
      if (value === undefined) delete values[field];
      else values[field] = value;
    }
    this.state.pending.push({ ...event, params: values });
  }
  private append(name: string, params: AnalyticsParams, id: string) { this.state.pending.push(this.events.capture(name, params, id)); }
  private transactionKey(purchase: StorePurchase) {
    // Correlate recovery without copying the raw store token into WebView storage.
    const digest = sha256Bytes(new TextEncoder().encode(purchase.proof));
    return purchase.platform + ':' + Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('');
  }
  private transaction(purchase: StorePurchase) { return this.state.transactions[this.transactionKey(purchase)]; }
  private persist() {
    const serialized = JSON.stringify(this.state);
    try {
      this.storage.setItem(this.key, serialized);
      this.committed = serialized;
    } catch (error) {
      // A failed write cannot leave in-memory receipts looking durable on the next retry.
      this.state = JSON.parse(this.committed) as State;
      throw error;
    }
  }
}
