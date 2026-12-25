import assert from 'node:assert/strict';
import test from 'node:test';
import { BigNumber } from '../../src/game-data/BigNumber';
import { formatAwayRings, formatPrice, formatRings } from '../../src/game-data/formatAmount';
import { setLocale } from '../../src/localization';
import { Wallet } from '../../src/game/economy/Wallet';

const big = (value: BigNumber | number) => new BigNumber().set(value);
/** 1.5e400, which no JS number can hold. */
const beyondDoubles = () => big(1.5).mul(big(1e200)).mul(big(1e200));

test('native thresholds order signed fractional amounts, whole amounts and large balances', () => {
  const thresholds = [-1000, -10, -1, -.95, -.94, -Number.MIN_VALUE, 0,
    Number.MIN_VALUE, .94, .95, 1, 9, 10, 1000];
  for (const input of thresholds) {
    const amount = big(input);
    for (const threshold of thresholds) {
      const expected = input < threshold ? -1 : input > threshold ? 1 : 0;
      assert.equal(amount.compareToNumber(threshold), expected, `${input} against ${threshold}`);
    }
  }
  const large = beyondDoubles();
  assert.equal(large.compareToNumber(Number.MAX_VALUE), 1);
  assert.equal(large.negate().compareToNumber(-Number.MAX_VALUE), -1);
});

/** Reads formatted text back as an amount. */
function parse(text: string) {
  const [, digits, suffix] = /^([0-9.]+)([A-Za-z]*)$/.exec(text) ?? assert.fail(`"${text}" is not plain ASCII digits and a suffix`);
  const named = ['', 'K', 'M', 'B', 'T'].indexOf(suffix);
  const group = named >= 0 ? named : 5 + (suffix.charCodeAt(0) - 97) * 26 + suffix.charCodeAt(1) - 97;
  return big(1000).pow(group).mul(Number(digits));
}

/** The amount is the expected one to twelve digits, or to within `share` of it. */
function near(actual: BigNumber, expected: BigNumber | number, share = 1e-12) {
  // Two bounds, not a difference: BigNumber.sub leaves a small difference in a form that compares wrongly.
  const least = big(expected).mul(1 - share), most = big(expected).mul(1 + share);
  assert(!actual.lessThen(least) && !most.lessThen(actual), `${actual.toSaveString()} is not ${big(expected).toSaveString()}`);
}

test('amounts below 1,000 print whole: rings round down and prices round up', () => {
  assert.equal(formatAwayRings(big(.5)), '0.5');
  assert.equal(formatAwayRings(big(19.5)), '19.5');
  assert.equal(formatRings(big(999.9)), '999');
  assert.equal(formatPrice(big(3.3)), '4');
  assert.equal(formatRings(big(0.75)), '0');
  assert.equal(formatPrice(big(0.75)), '1');
  assert.equal(formatRings(big(0)), '0');
  assert.equal(formatPrice(big(0)), '0');
  assert.equal(formatPrice(big(999.5)), '1K');
});

test('amounts from 1,000 print three significant digits and a suffix, without trailing zeros', () => {
  const rings: [number, string][] = [
    [1000, '1K'], [1234, '1.23K'], [1500, '1.5K'], [12345, '12.3K'], [123456, '123K'], [6.57e9, '6.57B'],
    [1e6, '1M'], [1e12, '1T'], [1e15, '1aa'], [1e18, '1ab'], [1e93, '1ba'],
  ];
  for (const [value, text] of rings) assert.equal(formatRings(big(value)), text);
  const prices: [number, string][] = [
    [1000, '1K'], [1234, '1.24K'], [1500, '1.5K'], [12345, '12.4K'], [123456, '124K'], [6.57e9, '6.57B'],
    [9995, '10K'], [999900, '1M'], [1e15, '1aa'],
  ];
  for (const [value, text] of prices) assert.equal(formatPrice(big(value)), text);
  assert.match(formatRings(beyondDoubles()), /^15[a-z]{2}$/);
});

test('Spanish localizes compact amounts without changing save precision or rounding', async () => {
  await setLocale('es');
  try {
    const price = big(1234);
    const saved = price.toSaveString();
    assert.equal(formatRings(price), '1,23K');
    assert.equal(formatPrice(price), '1,24K');
    assert.equal(formatAwayRings(big(.5)), '0,5');
    assert.equal(formatAwayRings(big(19.5)), '19,5');
    assert.equal(price.toSaveString(), saved);
    assert.match(formatRings(beyondDoubles()), /^15[a-z]{2}$/);
  } finally {
    await setLocale('en');
  }
});

test('an exact amount prints as itself in spite of float noise', () => {
  // 1.1 * 100 is 110.00000000000001 as a JS number, and 6.57e9 can be held as 6.570000000000001e9.
  for (const value of [110, 290, 1100, 5000, 38500, 771000, 6.57e9]) {
    near(parse(formatPrice(big(value))), value);
    near(parse(formatRings(big(value))), value);
  }
  assert.equal(formatPrice(big(1.1).mul(100)), '110');
});

test('a price never prints below the amount and a balance never above it', () => {
  for (let step = 0; step < 400; step++) {
    // Amounts from 1 to about 5e23, with every leading digit. Each call gives a fresh copy.
    const value = () => big(10).pow(step / 17).mul(1 + step % 7 / 9), name = value().toSaveString();
    const priceText = formatPrice(value()), balanceText = formatRings(value());
    const price = parse(priceText), balance = parse(balanceText);
    // Twelve digits are compared, which is all the formatter reads.
    assert(!price.lessThen(value().mul(1 - 1e-11)), `the price ${name} printed as ${priceText}`);
    assert(!value().mul(1 + 1e-11).lessThen(balance), `the balance ${name} printed as ${balanceText}`);
    // The third digit is the last one printed, so each is within 1% of the amount, or within 1 for a small amount.
    const slack = value().div(100);
    if (slack.compareToNumber(1) < 0) slack.set(1);
    slack.mul(1 + 1e-9);
    assert(!value().add(slack).lessThen(price), `the price ${name} printed as ${priceText}`);
    assert(!balance.add(slack).lessThen(value()), `the balance ${name} printed as ${balanceText}`);
  }
});

test('whole-ring rounding handles half rings and large payouts', () => {
  for (const [value, whole] of [[2.49, 2], [2.5, 3], [123456789.75, 123456790], [1234567890.4, 1234567890]]) {
    assert.equal(big(value).round().toSaveString(), big(whole).toSaveString());
  }
  assert.equal(beyondDoubles().round().toSaveString(), beyondDoubles().toSaveString());
});

test('a save string restores the amount it was made from', () => {
  const amounts = [0, 0.75, 1, 3.3, 999.9, 1234567.89012, 6.57e9, 1.23456789012e15, 9.87654321098e150, 1e300].map(big);
  amounts.push(big(2).div(3), big(1e20).div(3), beyondDoubles());
  for (const amount of amounts) {
    const text = amount.toSaveString(), restored = BigNumber.fromSaveString(text);
    assert.equal(restored.toSaveString(), text);
    assert.equal(restored.compareTo(amount), 0);
  }
  assert.equal(BigNumber.fromSaveString(beyondDoubles().toSaveString()).lessThen(big(1e300)), false);
});

test('a save string carries at least twelve significant digits', () => {
  // Below 1e8, where a BigNumber itself holds every digit of the number it was given.
  for (const value of [0.75, 1234567.89012, 99999999.9999, 1.23456789012e7]) {
    near(BigNumber.fromSaveString(big(value).toSaveString()), value);
  }
  assert.equal(big(0.75).toSaveString(), '7.5e-1');
  assert.equal(big(6.57e9).toSaveString(), '6.57e9');
  assert.equal(big(1e300).toSaveString(), '1e300');
  assert.equal(big(0).toSaveString(), '0');
});

test('reading a save string gives the caller a new instance outside the pool', () => {
  const used = BigNumber.poolStats().used;
  const first = BigNumber.fromSaveString('1.5e3'), second = BigNumber.fromSaveString('1.5e3');
  assert.notEqual(first, second);
  assert.equal(BigNumber.poolStats().used, used);
});

test('malformed save text is refused', () => {
  for (const text of ['', 'lots', '1.5', '1e', 'e5', '1.5e3x', ' 1e3', '1,5e3', '12e3', '1.e3', '0.5e3', 'NaN', 'Infinity', '1e1.5']) {
    assert.throws(() => BigNumber.fromSaveString(text), /not a saved amount/, `"${text}" was accepted`);
  }
  assert.throws(() => big(Infinity).toSaveString(), /non-finite/);
});

test('a wallet refuses what it cannot afford', () => {
  const wallet = new Wallet();
  assert.equal(wallet.canAfford(undefined), false);
  assert.equal(wallet.canAfford(big(1)), false);
  assert.equal(wallet.spend(big(1)), false);
  wallet.earn(big(10));
  assert.equal(wallet.spend(big(10.5)), false);
  assert.equal(wallet.spend(big(10.001)), false);
  near(wallet.rings, 10);
  assert.equal(wallet.spend(big(4)), true);
  assert.equal(formatRings(wallet.rings), '6');
});

test('a balance that prints at or above a price can pay it', () => {
  // BigNumber holds 10 - 4 as 5.999999999999999 and 14 - 4 as 9.999999999999998.
  for (const [earned, spent, price] of [[10, 4, 6], [14, 4, 10], [1e9 + 7, 7, 1e9]]) {
    const wallet = new Wallet();
    wallet.earn(big(earned));
    wallet.spend(big(spent));
    assert.equal(formatRings(wallet.rings), formatPrice(big(price)));
    assert.equal(wallet.spend(big(price)), true);
    // Paying everything leaves exactly nothing, never a negative balance.
    assert.equal(wallet.toSave(), '0');
  }
});

test('a wallet left with a sliver cannot afford anything', () => {
  // BigNumber.sub holds 600.0000000000001 - 600 in a form that compares as more than 5.
  const wallet = new Wallet();
  wallet.earn(big(600.0000000000001));
  assert.equal(wallet.spend(big(600)), true);
  assert.equal(wallet.canAfford(big(5)), false);
  assert.equal(wallet.spend(big(.001)), false);
  assert.equal(formatRings(wallet.rings), '0');
  wallet.earn(big(5));
  assert.equal(wallet.spend(big(5)), true);
});

test('a wallet comes back from its save string', () => {
  const wallet = new Wallet();
  wallet.earn(big(1234.5));
  wallet.earn(big(6.57e9));
  const restored = new Wallet(wallet.toSave());
  assert.equal(restored.toSave(), wallet.toSave());
  assert.equal(restored.rings.compareTo(wallet.rings), 0);
  assert.equal(restored.spend(big(6.57e9)), true);
  assert.equal(formatRings(restored.rings), '1.23K');
  assert.throws(() => new Wallet('lots'), /not a saved amount/);
  // A balance is never negative, so a save that says so is damaged.
  assert.throws(() => new Wallet('-1.5e3'), /below zero/);
  assert.throws(() => new Wallet('-1e-3'), /below zero/);
});

test('income far smaller than the balance is neither dropped nor rounded up', () => {
  // A BigNumber this large keeps eleven digits: at 1e12 the last one counts hundreds. Added to the
  // balance one walker at a time, a payment of 40 would round to nothing and a payment of 60 to 100.
  for (const [balance, payment] of [['1e12', '4e1'], ['1e12', '6e1'], ['1.4e49', '5.9e38']]) {
    const wallet = new Wallet(balance), paid = BigNumber.fromSaveString(payment), walkers = 100_000;
    for (let walker = 0; walker < walkers; walker++) wallet.earn(paid);
    const start = () => BigNumber.fromSaveString(balance), income = () => big(paid).mul(walkers);
    const total = BigNumber.fromSaveString(wallet.toSave()), told = `${walkers} payments of ${payment} took ${balance} to ${wallet.toSave()}`;
    // The income is four millionths of the balance, and it is credited to within a thousandth of itself.
    assert(!total.lessThen(start().add(income().mul(.999))) && !start().add(income().mul(1.001)).lessThen(total), told);
    // The live balance has taken most of it, and never shows more than the player has.
    assert(!wallet.rings.lessThen(start().add(income().mul(.5))) && !total.lessThen(wallet.rings), told);
  }
});

test('income still waiting to be added counts toward a price and is saved', () => {
  const wallet = new Wallet('1e12');
  for (let walker = 0; walker < 1000; walker++) wallet.earn(big(50));
  near(BigNumber.fromSaveString(wallet.toSave()), big(1e12).add(50000));
  assert.equal(new Wallet(wallet.toSave()).toSave(), wallet.toSave());
  assert.equal(wallet.canAfford(big(1e12).add(60000)), false);
  assert.equal(wallet.spend(big(1e12).add(60000)), false);
  assert.equal(wallet.canAfford(big(1e12).add(40000)), true);
  assert.equal(wallet.spend(big(1e12).add(40000)), true);
  near(wallet.rings, 10000, 1e-6);
  near(BigNumber.fromSaveString(wallet.toSave()), 10000, 1e-6);
});

test('a wallet hands back every pooled amount it takes', () => {
  const wallet = new Wallet('1e12'), used = BigNumber.poolStats().used;
  wallet.earn(big(40));
  wallet.earn(big(1e9));
  assert.equal(wallet.canAfford(big(5e11)), true);
  assert.equal(wallet.canAfford(big(5e12)), false);
  assert.equal(wallet.canAfford(undefined), false);
  assert.equal(wallet.spend(big(5e12)), false);
  assert.equal(wallet.spend(big(5e11)), true);
  wallet.toSave();
  assert.equal(BigNumber.poolStats().used, used);
});
