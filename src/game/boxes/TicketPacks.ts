import { BigNumber } from '../../game-data/BigNumber';
import { PACKAGE_ID } from '../../shared/constants';

function pack(tickets: string, listPriceUsd: number) {
  return { productId: PACKAGE_ID + '.ad_tickets_' + tickets, amount: new BigNumber(tickets), listPriceUsd };
}

export const shopTicketPacks = [pack('25', 2.99), pack('90', 9.99), pack('280', 29.99)] as const;
export const inlineTicketPack = pack('55', 5.70);
export type TicketPack = ReturnType<typeof pack>;
