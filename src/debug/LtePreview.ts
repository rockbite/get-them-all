import { PlayerSave } from '../storage/PlayerSave';
import { playerSaveKey } from '../storage/playerSaveScope';
import floodPeak from './fixtures/flood-peak.json';
import { EventSaveStore } from '../lte/save/EventSaveStore';
import { readEventSave } from '../lte/save/EventSave';
import { localProfile } from '../accounts/PlayerBackup';
import { portraitIds } from '../lte/contract/publicProfile';
import { currentMonsterSkin } from '../lte/content/currentMonsterSkin';
import type { Award } from '../lte/contract/awards';
import type { OccurrenceDescriptor } from '../lte/contract/calendar';
import type { PublishedEntry } from '../lte/content/types';
import { compareScores, parseScore } from '../lte/contract/competition';

const iso = (ms: number) => new Date(ms).toISOString();
const contentRoot = '/__lte/content';
const day = 86400000;

interface PreviewClock { shift(seconds: number): void; end(): void }
let activeClock: PreviewClock | undefined;
export function previewClock() { return activeClock; }

export function floodPlaytestWallet(storage: Storage) {
  const key = playerSaveKey('flood-pump-playtest');
  const save = new PlayerSave(storage,key);
  if (storage.getItem(key) === null) {
    const data = save.load();
    data.gems.setString('57');
    save.write(data);
  }
  return save;
}

/** In-memory player service for the development fixture. Only content bytes leave this transport. */
export function createLtePreviewFetch(screen: string): typeof fetch {
  const began = Date.now(), playerId = 'p-aaaaaaaaaaaaaaaa';
  const parameters = new URLSearchParams(location.search);
  const flood = screen === 'flood-peak' ? floodPeak : undefined;
  const highTide = !!flood && parameters.get('tide') === 'high';
  const balance = flood?.content.balance.id ?? parameters.get('balance') ?? (screen.startsWith('offer') ? 'tpb-b1' : 'tpb-b2');
  const skin = flood?.content.skin.id ?? parameters.get('skin') ?? currentMonsterSkin.id;
  const skinVersion = flood?.content.skin.version ?? Number(parameters.get('skinVersion') ?? (screen === 'godzilla' ? 21 : skin === currentMonsterSkin.id ? currentMonsterSkin.version : 1));
  const variant = balance === 'tpb-b4' ? (skin === 'flash-freeze' ? 7 : 6) :
    ['tpb-b2','tpb-b1','tpb-b3'].indexOf(balance) + (skin === 'flash-freeze' ? 3 : 0);
  // Keep older preview saves pinned to their original balance.
  const id = highTide ? 'occ-981017' : flood?.occurrenceId ?? 'occ-' + (screen === 'godzilla' ? began : 9001 + (screen === 'strike' ? 50000 : 0) + variant + (skinVersion>=6 ? skinVersion*100 : 0) + (balance === 'tpb-b2' && parameters.get('balanceVersion') !== '1' ? 20 : 0));
  const finalRank = parameters.get('rank') === 'none' ? undefined : 2;
  const availability = parameters.get('awards');
  const startsLater = screen === 'upcoming', startsEnded = screen === 'results';
  let offset = 0, forcedEnd: number | undefined;
  const now = () => Date.now() + offset;
  const start = began + (startsEnded ? -4*day : startsLater ? day/3 : -day);
  if (flood) {
    const store = new EventSaveStore(sessionStorage);
    if (!store.load(playerId, id)) {
      const record = structuredClone(flood);
      record.occurrenceId = id;
      if (highTide) Object.assign(record.economy, {
        packageProgress: {started:true,state:{round:1,elapsed:300,lossClock:0,drainLeft:0,drainFrom:0}},
      });
      record.endsAtMs = start + 3 * day;
      record.paidThroughMs = record.economy.runner.savedAtMs = began;
      store.write(readEventSave(record, playerId, id));
    }
  }
  activeClock = {
    shift(seconds) {
      const shifted = now() + seconds * 1000;
      if (!Number.isFinite(new Date(shifted).valueOf()) || shifted < 0 || shifted > 253402300799999)
        throw Error('Choose a clock instant between 1970 and 9999.');
      offset += seconds * 1000;
    },
    end() {
      if (now() <= start) throw Error('The preview occurrence has not started.');
      forcedEnd = Math.min(forcedEnd ?? start + 3*day, now());
    },
  };
  let joined = false, score = '0', acceptedAt: string | null = null;
  const awards: Award[] = [];
  let descriptor: Promise<OccurrenceDescriptor> | undefined;
  async function loadOccurrence(): Promise<OccurrenceDescriptor> {
    const response = await fetch(contentRoot + '/published.json');
    if (!response.ok) throw Error('Preview content ledger unavailable');
    const {entries}: {entries: PublishedEntry[]} = await response.json();
    function ref(kind: PublishedEntry['kind'], name: string, versionNumber = 1) {
      const entry = entries.find(row => row.kind === kind && row.id === name && row.version === versionNumber);
      if (!entry) throw Error('Missing preview content ' + name);
      const {id, version, bytes, sha256} = entry;
      return {id, version, bytes, sha256};
    }
    // An event with its own managers, such as Zombie Outbreak, names its pack: &pack=zombie-outbreak-managers&packVersion=5.
    const pack = flood?.content.rewardPack.id ?? parameters.get('pack');
    const rewardPack = pack ? ref('reward-pack', pack, flood?.content.rewardPack.version ?? Number(parameters.get('packVersion') ?? 1))
      : screen.startsWith('offer') && balance === 'tpb-b1'
      ? await fetch(contentRoot + '/reward-pack/offer-preview-b1/1/ref').then(r => r.json())
      : ref('reward-pack','main-managers-a', balance === 'tpb-genericparty' ? 3 : 1);
    const headingResponse = await fetch(contentRoot + '/skin/' + encodeURIComponent(skin) + '/' + skinVersion + '/ref');
    if (!headingResponse.ok) throw Error('Missing preview skin ' + skin + '@' + skinVersion);
    const { heading, ...skinRef } = await headingResponse.json();
    return {id, revision:1, startsAt:iso(start), endsAt:iso(start+3*day), minClientVersion:null,
      heading, skin:skinRef, balance:ref('balance',balance, flood?.content.balance.version ?? Number(parameters.get('balanceVersion') ?? (balance === 'tpb-b2' ? 2 : 1))), rewardPack};
  }
  function vest(stage: number) {
    if (awards.some(a => a.stage === stage)) return;
    awards.push({id:id+'.'+playerId+'.s'+stage, occurrenceId:id, kind:'stage', stage, rewardPack:'main-managers-a@1',
      items:stage===1?[{kind:'cash',amount:'50'}]:[{kind:'manager-cards',managerId:'marine',count:1}],
      state:'vested',vestedAt:iso(began-day),expiresAt:iso(began+7*day)});
  }
  if (startsEnded || screen === 'stages') vest(1);
  return async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input), location.href);
    const path = url.pathname.slice(url.pathname.indexOf('/v1/'));
    const instant = now(), serverTime = iso(instant);
    if (path === '/v1/players') return Response.json({playerId,secret:'A'.repeat(43),serverTime},{status:201});
    if (path.startsWith('/v1/content/')) return fetch(contentRoot+path.slice('/v1/content'.length));
    const original = await (descriptor ??= loadOccurrence());
    const occurrence = forcedEnd === undefined ? original : {...original, endsAt:iso(forcedEnd), revision:original.revision+1};
    const upcoming = instant < start, ended = instant >= Date.parse(occurrence.endsAt);
    if ((path.endsWith('/join') || path.endsWith('/score')) && (upcoming || ended))
      return Response.json({error:{code:ended?'occurrence_closed':'occurrence_not_started',message:'Outside the preview event window',serverTime}},{status:409});
    const slot = { occurrence, eligibility:parameters.get('state') === 'update' ? {eligible:false,reason:'client_update_required'} : {eligible:true,reason:null}, joined };
    const common = {occurrenceId:id,bucketId:'bucket-preview',serverTime};
    const selfPlace = ended && finalRank ? finalRank : 61;
    const profile = localProfile(sessionStorage, playerId);
    const rank = {place:selfPlace,slot:61,displayName:profile.name,avatar:profile.avatar,avatarSeed:portraitIds.indexOf(profile.avatar),score};
    if (path.endsWith('/sword')) return Response.json({place:selfPlace,senderRanks:3,readyAt:0,targets:[],deliveries:[]});
    if (path === '/v1/calendar') return Response.json({serverTime,refreshAfterSeconds:60,
      active:upcoming||ended?null:slot,next:upcoming?slot:null,previous:ended?{occurrence,finalized:true}:null,
      awards:{outstanding:awards.filter(a=>a.state==='vested').length}});
    if (path === '/v1/awards' && availability === 'offline') throw new TypeError('Preview offline');
    if (path === '/v1/awards') return Response.json({awards,occurrences:{[id]:{skin:occurrence.skin,endsAt:occurrence.endsAt}}});
    if (path === '/v1/account/award-claims') {
      if (availability === 'offline') throw new TypeError('Preview offline');
      const { awardIds } = JSON.parse(String(init?.body));
      for (const award of awards) if (awardIds.includes(award.id)) {
        award.state = 'delivered'; award.deliveredAt = serverTime;
      }
      return Response.json({ saved: true });
    }
    if (path === '/v1/occurrences/'+id+'/join') {
      const created = !joined; joined = true;
      return Response.json({...common,...rank,created,joinedAt:iso(began),endsAt:occurrence.endsAt,bucketSize:61,capacity:200});
    }
    if (path === '/v1/occurrences/'+id+'/score') {
      const next = parseScore(JSON.parse(String(init?.body)).score);
      const increased = compareScores(next,score)>0;
      if (increased) { score=next; acceptedAt=serverTime; }
      if (compareScores(score,'10000')>=0) vest(1);
      return Response.json({...common,result:increased?'accepted':'unchanged',score,scoreAcceptedAt:acceptedAt,
        place:61,bucketSize:61,vestedAwards:awards});
    }
    if (path === '/v1/occurrences/'+id+'/standings') {
      const entries = [...Array.from({length:10},(_,i)=>i+1),58,59,60,61].map(place=>({
        place,slot:place===selfPlace?61:place===61?selfPlace:place,displayName:place===selfPlace?profile.name:'Evacuator '+place,avatarSeed:place===selfPlace?rank.avatarSeed:place,score:place===selfPlace?score:'100000',self:place===selfPlace}));
      return Response.json({...common,phase:ended?'final':'live',revision:1,bucketSize:61,capacity:200,
        endsAt:occurrence.endsAt,self:{...rank,introduced:profile.introduced,scoreAcceptedAt:acceptedAt},entries});
    }
    return Response.json({error:{code:'not_found',message:'Unknown preview endpoint',serverTime}},{status:404});
  };
}
