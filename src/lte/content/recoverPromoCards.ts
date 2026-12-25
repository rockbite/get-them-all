import type { LteBalance } from '../../../vendor/lte-runner/src/runtime/types';
import type { EventContentRefs } from './types';

/** The published v1 document is content-addressed. Repair only its four mistranscribed station cards. */
export function recoverPromoCards(ref: EventContentRefs['balance'], balance: LteBalance): LteBalance {
  if (
    ref.id !== 'tpb-b1' ||
    ref.version !== 1 ||
    ref.sha256 !== 'e6828db7dd9884189c726b8c3b40e19a77f8a2d6b53a4e7230523be52cc02012'
  )
    return balance;
  return {
    ...balance,
    crates: balance.crates.map((crate) => {
      const slot = /^ev-LG_gacha_promo0([1-4])$/.exec(crate.id);
      if (!slot) return crate;
      const station = String(Number(slot[1]) + 1).padStart(2, '0');
      return {
        ...crate,
        contents: crate.contents.map((item) =>
          item.id === 'ev-LG_reward_gen' + station + '_reward_worker02_bonus_5'
            ? { ...item, assetId: 'ev-LG_business' + station }
            : item,
        ),
      };
    }),
  };
}
