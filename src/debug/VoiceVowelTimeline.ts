import { Container, Rectangle } from 'pixi.js';
import { vowelBlendAt, vowelIds, type DrawnVoice, type Vowel } from '../audio/VoiceDrawing';
import type { HudKit } from '../ui/HudKit';
import { ConsoleButton, terminal } from './ConsoleButton';
import { trackConsoleDrag } from './ConsoleDrag';

const colors: Record<Vowel, number> = { a: 0xff9680, e: 0xffd280, i: 0x8dd9ff, o: 0xc0a0ff, u: 0x8ce0bd };
function blendColor(a: number, b: number, t: number) {
  let result = 0;
  for (const shift of [16, 8, 0]) result |= Math.round(((a >> shift) & 255) * (1 - t) + ((b >> shift) & 255) * t) << shift;
  return result;
}

export class VoiceVowelTimeline {
  readonly root = new Container();
  readonly buttons: ConsoleButton[];
  private readonly track = this.root.addChild(new Container({ label: 'Vowel crossover time', eventMode: 'static', cursor: 'ew-resize', interactiveChildren: false }));
  private readonly bars;
  private readonly handle;
  private readonly caption;
  private width = 1;
  private detach = () => {};

  constructor(kit: HudKit, parent: Container, private readonly read: () => DrawnVoice, changed: () => void, preview: () => void) {
    parent.addChild(this.root);
    this.buttons = (['startVowel', 'endVowel'] as const).map(key => new ConsoleButton(kit, this.root, '', () => {
      const voice = read(); voice[key] = vowelIds[(vowelIds.indexOf(voice[key]) + 1) % vowelIds.length];
      changed(); this.refresh(); preview();
    }));
    this.bars = Array.from({ length: 48 }, () => kit.rule(this.track, 0, 0, 1, 14, 0xffffff));
    this.handle = kit.rule(this.track, 0, -6, 5, 26, terminal.text);
    this.caption = kit.label(this.root, '', 0, 72, 10, terminal.muted, false, .5);
    this.track.on('pointerdown', event => {
      if (event.button !== 0 || !event.isPrimary) return;
      this.cancelDrag();
      this.detach = trackConsoleDrag(event, e => {
        read().transition = Math.max(.05, Math.min(.95, Math.round(e.getLocalPosition(this.track).x / this.width * 100) / 100));
        changed(); this.refresh();
      }, preview);
    });
    this.root.once('destroyed', () => this.cancelDrag());
  }

  cancelDrag() { this.detach(); this.detach = () => {}; }

  refresh() {
    const voice = this.read();
    this.buttons[0].label.text = 'Start: ' + voice.startVowel.toUpperCase();
    this.buttons[1].label.text = 'End: ' + voice.endVowel.toUpperCase();
    this.bars.forEach((bar, i) => { bar.tint = blendColor(colors[voice.startVowel], colors[voice.endVowel], vowelBlendAt(i / (this.bars.length - 1), voice.transition)); });
    this.handle.x = voice.transition * this.width - 2;
    this.caption.text = 'Drag crossover: ' + Math.round(voice.transition * voice.durationMs) + ' ms (' + Math.round(voice.transition * 100) + '%) / '
      + voice.startVowel.toUpperCase() + ' to ' + voice.endVowel.toUpperCase();
  }

  layout(width: number, y: number) {
    this.cancelDrag(); this.root.y = y; this.width = width - 5;
    this.buttons.forEach((button, i) => button.place(i * width / 2, 0, width / 2 - 5, 28));
    this.track.position.set(0, 43); this.track.hitArea = new Rectangle(0, -10, this.width, 34);
    this.bars.forEach((bar, i) => { bar.x = i * this.width / this.bars.length; bar.width = this.width / this.bars.length + .5; });
    this.caption.x = this.width / 2; this.refresh();
  }
}
