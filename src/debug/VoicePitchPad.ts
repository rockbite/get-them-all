import { Container, Rectangle } from 'pixi.js';
import { drawPitchStroke, heightAtPitch, pitchAtHeight, pitchSamples, type DrawnVoice } from '../audio/VoiceDrawing';
import type { HudKit } from '../ui/HudKit';
import { terminal } from './ConsoleButton';
import { trackConsoleDrag } from './ConsoleDrag';

/** Retained atlas sprites draw the grid and 64 curve segments; no runtime vector graphics. */
export class VoicePitchPad {
  readonly root = new Container();
  private readonly pad = this.root.addChild(new Container({ label: 'Draw pitch over time', eventMode: 'static', cursor: 'crosshair', interactiveChildren: false }));
  private readonly background;
  private readonly lines;
  private readonly grid;
  private readonly pitchLabels;
  private readonly end;
  private readonly readout;
  private readonly playhead;
  private width = 1;
  private readonly height = 140;
  private detach = () => {};

  constructor(kit: HudKit, parent: Container, private readonly read: () => DrawnVoice,
    changed: () => void, preview: () => void) {
    parent.addChild(this.root);
    this.background = kit.rule(this.pad, 0, 0, 1, this.height, 0x172226);
    const pitches = [1200, 600, 300, 150, 60];
    this.grid = pitches.map(hz => kit.rule(this.pad, 0, heightAtPitch(hz) * this.height, 1, 1, terminal.surface));
    this.pitchLabels = pitches.map(hz => ({ hz,
      label: kit.label(this.root, String(hz), 28, heightAtPitch(hz) * this.height, 9, terminal.muted, false, 1) }));
    this.lines = Array.from({ length: pitchSamples - 1 }, () => {
      const line = kit.rule(this.pad, 0, 0, 1, 2, terminal.accent); line.anchor.set(0, .5); return line;
    });
    this.playhead = kit.rule(this.pad, 0, 0, 1, this.height, terminal.text); this.playhead.visible = false;
    kit.label(this.root, '0 ms', 34, this.height + 13, 10, terminal.muted);
    this.end = kit.label(this.root, '', 0, this.height + 13, 10, terminal.muted, false, 1);
    this.readout = kit.label(this.root, 'Draw pitch / time', 0, this.height + 13, 10, terminal.accent, false, .5);
    this.pad.on('pointerdown', event => {
      if (event.button !== 0 || !event.isPrimary) return;
      this.cancelDrag();
      let time = event.getLocalPosition(this.pad).x / this.width;
      let hz = pitchAtHeight(event.getLocalPosition(this.pad).y / this.height);
      this.detach = trackConsoleDrag(event, e => {
        const point = e.getLocalPosition(this.pad), nextTime = Math.max(0, Math.min(1, point.x / this.width));
        const nextHz = pitchAtHeight(point.y / this.height);
        drawPitchStroke(read().pitch, time, hz, nextTime, nextHz);
        time = nextTime; hz = nextHz; changed(); this.refresh();
        this.readout.text = Math.round(time * read().durationMs) + ' ms / ' + Math.round(hz * 2 ** (read().pitchSemitones / 12)) + ' Hz';
      }, preview, this.pad);
    });
    this.root.once('destroyed', () => this.cancelDrag());
  }

  cancelDrag() { this.detach(); this.detach = () => {}; }
  setPlayhead(time?: number) { this.playhead.visible = time !== undefined; this.playhead.x = Math.max(0, Math.min(1, time ?? 0)) * this.width; }

  refresh() {
    const voice = this.read(), pitch = voice.pitch, scale = 2 ** (voice.pitchSemitones / 12);
    for (const { hz, label } of this.pitchLabels) label.text = String(Math.round(hz * scale));
    this.readout.text = 'Draw pitch / time';
    for (let i = 0; i < this.lines.length; i++) {
      const x = i / (pitch.length - 1) * this.width, y = heightAtPitch(pitch[i]) * this.height;
      const dx = this.width / (pitch.length - 1), dy = heightAtPitch(pitch[i + 1]) * this.height - y;
      const line = this.lines[i]; line.position.set(x, y); line.setSize(Math.hypot(dx, dy) + .5, 2); line.rotation = Math.atan2(dy, dx);
    }
    this.end.text = this.read().durationMs + ' ms';
  }

  layout(width: number, y: number) {
    this.cancelDrag(); this.root.y = y; this.width = width - 39;
    this.pad.position.set(34, 0); this.pad.hitArea = new Rectangle(0, 0, this.width, this.height);
    this.background.width = this.width;
    for (const line of this.grid) line.width = this.width;
    this.end.x = width - 5; this.readout.x = 34 + this.width / 2;
    this.refresh();
  }
}
