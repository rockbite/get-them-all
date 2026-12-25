import assert from 'node:assert/strict';
import test from 'node:test';
import { legalAgreementDue, publisherReachable } from '../../src/platform/legal/LegalAgreement';
import { linkRuns, paragraphTokens } from '../../src/ui/LinkedParagraph';

test('the agreement is asked for until this version, and again after each newer one', () => {
  assert.equal(legalAgreementDue(null, '1.4.2'), true);
  assert.equal(legalAgreementDue('1.4.2', '1.4.2'), false);
  assert.equal(legalAgreementDue('1.4.1', '1.4.2'), true);
  assert.equal(legalAgreementDue('1.3.9', '1.10.0'), true);
  // A reinstall of an older build does not ask again for terms already accepted in a newer one.
  assert.equal(legalAgreementDue('1.5.0', '1.4.2'), false);
  assert.equal(legalAgreementDue('accepted', '1.4.2'), true);
});

test('offline launches skip the agreement without waiting for a request', async () => {
  let requests = 0;
  const fetchStub = (async () => { requests++; return new Response(); }) as typeof fetch;
  assert.equal(await publisherReachable(false, fetchStub), false);
  assert.equal(requests, 0);
  assert.equal(await publisherReachable(true, fetchStub), true);
  const failing = (async () => { throw new TypeError('Failed to fetch'); }) as typeof fetch;
  assert.equal(await publisherReachable(true, failing), false);
  const hanging = ((_url: string, init?: RequestInit) => new Promise<Response>((_resolve, reject) =>
    init?.signal?.addEventListener('abort', () => reject(init.signal?.reason)))) as typeof fetch;
  assert.equal(await publisherReachable(true, hanging, 10), false);
});

test('translated sentences keep each link wherever the language puts it', () => {
  const links = { terms: 'Terms of Service', privacy: 'Privacy Policy' };
  assert.deepEqual(linkRuns('I fully and freely agree with the {terms} and {privacy}', links), [
    { text: 'I fully and freely agree with the ' }, { text: 'Terms of Service', link: 'terms' },
    { text: ' and ' }, { text: 'Privacy Policy', link: 'privacy' },
  ]);
  assert.deepEqual(linkRuns('{terms}および{privacy}に同意します', links).map(run => run.link), ['terms', undefined, 'privacy', undefined]);
  assert.throws(() => linkRuns('Agree to the {rules}', links), /no link named rules/);
});

test('paragraphs break after spaces, and between words in Japanese and Chinese', () => {
  assert.deepEqual(paragraphTokens('I am 16+ (or holding'), ['I ', 'am ', '16+ ', '(or ', 'holding']);
  const japanese = paragraphTokens('プレイを続けるには、利用規約を読んで');
  assert.equal(japanese.join(''), 'プレイを続けるには、利用規約を読んで');
  assert.ok(japanese.length > 2);
  assert.ok(!japanese.some(token => token.startsWith('、')));
});
