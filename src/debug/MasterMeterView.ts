import { Container } from 'pixi.js';
import { monitorMasterAudio, readMasterMeters } from '../audio/GameSound';
import type { HudKit } from '../ui/HudKit';
import { terminal } from './ConsoleButton';

const textDb = (value: number) => Number.isFinite(value) ? value.toFixed(1) : '-inf';
const fraction = (value: number) => Math.max(0, Math.min(1, (value + 60) / 60));

/** Audio-thread peaks and stereo RMS; UI polling only paints cached readings at 20 Hz. */
export class MasterMeterView {
  readonly root = new Container({ label: 'Master audio meter', eventMode: 'none' });
  readonly height = 144;
  private readonly rows;
  private readonly gainReduction;
  private readonly clips;
  private readonly state;
  private width = 1;
  private active = false;
  private next = 0;

  constructor(kit: HudKit, parent: Container) {
    parent.addChild(this.root);
    this.rows = ['PRE', 'OUT'].map((title, i) => {
      const label = kit.label(this.root, title, 0, i * 37 + 7, 11, terminal.text);
      const rail = kit.rule(this.root, 0, i * 37 + 21, 1, 9, terminal.surface);
      const fill = kit.rule(this.root, 0, i * 37 + 21, 1, 9, 0x79d49a);
      const hold = kit.rule(this.root, 0, i * 37 + 19, 2, 13, terminal.accent);
      return { title, label, rail, fill, hold };
    });
    this.gainReduction = kit.label(this.root, '', 0, 84, 11, terminal.accent);
    this.clips = kit.label(this.root, '', 0, 102, 10, terminal.muted);
    this.state = kit.label(this.root, 'Sample peak / stereo RMS (50 ms)', 0, 123, 10, terminal.muted);
  }
  setActive(active: boolean) {
    if (this.active === active) return;
    this.active = active; this.next = 0; monitorMasterAudio(active);
  }
  layout(width: number) {
    this.width = width;
    for (const row of this.rows) row.rail.width = width;
    this.state.style.wordWrap = true; this.state.style.wordWrapWidth = width;
  }
  frame(now: number) {
    if (!this.active || now < this.next) return;
    this.next = now + 50;
    const m = readMasterMeters();
    if (!m?.ready) {
      this.state.text = m?.error || (m ? 'Loading master audio...' : 'Audio unavailable.');
      this.state.tint = m?.error ? terminal.error : terminal.muted;
      return;
    }
    for (let i = 0; i < this.rows.length; i++) {
      const row = this.rows[i], peak = i ? m.outputPeakDb : m.inputPeakDb;
      const rms = i ? m.outputRmsDb : m.inputRmsDb, hold = i ? m.outputHoldDb : m.inputHoldDb;
      row.label.text = row.title + '  Peak ' + textDb(peak) + '  RMS ' + textDb(rms) + '  Hold ' + textDb(hold) + ' dBFS';
      row.fill.width = Math.max(.01, fraction(peak) * this.width);
      row.fill.tint = peak >= 0 ? 0xf57e70 : peak > -6 ? 0xffc76d : 0x79d49a;
      row.hold.x = Math.max(0, fraction(hold) * this.width - 2);
      row.hold.visible = Number.isFinite(hold);
    }
    this.gainReduction.text = 'Gain reduction ' + m.reductionDb.toFixed(1) + ' dB';
    this.clips.text = 'Pre overs ' + m.inputOvers + '   Ceiling guards ' + m.guards;
    this.clips.tint = m.inputOvers || m.guards ? terminal.accent : terminal.muted;
    this.state.text = 'Sample peak / stereo RMS (50 ms); 5 ms lookahead'; this.state.tint = terminal.muted;
  }
}
