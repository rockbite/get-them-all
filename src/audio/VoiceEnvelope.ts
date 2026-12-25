import type { DrawnVoice } from './VoiceDrawing';

/** Move a handle without crossing the other fade. Positions run left to right. */
export function moveVoiceFade(voice: DrawnVoice, handle: 'in' | 'out', position: number) {
  const at = Math.max(0, Math.min(1, position));
  if (handle === 'in') voice.fadeIn = Math.min(at, 1 - voice.fadeOut);
  else voice.fadeOut = 1 - Math.max(at, voice.fadeIn);
}

/** Relative time and gain, shared by the visual envelope and the synth scheduler. */
export function voiceEnvelopePoints(voice: DrawnVoice, duration = voice.durationMs / 1000): [number, number][] {
  // Even zero-length fades get a short click guard; extreme handles still form a valid triangle.
  const edge = Math.min(.5, .003 / duration);
  const attack = Math.max(edge, Math.min(1 - edge, voice.fadeIn));
  const release = Math.max(attack, Math.min(1 - edge, 1 - voice.fadeOut));
  const points: [number, number][] = [[0, 0], [attack, 1]];
  if (release > attack) {
    const depth = Math.min(1, (release - attack) / .74);
    points.push([attack + (release - attack) * (34 / 74), 1 - .2 * depth], [release, 1 - .35 * depth]);
  }
  points.push([1, 0]);
  return points;
}

export function voiceEnvelopeAt(time: number, points: readonly [number, number][]) {
  if (time <= 0 || time >= 1) return 0;
  for (let i = 1; i < points.length; i++) {
    const [end, level] = points[i], [start, previous] = points[i - 1];
    if (time <= end) return previous + (level - previous) * (time - start) / (end - start);
  }
  return 0;
}
