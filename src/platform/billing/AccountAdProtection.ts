import { AccountEpoch } from '../../storage/accountEpoch';
import { ACCOUNT_PREFIX } from '../../shared/constants';

export const accountAdProtectionKey = (playerId: string) => ACCOUNT_PREFIX + ':account-no-ads:' + playerId;

/** Only the authenticated game account owns protection recovered through its server wallet. */
export class AccountAdProtection {
  private readonly epoch: AccountEpoch;
  private owner: string | null;
  constructor(private storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>,
    private currentPlayerId: () => string | null) {
    this.epoch = new AccountEpoch(storage);
    const id = currentPlayerId();
    this.owner = id && storage.getItem(accountAdProtectionKey(id)) ? id : null;
  }

  owned = () => !!this.owner && this.owner === this.currentPlayerId() && this.epoch.current;

  reconcile(receiptId: string | null) {
    this.epoch.requireCurrent();
    const player = this.currentPlayerId();
    if (!player) return;
    if (receiptId) this.storage.setItem(accountAdProtectionKey(player), receiptId);
    else this.storage.removeItem(accountAdProtectionKey(player));
    this.owner = receiptId ? player : null;
  }
}
