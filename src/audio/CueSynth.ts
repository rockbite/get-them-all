import type { SynthTone } from './CueCatalog';

/** Keep the envelope after any filter so disconnecting a source cannot cut a ringing filter tail. */
export function connectCueVoice(source: AudioScheduledSourceNode, level: GainNode, output: AudioNode, filter?: BiquadFilterNode) {
  level.gain.value = 0;
  if (filter) { source.connect(filter); filter.connect(level); }
  else source.connect(level);
  level.connect(output);
}

/** Hold the actual interpolated level, then reach digital silence before stopping the source. */
export function stopCueVoice(source: AudioScheduledSourceNode, level: GainNode, now: number) {
  level.gain.cancelAndHoldAtTime(now);
  level.gain.linearRampToValueAtTime(0, now + .012);
  source.stop(now + .018);
}

/** Schedule a bounded one-shot with a short attack and a zero-valued release.
 * A shared pitch factor moves the entire cue, preserving its internal intervals. */
export function scheduleCueTone(source: OscillatorNode | AudioBufferSourceNode, level: GainNode, now: number,
  tone: SynthTone, gain: number, pitch: number, filter?: BiquadFilterNode,
  timbre?: { wave?: PeriodicWave; noiseOffset?: number }) {
  // Graph creation can straddle an audio quantum. Never begin halfway through an attack in the past.
  const start = Math.max(now + tone.delayMs / 1000, source.context.currentTime + .004);
  const attack = start + (tone.attackMs === undefined ? (tone.noise ? .012 : .003) : tone.attackMs / 1000);
  const hold = attack + (tone.holdMs ?? 0) / 1000, decay = hold + tone.decayMs / 1000;
  const end = decay + (tone.noise ? .012 : .008);
  const peak = tone.gain * gain;
  if (filter) {
    filter.type = 'bandpass'; filter.Q.value = .7;
    filter.frequency.setValueAtTime(Math.min(filter.context.sampleRate * .45, tone.fromHz * pitch), start);
    filter.frequency.exponentialRampToValueAtTime(Math.min(filter.context.sampleRate * .45, tone.toHz * pitch), decay);
  } else {
    const oscillator = source as OscillatorNode;
    if (timbre?.wave) oscillator.setPeriodicWave(timbre.wave);
    else oscillator.type = tone.waveform;
    oscillator.frequency.setValueAtTime(tone.fromHz * pitch, start);
    oscillator.frequency.exponentialRampToValueAtTime(tone.toHz * pitch, decay);
  }
  level.gain.setValueAtTime(0, start);
  level.gain.linearRampToValueAtTime(peak, attack);
  if (hold > attack) level.gain.setValueAtTime(peak, hold);
  if (tone.linearRelease) level.gain.linearRampToValueAtTime(0, decay);
  else if (peak > 0) level.gain.exponentialRampToValueAtTime(Math.min(.0001, peak * .001), decay);
  level.gain.linearRampToValueAtTime(0, end);
  if (timbre?.noiseOffset !== undefined) (source as AudioBufferSourceNode).start(start, timbre.noiseOffset);
  else source.start(start);
  source.stop(end + .005);
  return start;
}
