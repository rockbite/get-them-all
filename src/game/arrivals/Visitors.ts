import { t } from '../../localization';

// Stable ordinals are used by the guest stamp book and the instanced palette.
export enum Visitor { Walker, Cat, Fox, Wolf, Rider, Robot, Idol, Fan, Guide, Tourist, DrumMajor, Marcher }
export const visitorNames = ['Walk-in', 'Cat', 'Fox', 'Wolf', 'Rider', 'Robot', 'Idol', 'Fan', 'Guide', 'Tourist', 'Drum major', 'Marcher'];
export const visitorColors = [0x424242, 0xca8260, 0xdb7733, 0x737c90, 0x537d77, 0x718588,
  0xb76574, 0xc38894, 0x518c89, 0x91a275, 0x925548, 0xb17c51];
export const guestParties = [
  { level: 1, leader: Visitor.Cat, icon: 'ears', name: 'Animal friends', get detail() { return t('Four friends in ear hats. Each is worth 10 extra rings.'); } },
  { level: 2, leader: Visitor.Rider, icon: 'skate', name: 'Rider', get detail() { return t('Get the skater through in 10 seconds for a bonus worth 20 walkers.'); } },
  { level: 3, leader: Visitor.Robot, icon: 'robot', name: 'Robot', detail: 'Admission powers up the door for 30 seconds.' },
  { level: 4, leader: Visitor.Idol, icon: 'idol', name: 'Idol & fans', get detail() { return t('An idol draws a crowd. Each fan is worth 3× as much as a regular walker.'); } },
  { level: 6, leader: Visitor.Guide, icon: 'guide', name: 'Tour group', get detail() { return t('A guide brings 30 tourists and a bonus worth 40 walkers.'); } },
  { level: 9, leader: Visitor.DrumMajor, icon: 'drum', name: 'Parade', get detail() { return t('36 marchers. Their leader raises walker value for 60 seconds.'); } },
] as const;
export const partyMembers = [
  [Visitor.Cat, Visitor.Fox, Visitor.Wolf], [Visitor.Rider], [Visitor.Robot],
  [Visitor.Idol, Visitor.Fan], [Visitor.Guide, Visitor.Tourist], [Visitor.DrumMajor, Visitor.Marcher],
];
export const isFriend = (kind: Visitor) => kind >= Visitor.Cat && kind <= Visitor.Wolf;

export function partyIndex(kind: Visitor) {
  if (kind <= Visitor.Wolf) return 0;
  if (kind <= Visitor.Robot) return kind - Visitor.Rider + 1;
  if (kind <= Visitor.Fan) return 3;
  return kind <= Visitor.Tourist ? 4 : 5;
}
