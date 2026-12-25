import { ACCOUNT_PREFIX } from '../shared/constants';

// A page that loaded before an account restore must never flush its old session over the restored one.
export const accountEpochKey = ACCOUNT_PREFIX + ':account-epoch';
export class AccountEpoch {
  private readonly initial: string | null;
  constructor(private storage: Pick<Storage, 'getItem'>) {
    this.initial = storage.getItem(accountEpochKey);
  }
  get current() {
    return this.initial === this.storage.getItem(accountEpochKey);
  }
  requireCurrent() {
    if (!this.current) throw Error('Your account has changed. Reopen the game.');
  }
}
