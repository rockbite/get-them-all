import portraits from '../../ui/managers/portraits.json';

export const selectableAvatars = ['rail-conductor', 'medic', 'pilot', 'ferry-captain', 'astronaut', 'construction'] as const;
export const portraitIds = portraits.ids;
export interface PublicProfile { name: string; avatar: string; introduced: boolean; country?: string }
export const validName = (name: string) => typeof name === 'string' && /^[A-Za-z0-9 _-]{1,20}$/.test(name) && !!name.trim();

const adjectives =
  'Brave Calm Swift Steady Lucky Quiet Bold Bright Clever Eager Gentle Jolly Keen Mighty Nimble Patient Quick Sunny Tidy Witty'.split(
    ' '
  );
const animals =
  'Otter Heron Badger Falcon Lynx Marmot Osprey Panda Raven Stoat Tapir Walrus Yak Zebra Beaver Coyote Dingo Egret Ferret Gecko'.split(
    ' '
  );

export function defaultProfile(installation: string): PublicProfile {
  let hash = 2166136261;
  for (const char of installation) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
  const seed = hash >>> 0;
  const name = adjectives[Math.floor(seed / animals.length) % adjectives.length] + ' ' + animals[seed % animals.length];
  return { name, avatar: selectableAvatars[Math.floor(seed / 400) % selectableAvatars.length], introduced: false };
}
