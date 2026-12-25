import outfits from '../../ui/managers/area-51.json';
import type { CastMember, SkinDoc } from './types';

const cast = new Map(Object.entries(outfits.cast));

// Keep the catalog member as the translation key and a fallback for older clients.
export function eventCastMember(skin: SkinDoc, member: CastMember): CastMember {
  const overrides = skin.behaviorConfig?.castArt;
  const art = cast.get(member.art);
  if (!art || !overrides || typeof overrides !== 'object') return member;
  return (overrides as Record<string, unknown>)[member.art] === art
    ? { ...member, art, sourceArt: member.art }
    : member;
}

export function decoyGuide(skin: SkinDoc) {
  const key = skin.behaviorConfig?.decoyGuide;
  if (typeof key !== 'string') return;
  const guide = skin.cast.globals.find((member) => member.art === key);
  return guide && eventCastMember(skin, guide);
}
