/** Offline balance worksheet. See docs/eatventure-plan/crowd-balance-strategy.md for units and input provenance. */
import { readFileSync } from 'node:fs';
import { BigNumber } from '../../src/game-data/BigNumber';
import { levelForCity, levels } from '../../src/game/economy/Balance';
import { capForOpenStations, levelCrowdPeak, crowdAtStep, stationCrowdStep, calibratedCrowdStep, crowdBalance } from '../../src/game/economy/CrowdProgression';
import { cityPriceMultiplier } from '../../src/game/economy/EconomicReference';

type Amount = BigNumber;
type Measured = { released: string; paid: string; figureSeconds: string; ringsPaid: string };
type Station = {
  id: string; rank: number; referenceSalesPerSecond: string; referenceRingsPerSale: string;
  lifetimeSeconds: number; batchSeconds: number; passengersPerSlot: number; observed?: Measured;
};
interface Snapshot {
  source: string; city: number; level: number; phase: 'entry' | 'producing'; payoutMultiplier: string;
  stations: Station[]; rankTimeAnchors?: { purchasedRanks: number; seconds: number }[];
  observedWindowSeconds?: number;
}
const zero = () => new BigNumber();
const small = (n: number) => zero().set(n);
const copy = (a: Amount) => zero().set(a);
const encode = (a: Amount) => a.toSaveString();

function requireThat(ok: unknown, message: string): asserts ok {
  if (!ok) throw new Error(message);
}
function positive(n: number, name: string) {
  requireThat(Number.isFinite(n) && n > 0, name+' must be positive and finite');
}
function whole(n: number, min: number, max: number, name: string) {
  requireThat(Number.isSafeInteger(n) && n>=min && n<=max, name+' is outside the allowed integer range');
}
function readAmount(s: string, allowZero = false) {
  const a = BigNumber.fromSaveString(s);
  requireThat(a.compareTo(zero()) >= (allowZero ? 0 : 1), 'Invalid nonnegative amount '+s);
  return a;
}
function target(city: number, level: number) {
  return {peak:levelCrowdPeak(city,level),price:cityPriceMultiplier(city)};
}
function timeProgress(anchors: Snapshot['rankTimeAnchors'], bought: number, total: number) {
  if (!anchors) return;
  requireThat(anchors.length>=2 && anchors[0].purchasedRanks===0 && anchors[0].seconds===0
    && anchors.at(-1)?.purchasedRanks===total,'Time calibration must cover entry to the last station rank');
  for (const [i,a] of anchors.entries()) {
    whole(a.purchasedRanks,0,total,'Time anchor rank');
    requireThat(Number.isFinite(a.seconds) && (i===0 || (a.purchasedRanks>anchors[i-1].purchasedRanks
      && a.seconds>=anchors[i-1].seconds)), 'Time anchors must be ordered by rank and elapsed seconds');
  }
  const duration=anchors.at(-1)!.seconds;
  positive(duration,'Reference duration');
  const end=anchors.findIndex(a=>a.purchasedRanks>=bought);
  if (end===0) return 0;
  const a=anchors[end-1], b=anchors[end];
  const t=(bought-a.purchasedRanks)/(b.purchasedRanks-a.purchasedRanks);
  return (a.seconds+t*(b.seconds-a.seconds))/duration;
}
function solve(s: Snapshot) {
  whole(s.city,1,Number.MAX_SAFE_INTEGER,'City'); whole(s.level,1,levels.length,'Level');
  requireThat(s.phase==='entry' || s.phase==='producing','Unknown phase');
  requireThat(typeof s.source==='string' && s.source.trim(),'Supply input provenance');
  const def=levelForCity(s.level-1,s.city), cap=def.maxStationLevel;
  requireThat(s.stations.length===def.stations.length,'Supply every station, including locked stations');
  const permanent=readAmount(s.payoutMultiplier);
  const weights: Amount[]=[], income: Amount[]=[];
  const sumWeights=zero(), weightedTime=zero();
  let bought=-1;
  for(const [i,a] of s.stations.entries()) {
    requireThat(a.id===def.stations[i].id,'Station IDs must match the level file in order');
    whole(a.rank,i===0?1:0,cap,'Station rank'); bought+=a.rank;
    positive(a.batchSeconds,'Period'); positive(a.passengersPerSlot,'Passengers per slot');
    requireThat(Number.isFinite(a.lifetimeSeconds) && a.lifetimeSeconds>=0,'Walker lifetime must be finite and nonnegative');
    const q=readAmount(a.referenceSalesPerSecond,!a.rank), v=readAmount(a.referenceRingsPerSale,!a.rank);
    const weight=a.rank?q:zero();
    weights.push(weight); income.push(copy(weight).mul(v).mul(permanent));
    sumWeights.add(weight); weightedTime.add(copy(weight).mul(small(a.lifetimeSeconds)));
  }
  const total=cap*s.stations.length-1, rankProgress=bought/total;
  const time=timeProgress(s.rankTimeAnchors,bought,total);
  requireThat(s.phase!=='entry' || bought===0,'Empty entry requires the initial station ranks');
  const {peak,price}=target(s.city,s.level);
  const j=s.phase==='entry'?0:time===undefined?calibratedCrowdStep(def.id,bought,total):stationCrowdStep(time);
  const live=capForOpenStations(crowdAtStep(peak,j), s.stations.filter(a => a.rank > 0).length);
  const common={source:s.source,city:s.city,level:s.level,phase:s.phase,priceMultiplier:encode(price),purchasedRanks:bought,
    availableRanks:total,rankProgress,clock:s.rankTimeAnchors?'supplied-reference':crowdBalance.progressClock,expectedTimeProgress:time??null,step:j,levelPeak:encode(peak),targetLive:encode(live)};
  if(s.phase==='entry') return {...common, note:'Empty scene before the free first dispatch. No steady-state fare applies.'};
  requireThat(weightedTime.compareTo(zero())>0,'At least one open station needs a positive walker lifetime');
  requireThat(live.compareTo(zero())>0,'A producing checkpoint needs a positive crowd target');
  const totalRate=copy(live).mul(sumWeights).div(weightedTime);
  const sumLive=zero(), slots=zero(), sumIncome=zero();
  if (s.observedWindowSeconds!==undefined) positive(s.observedWindowSeconds,'Sample duration');
  const rows=s.stations.map((a,i)=>{
    requireThat(Boolean(a.observed)===(s.observedWindowSeconds!==undefined),'Include observed values for every station or none');
    const rate=copy(totalRate).mul(weights[i]).div(sumWeights);
    const n=copy(rate).mul(small(a.lifetimeSeconds)), batch=copy(rate).mul(small(a.batchSeconds));
    const fare=a.rank?copy(income[i]).div(rate):zero();
    const slotDemand=copy(rate).div(small(a.passengersPerSlot));
    const recovered=copy(rate).mul(fare);
    requireThat(recovered.compareTo(income[i])===0,'Station income identity failed for '+a.id);
    sumLive.add(n); slots.add(slotDemand); sumIncome.add(recovered);
    let observed;
    if(a.observed) {
      const m=a.observed, duration=small(s.observedWindowSeconds!);
      const emitted=readAmount(m.released,true), paid=readAmount(m.paid,true);
      const figureSeconds=readAmount(m.figureSeconds,true), rings=readAmount(m.ringsPaid,true);
      observed={meanLive:encode(copy(figureSeconds).div(duration)),releasedPerSecond:encode(copy(emitted).div(duration)),
        paidPerSecond:encode(copy(paid).div(duration)),paidRingsPerSecond:encode(copy(rings).div(duration)),
        netUnpaidChange:encode(copy(emitted).sub(paid))};
    }
    return {station:a.id,rank:a.rank,productionShare:encode(copy(weights[i]).div(sumWeights)),targetLive:encode(n),
      walkersPerSecond:encode(rate),meanWholePassengerBatch:encode(batch),ringsPerWalker:encode(fare),
      referenceRingsPerSecond:encode(income[i]),wheelSlotsPerSecond:encode(slotDemand),observed};
  });
  requireThat(sumLive.compareTo(live)===0,'Live population identity failed');
  return {...common,requiredWalkersPerSecond:encode(totalRate),requiredSlotsPerSecond:encode(slots),
    unconstrainedRingsPerSecond:encode(sumIncome),stations:rows};
}
const arg=process.argv[2];
if(arg==='--targets'){
  console.log('city,level,global_level,entry_walkers,peak_walkers,economy_city_price_multiplier');
  for(let c=1;c<=crowdBalance.peakCity+1;c++)for(let l=1;l<=levels.length;l++){
    const {peak,price}=target(c,l);
    console.log([c,l,(c-1)*levels.length+l,'0',encode(peak),encode(price)].join(','));
  }
}else if(arg){
  console.log(JSON.stringify(solve(JSON.parse(readFileSync(arg,'utf8'))),null,2));
}else{
  throw new Error('Pass --targets or the path to a snapshot JSON. See crowd-balance-strategy.md.');
}
