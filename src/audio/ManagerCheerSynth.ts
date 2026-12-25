import { cueMix } from './CueMix';
import { drawPitchStroke, newDrawnVoice, type Vowel } from './VoiceDrawing';
import { VoiceSynth } from './VoiceSynth';

function phrase(id: number, name: string, durationMs: number, startVowel: Vowel, endVowel: Vowel,
  points: readonly (readonly [number, number])[]) {
  const voice = newDrawnVoice(id);
  Object.assign(voice, { name, durationMs, startVowel, endVowel, transition: .43,
    formant: .92, roughness: .06, randomizer: .25 });
  for (let i = 1; i < points.length; i++)
    drawPitchStroke(voice.pitch, points[i - 1][0], points[i - 1][1], points[i][0], points[i][1]);
  return voice;
}

// Character celebrations have their own prototypes; the player's crowd voice library stays untouched.
const phrases = [
  phrase(1, 'Woo-ee!', 490, 'u', 'i', [[0, 225], [.12, 265], [.42, 350], [.70, 375], [1, 280]]),
  phrase(2, 'Yay!', 430, 'e', 'i', [[0, 245], [.15, 310], [.42, 390], [.72, 350], [1, 275]]),
  phrase(3, 'Oh-ah!', 460, 'o', 'a', [[0, 215], [.2, 290], [.42, 265], [.65, 355], [1, 270]]),
];

export class ManagerCheerSynth {
  private readonly voice: VoiceSynth;
  constructor(context: AudioContext, output: GainNode) { this.voice = new VoiceSynth(context, output); }

  play(character: string, signal?: AbortSignal) {
    const mix = cueMix.managerCheer;
    let identity = 0;
    for (let i = 0; i < character.length; i++) identity = (Math.imul(identity, 31) + character.charCodeAt(i)) >>> 0;
    const prototype = phrases[Math.floor(Math.random() * phrases.length)];
    return this.voice.play('cheer', true, 0, signal, prototype, true, {
      gain: .075 * mix.gain, semitones: mix.semitones + ((identity % 9) - 4) * .65,
    });
  }

  stop() { this.voice.stop(); }
}
