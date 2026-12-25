import { playSound } from './GameSound';
import type { HudCue } from '../vfx/HudEffects';

const sparkling: readonly HudCue[] = ['confetti', 'manager-level-up-gold', 'upgrade-general', 'activation-2x', 'max-upgrade', 'combo', 'hundred-combo'];

/** Called when a visible effect is spawned, once per animation rather than once per frame. */
export function playHudEffectAccent(id: HudCue) {
  if (id === 'slot-reveal' || id === 'slot-unlock') playSound('slotReveal');
  else if (id === 'slot-ready') playSound('slotReady');
  else if (id === 'confetti') playSound('upgrade');
  if (sparkling.includes(id)) playSound('confetti');
}
