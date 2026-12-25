import { visitorColors } from '#rules/arrivals/Visitors';

/** Station art and HUD colours. The subway shares the ordinary walker colour. */
export const stationColors: readonly number[] = [
  visitorColors[0], // the ordinary dark walker
  0x966744, // Bus Stop — chestnut
  0x24bca6, // Ferry Slip — turquoise
  0x2455ab, // Shinkansen — deep blue
  0xf2bc38, // Rooftop Helipad — landing yellow
  0xdd83b0, // Twin-Prop Apron — rose pink
  0x8249ae, // Jumbo Jet Stand — violet
  0xc93945, // Ambulance Bay — emergency red
  0x777852, // Local Train — olive
  0x93979c, // Zeppelin Dock — brushed aluminum
  0xf5efdd, // Stage 0 — canvas ivory
];

export const busPalette = {
  ivory: 0xf2e9dc,
  trim: stationColors[1],
  metal: 0x8e9290,
  tire: 0x726e68,
};
