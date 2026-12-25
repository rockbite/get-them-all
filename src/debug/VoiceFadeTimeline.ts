import { Container, Rectangle } from 'pixi.js';
import type { DrawnVoice } from '../audio/VoiceDrawing';
import { moveVoiceFade, voiceEnvelopeAt, voiceEnvelopePoints } from '../audio/VoiceEnvelope';
import type { HudKit } from '../ui/HudKit';
import { terminal } from './ConsoleButton';
import { trackConsoleDrag } from './ConsoleDrag';

const inColor = 0x8ce0bd, outColor = 0x8dd9ff;

/** Two retained sprite handles and a sampled volume envelope, on the same time axis as the voice. */
export class VoiceFadeTimeline {
  readonly root = new Container();
  private readonly track = this.root.addChild(new Container({ label: 'Drag voice fade-in and fade-out',
    eventMode: 'static', cursor: 'ew-resize', interactiveChildren: false }));
  private readonly bars;
  private readonly handles;
  private readonly endLabel;
  private readonly caption;
  private readonly background;
  private width = 1;
  private detach = () => {};

  constructor(kit: HudKit, parent: Container, private readonly read: () => DrawnVoice, changed: () => void, preview: () => void) {
    parent.addChild(this.root);
    kit.label(this.root, 'Fade in', 0, 4, 11, inColor);
    this.endLabel = kit.label(this.root, 'Fade out', 0, 4, 11, outColor, false, 1);
    this.background = kit.rule(this.track, 0, 0, 1, 22, terminal.surface);
    this.bars = Array.from({ length: 96 }, () => kit.rule(this.track, 0, 0, 1, 1, inColor));
    this.handles = [inColor, outColor].map(color => kit.rule(this.track, 0, -6, 4, 34, color));
    this.caption = kit.label(this.root, '', 0, 59, 10, terminal.muted, false, .5);
    this.track.on('pointerdown', event => {
      if (event.button !== 0 || !event.isPrimary) return;
      this.cancelDrag();
      const voice = read(), at = event.getLocalPosition(this.track).x / this.width;
      const left = Math.abs(at - voice.fadeIn), right = Math.abs(at - (1 - voice.fadeOut));
      const handle = left === right ? (at < voice.fadeIn ? 'in' : 'out') : left < right ? 'in' : 'out';
      this.detach = trackConsoleDrag(event, e => {
        moveVoiceFade(read(), handle, Math.round(e.getLocalPosition(this.track).x / this.width * 1000) / 1000);
        changed(); this.refresh();
      }, preview);
    });
    this.root.once('destroyed', () => this.cancelDrag());
  }

  cancelDrag() { this.detach(); this.detach = () => {}; }

  refresh() {
    const voice = this.read(), points = voiceEnvelopePoints(voice);
    this.bars.forEach((bar, i) => {
      const time = (i + .5) / this.bars.length, level = voiceEnvelopeAt(time, points);
      bar.height = Math.max(1, level * 22); bar.y = 22 - bar.height;
      bar.tint = time <= voice.fadeIn ? inColor : time >= 1 - voice.fadeOut ? outColor : terminal.text;
      bar.alpha = .4 + .6 * level;
    });
    this.handles[0].x = voice.fadeIn * this.width - 2;
    this.handles[1].x = (1 - voice.fadeOut) * this.width - 2;
    const value = (fade: number) => Math.round(fade * voice.durationMs) + ' ms (' + Math.round(fade * 100) + '%)';
    this.caption.text = 'In: ' + value(voice.fadeIn) + ' / Out: ' + value(voice.fadeOut);
  }

  layout(width: number, y: number) {
    this.cancelDrag(); this.root.y = y; this.width = width - 5;
    this.endLabel.x = this.width; this.caption.x = this.width / 2;
    this.track.y = 22; this.track.hitArea = new Rectangle(0, -8, this.width, 38);
    this.background.width = this.width;
    this.bars.forEach((bar, i) => { bar.x = i * this.width / this.bars.length; bar.width = this.width / this.bars.length + .5; });
    this.refresh();
  }
}
