import { MonsterAudioPanel } from './MonsterAudioPanel';
import type { GameLabel } from '../ui/GameLabel';
import { BitmapFontManager, Cache, Container, type FederatedPointerEvent, Rectangle, TextStyle } from 'pixi.js';
import type { HudKit } from '../ui/HudKit';
import { GameTextField } from '../ui/GameTextField';
import { ConsoleButton, terminal } from './ConsoleButton';
import { SynthPanel } from './SynthPanel';
import { AudioMixerPanel } from './AudioMixerPanel';
import { MusicPanel } from './MusicPanel';
import { VoicePanel } from './VoicePanel';
import { suppressBalloonFans, suppressCrowdVoices, suppressDoorRotation, suppressEventSounds, suppressMusic, suppressVehicles } from '../audio/GameSound';
import { DoorRotationPanel } from './DoorRotationPanel';
import { MasterAudioPanel } from './MasterAudioPanel';
import { AudioToolsPanel, type ConsoleShortcut } from './AudioToolsPanel';
import type { AudioTool } from './AudioCheatCommands';
import { VehiclePanel } from './VehiclePanel';

const designWidth = 390, gutter = 12, gap = 6, rowHeight = 17;
const headerHeight = 42, promptHeight = 50;
const mono = 'Console mono';
type Message = { text: string; lines: string[]; color: number };
type AudioTuner = SynthPanel | AudioMixerPanel | MusicPanel | VoicePanel | DoorRotationPanel | MasterAudioPanel | VehiclePanel | MonsterAudioPanel | AudioToolsPanel;

export class ConsolePanel {
  readonly root = new Container({ label: 'Developer console' });
  private readonly body = this.root.addChild(new Container());
  private readonly background;
  private readonly header;
  private readonly bottomEdge;
  private readonly shortcuts: ConsoleButton[];
  private readonly closeButton;
  private readonly log = this.body.addChild(new Container());
  private readonly logRows: GameLabel[] = [];
  private readonly messages: Message[] = [];
  private readonly logStyle = new TextStyle({ fontFamily: mono, fontSize: 12, wordWrap: true,
    whiteSpace: 'pre', breakWords: true });
  private readonly prompt = this.body.addChild(new Container());
  private readonly inputPlate;
  private readonly entryTarget;
  readonly field: GameTextField;
  private readonly shortcutTabStops: ConsoleButton[];
  private synth?: SynthPanel;
  private mixer?: AudioMixerPanel;
  private music?: MusicPanel;
  private voicePanel?: VoicePanel;
  private rotationPanel?: DoorRotationPanel;
  private masterPanel?: MasterAudioPanel;
  private monsterPanel?: MonsterAudioPanel;
  private vehiclePanel?: VehiclePanel;
  private audioPanel?: AudioToolsPanel;
  private activeTuner?: AudioTuner;
  private tabIndex = -1;
  private width = designWidth;
  private bottom = 0;
  private logTop = 0;
  private openTarget = false;
  private reveal = 0;
  private motionStart = 0;
  private motionFrom = 0;
  private offset = 0;
  private lineCount = 0;
  private visibleRows = 0;
  private top = 0;
  private height = 1;

  constructor(private readonly kit: HudKit, private readonly host: HTMLElement,
    private readonly allShortcuts: ConsoleShortcut[], close: () => void) {
    if (!Cache.has(mono + '-bitmap')) {
      BitmapFontManager.install({ name: mono, style: { fontFamily: ['Menlo', 'Consolas', 'monospace'], fontSize: 28, fill: 'white' },
        chars: BitmapFontManager.ASCII, resolution: 2, padding: 2, skipKerning: true });
    }
    this.root.visible = false;
    this.root.eventMode = 'static';
    this.background = kit.rule(this.body, 0, 0, designWidth, 1, terminal.background);
    this.background.alpha = .96;
    this.body.setChildIndex(this.background, 0);
    this.bottomEdge = kit.rule(this.body, 0, 0, designWidth, 1, 0x526164);
    this.header = kit.rule(this.body, 0, 0, designWidth, headerHeight, terminal.header);
    kit.rule(this.body, gutter, 10, 24, 22, terminal.accent);
    this.monoLabel(this.body, '>_', gutter + 4, 21, 13, terminal.background);
    kit.label(this.body, 'Cheat console', gutter + 33, 21, 16, terminal.text, true);
    this.shortcuts = allShortcuts.filter(s => s.category !== 'audio').map(s => new ConsoleButton(kit, this.body, s.label, s.run,
      terminal.surface, s.label === 'Reset' ? terminal.error : terminal.text));
    this.closeButton = new ConsoleButton(kit, this.body, '×', close, terminal.header, terminal.muted);
    this.closeButton.root.label = 'Close console';
    this.closeButton.label.style.fontSize = 22;

    this.log.eventMode = 'static';
    this.log.cursor = 'default';
    this.log.on('wheel', event => {
      if (!event.deltaY) return;
      this.scroll(Math.sign(event.deltaY) * Math.max(1, Math.round(Math.abs(event.deltaY) / 32)));
    });
    let pointer: number | undefined, lastY = 0;
    this.log.on('pointerdown', e => { pointer = e.pointerId; lastY = e.getLocalPosition(this.log).y; });
    this.log.on('pointermove', e => {
      if (e.pointerId !== pointer) return;
      const steps = Math.trunc((lastY - e.getLocalPosition(this.log).y) / rowHeight);
      if (steps) { this.scroll(steps); lastY -= steps * rowHeight; }
    });
    const release = (e: FederatedPointerEvent) => { if (e.pointerId === pointer) pointer = undefined; };
    this.log.on('pointerup', release).on('pointerupoutside', release).on('pointercancel', release);

    this.inputPlate = kit.rule(this.prompt, gutter, 0, 1, 36, terminal.header);
    this.monoLabel(this.prompt, '>', gutter + 8, 18, 15, terminal.accent);
    this.field = new GameTextField(host, kit, { label: 'Command', placeholder: 'Type a command',
      size: 14, color: terminal.text, muted: terminal.muted, fontFamily: mono });
    this.prompt.addChild(this.field.root);
    this.entryTarget = this.prompt.addChild(new Container({ label: 'Command entry', eventMode: 'static', cursor: 'text' }));
    this.entryTarget.on('pointerdown', () => this.focusEntry());
    this.field.bind(this.entryTarget);
    this.shortcutTabStops = [...this.shortcuts, this.closeButton];
  }

  private get tabStops() { return this.activeTuner ? [...this.activeTuner.buttons, this.closeButton] : this.shortcutTabStops; }

  showAudioTool(tool: AudioTool) {
    if (tool === 'audio') this.showAudio();
    else if (tool === 'wheel') this.showSynth();
    else if (tool === 'mixer') this.showMixer();
    else if (tool === 'music') this.showMusic();
    else if (tool === 'master') this.showMaster();
    else if (tool === 'rotation') this.showRotation();
    else if (tool === 'voices') this.showVoices();
    else if (tool === 'godzilla') {
      this.monsterPanel ??= new MonsterAudioPanel(this.kit, () => this.showAudio());
      this.setTuner(this.monsterPanel);
      void this.monsterPanel.open();
    } else this.showVehicles();
  }

  private showAudio() {
    this.audioPanel ??= new AudioToolsPanel(this.kit, this.allShortcuts.filter(s => s.category === 'audio'), () => this.setTuner());
    this.setTuner(this.audioPanel);
  }

  showSynth() {
    this.synth ??= new SynthPanel(this.kit, () => this.showAudio());
    this.setTuner(this.synth);
  }

  showMixer() {
    this.mixer ??= new AudioMixerPanel(this.kit, () => this.showAudio(), () => this.showMaster());
    this.setTuner(this.mixer);
  }
  showMaster() {
    this.masterPanel ??= new MasterAudioPanel(this.kit, () => this.showMixer());
    this.setTuner(this.masterPanel);
  }

  showMusic() {
    this.music ??= new MusicPanel(this.kit, () => this.showAudio());
    this.setTuner(this.music);
  }

  showVoices() {
    this.voicePanel ??= new VoicePanel(this.kit, this.host, () => this.showAudio());
    this.setTuner(this.voicePanel);
  }

  showRotation() {
    this.rotationPanel ??= new DoorRotationPanel(this.kit, () => this.showAudio());
    this.setTuner(this.rotationPanel);
  }

  private showVehicles() {
    this.vehiclePanel ??= new VehiclePanel(this.kit, () => this.showAudio());
    this.setTuner(this.vehiclePanel);
  }

  private syncAudio() {
    const tuner = this.openTarget ? this.activeTuner : undefined;
    const audition = !!tuner && !(tuner instanceof MasterAudioPanel) && !(tuner instanceof AudioToolsPanel);
    suppressMusic(audition && !(tuner instanceof MusicPanel));
    suppressCrowdVoices(audition); suppressDoorRotation(audition); suppressBalloonFans(audition); suppressVehicles(audition); suppressEventSounds(audition);
  }

  private setTuner(tuner?: AudioTuner) {
    this.mixer?.setActive(false); this.masterPanel?.setActive(false);
    this.synth?.stopSimulation();
    this.music?.followGame();
    this.voicePanel?.stopAudition();
    this.rotationPanel?.stopPreview();
    this.vehiclePanel?.stopPreview(); this.monsterPanel?.stopPreview();
    this.voicePanel?.setActive(false);
    this.tabStops[this.tabIndex]?.focus(false);
    this.tabIndex = -1;
    if (this.activeTuner) {
      this.activeTuner.cancelDrags();
      this.activeTuner.root.visible = false;
    }
    this.activeTuner = tuner;
    this.syncAudio();
    if (tuner) {
      if (!tuner.root.parent) this.body.addChild(tuner.root);
      tuner.root.position.set(gutter, headerHeight + 8);
      tuner.root.visible = true;
      if (tuner instanceof VoicePanel) tuner.setActive(this.openTarget);
      if (tuner instanceof AudioMixerPanel || tuner instanceof MasterAudioPanel) tuner.setActive(this.openTarget);
    }
    for (const shortcut of this.shortcuts) shortcut.root.visible = !tuner;
    this.log.visible = this.prompt.visible = !tuner;
    this.field.input.disabled = !!tuner || !this.open;
    this.field.input.blur();
    this.layout(this.height, this.top, this.bottom, this.width);
    if (!tuner) this.focusEntry();
  }

  private monoLabel(parent: Container, text: string, x: number, y: number, size: number, tint: number) {
    const label = this.kit.label(parent, text, x, y, size, tint);
    label.style.fontFamily = mono;
    return label;
  }

  focusEntry() {
    if (this.activeTuner) return;
    this.tabStops[this.tabIndex]?.focus(false);
    this.tabIndex = -1;
    this.field.focus();
  }

  tab(reverse: boolean) {
    if (this.activeTuner) {
      const stops = this.tabStops;
      stops[this.tabIndex]?.focus(false);
      this.tabIndex = this.tabIndex < 0 ? reverse ? stops.length - 1 : 0
        : (this.tabIndex + (reverse ? -1 : 1) + stops.length) % stops.length;
      stops[this.tabIndex].focus(true);
      return;
    }
    const count = this.tabStops.length + 1;
    const next = (this.tabIndex + 1 + (reverse ? -1 : 1) + count) % count - 1;
    this.tabStops[this.tabIndex]?.focus(false);
    this.tabIndex = next;
    this.tabStops[next]?.focus(true);
    if (next === -1) this.field.focus();
    else this.field.input.blur();
  }

  activateFocused() {
    const stop = this.tabStops[this.tabIndex];
    if (!stop) return false;
    stop.run();
    return true;
  }

  handleTunerKey(key: string, repeat: boolean) {
    return (this.activeTuner instanceof AudioMixerPanel || this.activeTuner instanceof MusicPanel || this.activeTuner instanceof VoicePanel || this.activeTuner instanceof DoorRotationPanel || this.activeTuner instanceof MasterAudioPanel || this.activeTuner instanceof VehiclePanel || this.activeTuner instanceof MonsterAudioPanel)
      && this.activeTuner.handleKey(key, repeat);
  }

  get editingTunerText() { return this.activeTuner instanceof VoicePanel && this.activeTuner.editingText; }
  finishTunerText() { if (this.activeTuner instanceof VoicePanel) this.activeTuner.finishText(); }
  undoTunerEdit(redo: boolean) { return this.activeTuner instanceof VoicePanel && this.activeTuner.undoDrawing(redo); }

  layout(height: number, top: number, bottom: number, cssWidth: number) {
    const width = this.width = Math.min(designWidth, Math.max(260, cssWidth));
    this.height = height;
    this.top = top;
    this.bottom = bottom;
    this.root.hitArea = new Rectangle(0, 0, designWidth, height);
    this.header.width = this.background.width = this.bottomEdge.width = width;
    this.closeButton.place(width - 44, 0, 44, headerHeight);
    if (this.activeTuner) { this.layoutTuner(); return; }

    let x = gutter, y = headerHeight + 8, lineHeight = 0;
    const inner = width - 2 * gutter;
    for (const button of this.shortcuts) {
      const label = button.label;
      label.style.wordWrap = label.style.breakWords = true;
      label.style.wordWrapWidth = inner - 24;
      const w = Math.min(inner, Math.max(51, Math.ceil(label.width) + 24));
      const h = Math.max(34, Math.ceil(label.height) + 12);
      if (x > gutter && x + w > width - gutter) {
        x = gutter; y += lineHeight + gap; lineHeight = 0;
      }
      button.place(x, y, w, h);
      x += w + gap;
      lineHeight = Math.max(lineHeight, h);
    }
    this.logTop = y + lineHeight + 9;
    this.inputPlate.width = inner;
    this.entryTarget.position.set(gutter, 0);
    this.entryTarget.hitArea = new Rectangle(0, 0, inner, 36);
    if (this.logStyle.wordWrapWidth !== inner) {
      this.logStyle.wordWrapWidth = inner;
      this.lineCount = 0;
      for (const message of this.messages) {
        message.lines = this.wrap(message.text);
        this.lineCount += message.lines.length;
      }
      this.offset = this.lineCount;
    }
    this.resizeHistory();
    this.field.place(gutter + 25, 18, inner - 33);
  }

  private resizeHistory() {
    if (this.activeTuner) { this.layoutTuner(); return; }
    const pinned = this.offset >= this.lineCount - this.visibleRows;
    const chrome = this.logTop + promptHeight;
    const available = Math.max(1, this.height - this.top - this.bottom);
    const scale = Math.min(designWidth / this.width, available / (chrome + rowHeight));
    this.body.scale.set(scale);
    this.body.x = (designWidth - this.width * scale) / 2;
    const limit = Math.min(available / scale, Math.max(chrome + rowHeight,
      Math.min(340, this.height * .48 / scale)));
    this.visibleRows = Math.min(this.lineCount, Math.max(1, Math.floor((limit - chrome) / rowHeight)));
    this.log.position.set(gutter, this.logTop);
    this.log.hitArea = new Rectangle(0, 0, this.width - 2 * gutter, this.visibleRows * rowHeight);
    while (this.logRows.length < this.visibleRows) {
      this.logRows.push(this.monoLabel(this.log, '', 0, (this.logRows.length + .5) * rowHeight, 12, terminal.text));
    }
    this.prompt.y = this.logTop + this.visibleRows * rowHeight + (this.visibleRows ? 6 : 0);
    this.background.height = this.prompt.y + 44;
    this.bottomEdge.y = this.background.height - 1;
    this.positionBody();
    if (pinned) this.offset = this.lineCount;
    this.scroll(0);
  }

  private layoutTuner() {
    const synth = this.activeTuner!;
    synth.layout(this.width - 2 * gutter);
    const height = headerHeight + 8 + synth.height;
    const available = Math.max(1, this.height - this.top - this.bottom);
    const scale = Math.min(designWidth / this.width, available / height);
    this.body.scale.set(scale);
    this.body.x = (designWidth - this.width * scale) / 2;
    this.background.height = height;
    this.bottomEdge.y = height - 1;
    this.positionBody();
  }

  get open() { return this.openTarget; }

  setOpen(open: boolean) {
    this.openTarget = open;
    this.syncAudio();
    this.mixer?.setActive(open && this.activeTuner === this.mixer);
    this.masterPanel?.setActive(open && this.activeTuner === this.masterPanel);
    this.field.input.disabled = !open || !!this.activeTuner;
    this.voicePanel?.setActive(open && this.activeTuner === this.voicePanel);
    if (!open) {
      this.mixer?.stopAudition();
      this.activeTuner?.cancelDrags();
      this.synth?.stopSimulation();
      this.music?.followGame();
      this.voicePanel?.stopAudition();
      this.rotationPanel?.stopPreview();
      this.vehiclePanel?.stopPreview(); this.monsterPanel?.stopPreview();
    }
    this.body.eventMode = open ? 'passive' : 'none';
    this.motionFrom = this.reveal;
    this.motionStart = performance.now();
    this.root.visible = true;
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) this.frame(this.motionStart + 180);
  }

  frame(now: number) {
    if (this.openTarget && (this.activeTuner instanceof AudioMixerPanel || this.activeTuner instanceof MasterAudioPanel)) this.activeTuner.frame(now);
    const goal = this.openTarget ? 1 : 0;
    if (goal === this.reveal) { this.root.visible = !!goal; return; }
    const t = Math.min(1, Math.max(0, (now - this.motionStart) / 180));
    this.reveal = t === 1 ? goal : goal + (this.motionFrom - goal) * (1 - t) ** 3;
    this.positionBody();
    this.root.visible = this.openTarget || this.reveal > 0;
  }

  private positionBody() {
    const h = this.background.height * this.body.scale.y;
    this.body.y = this.reveal * (this.top + h) - h;
  }

  private wrap(text: string) {
    return BitmapFontManager.getLayout(text, this.logStyle).lines.slice(0, -1).map(line => line.chars.join(''));
  }

  print(text: string, error: boolean) {
    text = text.replace(/[‘’]/g, "'").replace(/…/g, '...');
    const lines = this.wrap(text);
    this.messages.push({ text, lines, color: error ? terminal.error : text.startsWith('> ') ? terminal.accent : terminal.text });
    this.lineCount += lines.length;
    if (this.messages.length > 200) this.lineCount -= this.messages.shift()!.lines.length;
    this.offset = this.lineCount;
    this.resizeHistory();
  }

  scroll(delta: number) {
    this.offset = Math.min(Math.max(0, this.lineCount - this.visibleRows), Math.max(0, this.offset + delta));
    let skip = this.offset, index = 0;
    for (const { lines, color } of this.messages) {
      if (skip >= lines.length) { skip -= lines.length; continue; }
      for (let i = skip; i < lines.length && index < this.visibleRows; ++i) {
        const label = this.logRows[index++];
        label.visible = true;
        label.text = lines[i];
        label.tint = color;
      }
      skip = 0;
      if (index === this.visibleRows) break;
    }
    for (; index < this.logRows.length; ++index) this.logRows[index].visible = false;
  }
}
