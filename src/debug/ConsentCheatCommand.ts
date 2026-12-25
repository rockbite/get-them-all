import type { PrivacyConfig } from '../platform/privacy/privacyConfig';
import type { PrivacyState } from '../platform/privacy/PrivacyGate';
import type { CheatCommand, CheatCommandContext } from './CheatCommand';
import { consentReport, type ConsentReaders } from './ConsentStatus';

const euLaunchKey = 'get-them-out:debug:consent-eu';

// The native SDK can only select its configuration before initialization, once per process.
export function consumeEuConsentTest(storage: Pick<Storage, 'getItem' | 'removeItem'>): PrivacyConfig | undefined {
  if (storage.getItem(euLaunchKey) !== '1') return undefined;
  storage.removeItem(euLaunchKey);
  // "ET EU + EAA" in the published JZU4cW_IxJgAzW ruleset.
  return { settingsId: 'K7b94p4HCBN6s0', debug: true };
}

export class ConsentCheatCommand implements CheatCommand {
  readonly name = 'consent';
  readonly args = 'status | reset | eu';
  readonly help = 'status reads consent. reset clears it. eu tests the EU banner on the next launch.';

  constructor(private readonly reset: () => Promise<PrivacyState>, private readonly storage: Pick<Storage, 'setItem'>,
    private readonly readers?: ConsentReaders) {}

  async execute(args: readonly string[], context: CheatCommandContext) {
    try {
      if (args.length === 1 && args[0] === 'status') {
        if (!this.readers) { context.print('Consent status unavailable.', 'error'); return; }
        for (const line of await consentReport(this.readers)) context.print(line);
        return;
      }
      if (args.length === 1 && args[0] === 'eu') {
        this.storage.setItem(euLaunchKey, '1');
        context.print('EU consent queued. Fully close and reopen the app for one EU test launch.');
        return;
      }
      if (args.length !== 1 || args[0] !== 'reset') {
        context.print('Use consent status, consent reset or consent eu.', 'error');
        return;
      }
      const result = await this.reset();
      context.print(result.privacyOptionsRequired
        ? 'Usercentrics consent reset and updated.'
        : 'Usercentrics consent reset. No banner required in this region.');
    } catch (error) {
      context.print(error instanceof Error ? error.message : String(error), 'error');
    }
  }
}
