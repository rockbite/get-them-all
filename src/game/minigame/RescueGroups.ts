/** Who a survivor is. A group leaves through its own exit when the level has one, otherwise through the main exit. */
export const rescueGroups = {
  survivor: undefined,
  orange: 0xf58a1f,
  purple: 0x9a5be0,
  yellow: 0xf2c521,
  /** Red-hat people: a normal body, a red hat and a reward that shrinks with time. */
  vip: 0xe0322f,
} as const satisfies Record<string, number | undefined>;

export type RescueGroup = keyof typeof rescueGroups;
export const rescueGroupNames = Object.keys(rescueGroups) as RescueGroup[];
/** Body colours in crowd order; VIPs are told apart by their hats and arrive in ordinary clothes. */
export const rescueBodyColors = rescueGroupNames.flatMap(name => {
  const color = rescueGroups[name];
  return color === undefined || name === 'vip' ? [] : [{ name, color }];
});
