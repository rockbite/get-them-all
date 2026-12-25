/** Scene settings specify the complete angular width of either opening, in radians. */
export function halfOpening(openingRadians: number) {
  return Math.max(.03, Math.min(1.5, openingRadians * .5));
}
