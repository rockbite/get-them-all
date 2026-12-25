import { hudBottomInset } from '../ui/hudBottomInset';
import { Container } from 'pixi.js';
import type { GameMarkerManager } from '../game-markers/GameMarkerManager';
import type { TutorialManager } from '../tutorial/TutorialManager';
import type { HudKit } from '../ui/HudKit';
import { hudNavigation } from '../ui/HudModal';
import { BalloonCheatCommand } from './BalloonCheatCommand';
import type { CheatCommandContext } from './CheatCommand';
import { CheatCommandRegistry } from './CheatCommandRegistry';
import { DailyQuestPreview } from './DailyQuestPreview';
import type { HudPlatform } from '../ui/HudPlatform';
import { RateUsDialog, rateUsDestination } from '../ui/RateUsDialog';
import { KeyboardViewport } from '../ui/KeyboardViewport';
import { ConsolePanel } from './ConsolePanel';
import { FpsCheatCommand } from './FpsCheatCommand';
import { HelpCheatCommand } from './HelpCheatCommand';
import { MarkerCheatCommand } from './MarkerCheatCommand';
import { ResetSaveCheatCommand } from './ResetSaveCheatCommand';
import { TutorialCheatCommand } from './TutorialCheatCommand';
import { WalkersCheatCommand } from './WalkersCheatCommand';
import { registerAudioCheats } from './AudioCheatCommands';

export function attachConsole(host: HTMLElement, resetSave: () => void, readStats: () => { drawCalls: number; triangles: number; walkers: number },
  launchBalloon: () => void, tutorial: TutorialManager, markers: GameMarkerManager | undefined,
  registerCommands: ((registry: CheatCommandRegistry) => void) | undefined, stage: Container, kit: HudKit, support?: HudPlatform['support']) {
  const registry = new CheatCommandRegistry();
  registry.register(new HelpCheatCommand(registry));
  registry.register(new FpsCheatCommand());
  registry.register(new WalkersCheatCommand());
  registry.register(new BalloonCheatCommand(() => { launchBalloon(); setOpen(false); }));
  registry.register(new ResetSaveCheatCommand());
  registerAudioCheats(registry, tool => panel?.showAudioTool(tool));
  registerCommands?.(registry);
  if (import.meta.env.DEV) {
    registry.register(new TutorialCheatCommand(tutorial));
    if (markers) registry.register(new MarkerCheatCommand(markers));
  }

  const overlay = stage.addChild(new Container({ label: 'Debug overlays' }));
  let preview: RateUsDialog | DailyQuestPreview | undefined;
  let previewFrame = 0;
  for (const [name, title, create] of [
    ['dailyquestspreview', 'Daily quests', () => new DailyQuestPreview(kit)],
    ['rateus', 'Rate Us', () => new RateUsDialog(kit, undefined, rateUsDestination(support))],
  ] as const) {
    registry.register({
      name, args: '', help: 'Preview the ' + title + ' dialog.',
      execute(args, context) {
        if (args.length) { context.print('Use ' + name + ' on its own.', 'error'); return; }
        setOpen(false);
        preview?.destroy();
        preview = create();
        overlay.addChildAt(preview.root, 0);
        preview.show();
        previewFrame = performance.now();
      },
    });
  }
  const stats = overlay.addChild(new Container({ label: 'Render stats' }));
  stats.eventMode = 'none';
  stats.visible = false;
  const statsBackground = kit.rule(stats, 0, 0, 1, 23, 0x101510);
  const statsLabel = kit.label(stats, '', 6, 11, 13, 0xc8efbd);
  let previousInput: HTMLInputElement | undefined;
  const shortcuts = registry.list().flatMap(command => {
    const button = command.button;
    return button ? [{ label: button.label, category: button.category, run: () => run(command.name, button.args ?? []) }] : [];
  });
  let panel: ConsolePanel | undefined;
  let sampleStart = 0, frameCount = 0;
  let height = 1, top = 0, bottom = 0;

  const keyboard = new KeyboardViewport(host, layout);

  function setStats(text: string) {
    statsLabel.text = text;
    statsBackground.width = Math.ceil(statsLabel.width) + 12;
    statsBackground.height = Math.ceil(statsLabel.height) + 8;
    statsLabel.y = statsBackground.height / 2;
    stats.position.set(390 - statsBackground.width - 6, height - bottom - statsBackground.height - 6);
  }
  function layout() {
    if (!host.clientWidth || !host.clientHeight) return;
    const scale = host.clientWidth / 390;
    const style = getComputedStyle(host);
    height = host.clientHeight / scale;
    bottom = hudBottomInset(style, scale);
    top = parseFloat(style.getPropertyValue('--hud-top')) / scale || 0;
    panel?.layout(height, top, Math.max(bottom, keyboard.bottom), host.clientWidth);
    if (stats.visible) setStats(statsLabel.text);
  }

  function setOpen(open: boolean) {
    if (open) {
      // Fullscreen minigames may hide the campaign HUD; the console still owns its visibility.
      overlay.visible = true;
      if (!panel) {
        panel = new ConsolePanel(kit, host, shortcuts, () => setOpen(false));
        overlay.addChild(panel.root);
        layout();
      }
      previousInput = document.activeElement instanceof HTMLInputElement ? document.activeElement : undefined;
      hudNavigation.cancel();
      panel.setOpen(true);
      panel.focusEntry();
      stage.setChildIndex(overlay, stage.children.length - 1);
    } else {
      panel?.setOpen(false);
      if (previousInput?.isConnected) previousInput.focus({ preventScroll: true });
      previousInput = undefined;
    }
  }

  const context: CheatCommandContext = {
    print(message, tone) { panel?.print(message, tone === 'error'); },
    toggleFpsOverlay() {
      stats.visible = !stats.visible;
      sampleStart = performance.now();
      frameCount = 0;
      setStats('Measuring FPS...');
      return stats.visible;
    },
    resetSave,
  };

  function run(name: string, args: readonly string[]) {
    context.print('> ' + [name, ...args].join(' '));
    try { registry.execute(name, args, context); }
    catch (error) { context.print(error instanceof Error ? error.message : String(error), 'error'); }
  }
  function submit() {
    if (!panel) return;
    const input = panel.field.input;
    const [name, ...args] = input.value.trim().split(/\s+/);
    if (!name) return;
    input.value = '';
    panel.focusEntry();
    run(name, args);
  }

  const listeners = new AbortController();
  const capture = { signal: listeners.signal, capture: true };
  const held = new Set<string>();
  window.addEventListener('keydown', event => {
    if (event.isComposing || event.keyCode === 229) return;
    if (!panel?.open && event.target instanceof HTMLInputElement) return;
    const key = event.key;
    const toggle = event.code === 'Backquote' || key === '~' || key === '`';
    if (toggle && !event.ctrlKey && !event.metaKey && !event.altKey) {
      event.preventDefault();
      event.stopImmediatePropagation();
      held.add(event.code);
      if (!event.repeat) setOpen(!panel?.open);
      return;
    }
    if (!panel?.open) return;
    event.stopImmediatePropagation();
    held.add(event.code);
    if (panel.editingTunerText) {
      if (key === 'Escape' || key === 'Enter' || key === 'Tab') {
        panel.finishTunerText(); event.preventDefault();
      }
      return;
    }
    if (key.length === 1 && key !== ' ' && document.activeElement !== panel.field.input) panel.focusEntry();
    if ((event.ctrlKey || event.metaKey) && !event.altKey && key.toLowerCase() === 'z' && panel.undoTunerEdit(event.shiftKey)) {
      event.preventDefault(); return;
    }
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (panel.handleTunerKey(key, event.repeat)) {
      event.preventDefault();
      return;
    }
    switch (key) {
      case 'Escape': setOpen(false); break;
      case 'Enter': if (!event.repeat && !panel.activateFocused()) submit(); break;
      case ' ': if (!panel.activateFocused()) return; break;
      case 'Tab': panel.tab(event.shiftKey); break;
      case 'ArrowUp': panel.scroll(-1); break;
      case 'ArrowDown': panel.scroll(1); break;
      case 'PageUp': panel.scroll(-8); break;
      case 'PageDown': panel.scroll(8); break;
      default: return;
    }
    event.preventDefault();
  }, capture);
  window.addEventListener('keyup', event => {
    if (!held.delete(event.code) && !panel?.open) return;
    event.stopImmediatePropagation();
  }, capture);
  window.addEventListener('blur', () => held.clear(), capture);
  let chordActive = false;
  host.addEventListener('touchstart', event => {
    if (event.touches.length < 5 || chordActive) return;
    event.preventDefault();
    chordActive = true;
    setOpen(!panel?.open);
  }, { ...capture, passive: false });
  function releaseChord(event: TouchEvent) {
    if (!event.touches.length) chordActive = false;
  }
  window.addEventListener('touchend', releaseChord, capture);
  window.addEventListener('touchcancel', releaseChord, capture);
  const observer = new ResizeObserver(layout);
  observer.observe(host);
  host.addEventListener('hud-insets', layout, { signal: listeners.signal });
  layout();

  return {
    get open() { return !!panel?.open; },
    close() { setOpen(false); },
    frame(now: number) {
      if (preview?.open) {
        preview.update(Math.max(0, now - previewFrame) / 1000, height, top, bottom);
        previewFrame = now;
      }
      if (panel?.root.visible) panel.frame(now);
      if (!stats.visible) return;
      ++frameCount;
      const elapsed = now - sampleStart;
      if (elapsed < 500) return;
      const frameMs = elapsed / frameCount;
      const { drawCalls, triangles, walkers } = readStats();
      setStats(`${Math.round(1000 / frameMs)} FPS · ${frameMs.toFixed(1)} ms · ${walkers} walkers\n` +
        `${drawCalls} world draws · ${triangles.toLocaleString('en-US')} triangles`);
      sampleStart = now;
      frameCount = 0;
    },
    destroy() {
      panel?.setOpen(false);
      listeners.abort();
      observer.disconnect();
      keyboard.destroy();
      panel?.field.destroy();
      preview?.destroy();
      overlay.destroy({ children: true });
    },
  };
}
