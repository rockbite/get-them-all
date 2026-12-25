import { balanceAmount } from '../../game-data/balance/amount';
import { BigNumber } from '../../game-data/BigNumber';
import { remoteConfig } from '../../remote-config/RemoteConfig';
import type { PlayerData } from '../../storage/PlayerSave';
import { balance } from '../UpgradeCatalog';
import { HaykBalloonExperiment, haykBalloonEnabled, haykBalloonVisitSeconds } from '../../experiments/hayk-balloon/HaykBalloonExperiment';

export type BalloonCurrency = 'gems' | 'rings';
type SavedOffer = NonNullable<PlayerData['balloonOffer']>;

/** What the balloon asks of the session. */
export interface BalloonHost {
  /** The offer and the wait for the next one live in the save, so a reload keeps both. */
  readonly data: Pick<PlayerData, 'balloonOffer' | 'balloonCooldown' | 'location' | 'levelIndex' | 'run'
    | 'haykBalloonTestMode' | 'haykBalloonArrival' | 'earlyGameEnabled'>;
  /** The balloon has been introduced to the player. */
  revealed(): boolean;
  /** An ad could be shown now. */
  canStart(): boolean;
  readonly productionRevision: number;
  readonly incomeMultiplier: number;
  readonly gemChance: number;
  readonly cargoMultiplier: number;
  /** Station rates before the shared income and balloon multipliers. */
  scheduledProduction(out: BigNumber): BigNumber;
  basePrepProduction(out: BigNumber): BigNumber;
  saveSoon(): void;
  save(): void;
}

/** The balloon that flies in with a reward for watching an ad. */
export class BalloonOffer {
  /** Each distinct quoted amount has an immutable instance, also used by the ad receipt. */
  private amount?: BigNumber;
  private quotedRevision = -1;
  private quotedMultiplier = 0;
  private quotedCargo = 1;
  /** The offer the debug console launched. It shows before the balloon is introduced. */
  private previewUntil = 0;
  private readonly experiment?: HaykBalloonExperiment;

  constructor(private readonly host: BalloonHost) {
    if (haykBalloonEnabled(host.data)) this.experiment = new HaykBalloonExperiment(host);
    const offer = host.data.balloonOffer;
    if (offer) this.amount = BigNumber.fromSaveString('gems' in offer ? offer.gems : offer.rings);
  }

  get until() { return this.host.data.balloonOffer?.until ?? 0; }
  get currency(): BalloonCurrency {
    const offer = this.host.data.balloonOffer;
    return offer && 'gems' in offer ? 'gems' : 'rings';
  }
  get seconds() { return this.host.data.balloonOffer?.seconds ?? 0; }
  private get revealed() { return this.experiment ? this.experiment.revealed : this.host.revealed(); }
  private get visitSeconds() { return this.experiment ? haykBalloonVisitSeconds : balance.balloonVisitSeconds; }

  /** Undefined when no offer is live. */
  get visibleAmount() {
    const offer = this.host.data.balloonOffer;
    return offer && Date.now() < offer.until ? this.rewardAmount : undefined;
  }

  /** The current flight keeps its reward through departure and checkout. */
  get rewardAmount() {
    const offer = this.host.data.balloonOffer;
    if (!offer) return undefined;
    if (!this.revealed && offer.until !== this.previewUntil) return undefined;
    return this.amount;
  }

  /** Lock on selection, or on first display for the Hayk experiment. */
  open(until: number) {
    if (until !== this.until || !this.rewardAmount) return;
    this.updateQuote(!!this.experiment);
    const offer = this.host.data.balloonOffer!;
    if ('rings' in offer && offer.liveQuote) {
      delete offer.liveQuote;
      try { this.host.save(); }
      catch (error) { offer.liveQuote = true; throw error; }
    }
    return this.amount;
  }

  private updateQuote(force = false) {
    const offer = this.host.data.balloonOffer;
    if (!offer || !('rings' in offer) || !offer.liveQuote) return;
    if (!force && this.quotedCargo === this.host.cargoMultiplier && this.quotedRevision === this.host.productionRevision &&
      this.quotedMultiplier === this.host.incomeMultiplier) return;
    this.quotedCargo = this.host.cargoMultiplier;
    this.quotedRevision = this.host.productionRevision;
    this.quotedMultiplier = this.host.incomeMultiplier;
    const current = this.quote(BigNumber.pool());
    const rings = current.toSaveString();
    if (rings !== offer.rings) {
      offer.rings = rings;
      this.amount = new BigNumber().set(current);
      this.host.saveSoon();
    }
    current.free();
  }

  private quote(out: BigNumber, launching = false) {
    if (this.experiment) return this.experiment.quote(out, launching);
    const eatventure = remoteConfig.balloonFormula() === 'eatventure';
    if (eatventure) this.host.basePrepProduction(out);
    else this.host.scheduledProduction(out);
    // Eatventure stores the idle fraction as a 32-bit float.
    const fraction = eatventure ? Math.fround(balance.balloonIdleIncomeFraction) : balance.balloonIdleIncomeFraction;
    const seconds = BigNumber.pool(balance.balloonIdleIncomeSeconds * fraction * this.host.cargoMultiplier);
    const boost = BigNumber.pool(this.host.incomeMultiplier);
    out.mul(boost).mul(seconds).round();
    boost.free();
    seconds.free();
    if (out.compareToNumber(1) < 0) out.set(1);
    const value = remoteConfig.number('balloon_reward_multiplier', 1);
    if (value <= 0 || value === 1) return out;
    const multiplier = BigNumber.pool(value);
    out.mul(multiplier).round();
    multiplier.free();
    return out.compareToNumber(1) < 0 ? out.set(1) : out;
  }

  /** An explicit ring amount overrides the usual currency roll for the debug preview. */
  preview(rings?: number) {
    if (rings !== undefined && !(Number.isFinite(rings) && rings > 0)) return;
    if (this.launch(rings === undefined ? undefined : new BigNumber().set(rings), this.visitSeconds)) this.previewUntil = this.until;
  }

  start(rings?: BigNumber, seconds = this.visitSeconds) {
    if (this.revealed) this.launch(rings, seconds);
  }

  tick(dt: number) {
    if (document.hidden) return;
    const { data } = this.host;
    if (this.visibleAmount) {
      this.updateQuote();
      return;
    }
    if (!this.revealed) return;
    const waiting = this.experiment?.waitForFirst(dt);
    if (waiting === true) return;
    if (waiting === undefined) data.balloonCooldown = Math.max(0, data.balloonCooldown - dt);
    if ((waiting === false || data.balloonCooldown <= 1e-8) && this.host.canStart()) this.start();
  }

  /** Ends the offer an ad was watched for, when it is still the one in the save. `putBack` undoes it. */
  take(amount: BigNumber, currency: BalloonCurrency, until?: number) {
    const offer = this.host.data.balloonOffer;
    if (!offer || offer.until !== until || this.currency !== currency || !this.amount?.equals(amount)) return undefined;
    this.host.data.balloonOffer = undefined;
    return offer;
  }

  reset() {
    this.host.data.balloonOffer = undefined;
    this.amount = undefined;
    this.previewUntil = 0;
  }

  putBack(offer: SavedOffer) {
    this.host.data.balloonOffer = offer;
  }

  private launch(fixedRings: BigNumber | undefined, seconds: number) {
    if ((fixedRings && fixedRings.compareTo(BigNumber.ZERO) <= 0) || !Number.isFinite(seconds) || seconds <= 0) return false;
    const { data } = this.host;
    const gemChance = fixedRings ? 0 : this.host.gemChance;
    const gems = gemChance > 0 && Math.random() < gemChance;
    const amount = new BigNumber();
    if (gems) amount.set(balanceAmount(balance.balloonGemReward));
    else if (fixedRings) amount.set(fixedRings);
    else this.quote(amount, true);
    const previousOffer = data.balloonOffer, previousCooldown = data.balloonCooldown;
    const previousArrival = data.haykBalloonArrival;
    const until = Date.now() + seconds * 1000;
    data.balloonOffer = gems ? { until, seconds, gems: amount.toSaveString() }
      : { until, seconds, rings: amount.toSaveString(), ...(!fixedRings && { liveQuote: true }) };
    data.balloonCooldown = balance.balloonSpawnSeconds;
    this.experiment?.launched();
    try { this.host.save(); }
    catch (error) {
      data.balloonOffer = previousOffer;
      data.balloonCooldown = previousCooldown;
      data.haykBalloonArrival = previousArrival;
      throw error;
    }
    this.amount = amount;
    if (!gems && !fixedRings) {
      this.quotedRevision = this.host.productionRevision;
      this.quotedMultiplier = this.host.incomeMultiplier;
      this.quotedCargo = this.host.cargoMultiplier;
    }
    return true;
  }
}
