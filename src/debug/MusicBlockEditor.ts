import { Container } from 'pixi.js';
import { moveMusicBlock, musicBlock, musicBlockIds, musicBlockSteps, musicTracks, type MusicBlockId, type MusicTrack } from '../audio/MusicBlocks';
import { musicMix } from '../audio/MusicMix';
import { monsterBlock, monsterIntroStep, monsterMusicMix, monsterMusicStep } from '../audio/MonsterScore';
import { musicStep } from '../audio/MusicScore';
import type { HudKit } from '../ui/HudKit';
import { ConsoleButton, terminal } from './ConsoleButton';

/** A compact five-track inspector and song order editor. Controls stay silent. */
export class MusicBlockEditor {
  readonly root = new Container();
  readonly buttons: ConsoleButton[];
  private selected: MusicBlockId = musicMix.order[0];
  monster?: 'intro' | 'gameplay';
  private readonly introMutes: MusicTrack[] = [];
  get settings() { return this.monster ? monsterMusicMix : musicMix; }
  get muted() { return this.monster === 'intro' ? this.introMutes : this.settings.mutedTracks[this.selected]; }
  private soloTrack?: MusicTrack;
  private readonly selection: ConsoleButton[];
  private readonly moves: ConsoleButton[];
  private readonly name;
  private readonly patch;
  private readonly lanes;

  constructor(kit: HudKit, parent: Container, private readonly changed: () => void, private readonly audition: () => void) {
    parent.addChild(this.root);
    this.selection = musicBlockIds.map((_, position) => new ConsoleButton(kit, this.root, '', () => {
      this.selected = this.settings.order[position];
      if (this.monster) this.monster = 'gameplay'; this.refresh(); audition();
    }));
    this.name = kit.label(this.root, '', 0, 44, 14, terminal.accent);
    this.patch = kit.label(this.root, '', 0, 64, 10, terminal.muted);
    this.moves = [
      new ConsoleButton(kit, this.root, '< Move earlier', () => this.monster === 'intro' ? this.selectMonster('gameplay') : this.move(-1)),
      new ConsoleButton(kit, this.root, 'Move later >', () => this.move(1)),
    ];
    kit.label(this.root, 'Tracks / two-bar pattern', 0, 123, 10, terminal.muted);
    this.lanes = musicTracks.map(track => {
      const row = this.root.addChild(new Container());
      const label = kit.label(row, track === 'counter' ? 'Counter' : track[0].toUpperCase() + track.slice(1), 0, 13, 11, terminal.text);
      const cells = Array.from({ length: 32 }, () => kit.rule(row, 0, 7, 1, 12, terminal.surface));
      const mute = new ConsoleButton(kit, row, 'M', () => {
        const muted = this.muted, index = muted.indexOf(track);
        if (index === -1) muted.push(track); else muted.splice(index, 1);
        if (this.monster !== 'intro') changed();
        this.refresh(); audition();
      });
      const solo = new ConsoleButton(kit, row, 'S', () => {
        this.soloTrack = this.soloTrack === track ? undefined : track;
        this.refresh(); audition();
      });
      mute.root.label = 'Mute ' + track; solo.root.label = 'Solo ' + track;
      return { row, label, cells, mute, solo, track };
    });
    this.buttons = [...this.selection, ...this.moves, ...this.lanes.flatMap(lane => [lane.mute, lane.solo])];
    this.refresh();
  }

  get blockId() { return this.selected; }
  get solo() { return this.soloTrack; }

  select(direction: -1 | 1) {
    if (this.monster === 'intro') { this.selectMonster('gameplay'); return; }
    const order = this.settings.order;
    this.selected = order[(order.indexOf(this.selected) + direction + order.length) % order.length];
    this.refresh(); this.audition();
  }

  private selectMonster(part: 'intro' | 'gameplay') {
    this.monster = part;
    this.refresh();
    this.audition();
  }

  clearSolo() { this.soloTrack = undefined; this.refresh(); }

  private move(direction: -1 | 1) {
    if (!moveMusicBlock(this.settings.order, this.selected, direction)) return;
    this.changed(); this.refresh(); this.audition();
  }

  refresh() {
    const position = this.settings.order.indexOf(this.selected);
    const block = this.monster ? monsterBlock(this.selected) : musicBlock(this.selected);
    this.name.text = this.monster === 'intro' ? 'Godzilla / Cinematic intro' : (position + 1) + '/8  ' + block.label;
    this.patch.text = this.monster === 'intro' ? 'Select a numbered block to switch to gameplay' : block.patch + ' / eight-bar block';
    this.moves[0].label.text = this.monster === 'intro' ? 'Gameplay' : '< Move earlier';
    this.moves[1].root.visible = this.monster !== 'intro';
    this.selection.forEach((button, i) => {
      const id = this.settings.order[i];
      button.label.text = String(musicBlockIds.indexOf(id) + 1);
      button.root.label = 'Select ' + (this.monster ? monsterBlock(id) : musicBlock(id)).label;
      button.label.tint = id === this.selected ? terminal.accent : terminal.text;
    });
    const pattern = Array.from({ length: 32 }, (_, step) => this.monster === 'intro' ? monsterIntroStep(step)
      : this.monster === 'gameplay' ? monsterMusicStep(position * musicBlockSteps + step, 1) : musicStep(position * musicBlockSteps + step, 1, musicMix.order));
    for (const lane of this.lanes) {
      const muted = this.muted.includes(lane.track);
      lane.mute.label.tint = muted ? terminal.accent : terminal.muted;
      lane.solo.label.tint = this.soloTrack === lane.track ? terminal.accent : terminal.muted;
      lane.label.alpha = muted || this.soloTrack && this.soloTrack !== lane.track ? .45 : 1;
      lane.cells.forEach((cell, step) => {
        cell.tint = pattern[step].some(note => note.track === lane.track && note.delay === 0) ? terminal.accent : terminal.surface;
        cell.alpha = muted ? .3 : 1;
      });
    }
  }

  layout(width: number) {
    this.selection.forEach((button, i) => button.place(i * width / 8, 0, width / 8 - 4, 28));
    this.moves.forEach((button, i) => button.place(i * width / 2, 84, width / 2 - 5, 27));
    this.lanes.forEach((lane, i) => {
      lane.row.y = 138 + i * 29;
      const cellWidth = (width - 170) / 32;
      lane.cells.forEach((cell, step) => { cell.x = 86 + step * cellWidth; cell.width = Math.max(1, cellWidth - 2); });
      lane.mute.place(width - 78, 0, 35, 26);
      lane.solo.place(width - 38, 0, 35, 26);
    });
    this.refresh();
  }
}
