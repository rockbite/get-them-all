import { playSound } from '../../audio/GameSound';
import { BigNumber } from '../../game-data/BigNumber';
import { parkAttractions } from '../../game/park/ParkCatalog';
import { ParkSimulation } from '../../game/park/ParkSimulation';
import type { SceneSettings } from '../../game/settings';
import { pulse } from '../../platform/native/GameHaptics';
import type { WebGPURenderer } from 'three/webgpu';
import type { HudKit } from '../HudKit';
import { BuildScreen } from './BuildScreen';
import type { HomeFrame } from './HomeLayout';
import type { HomeCallbacks, HomeModel } from './HomeModel';
import { ParkInput } from './park/ParkInput';
import { ParkWorld } from './park/ParkWorld';

/** Durable economy, continuous visitor simulation, 3D presentation and Pixi controls meet here. */
export class HomeBuild {
  readonly screen: BuildScreen;
  readonly scene: ParkWorld;
  readonly simulation: ParkSimulation;
  private readonly gestures: ParkInput;
  private readonly pending = new BigNumber();
  private readonly reward = new BigNumber();
  private readonly events = new AbortController();
  private savedPopulation = -1;
  private savedCount = -1;
  private construction = 0;
  private saveClock = 0;
  private soundClock = 0;
  private blocked = false;
  private wasVisible = false;
  private debugPopulation: number | null = null;
  private frame?: HomeFrame;
  get root() { return this.screen.root; }

  constructor(kit: HudKit, host: HTMLElement, private readonly model: HomeModel,
    private readonly callbacks: HomeCallbacks, settings: SceneSettings) {
    this.simulation = new ParkSimulation({ onInteraction: id => {
      this.scene.reward(id);
      if (this.soundClock <= 0) { playSound('gemCollect'); this.soundClock = .6; }
    } }, settings);
    this.scene = new ParkWorld(settings, this.simulation.gate);
    this.screen = new BuildScreen(kit, model, {
      build: id => this.start(id),
      focusGate: () => this.scene.focusGate(),
      focusNext: () => {
        const next = parkAttractions.find(ride => !model.parkUnlocked.includes(ride.id));
        if (next) this.scene.focusAttraction(next.id);
      },
    });
    this.gestures = new ParkInput(host, this.screen.surface, this.scene, {
      active: () => this.root.visible && !!this.root.parent?.visible,
      rotate: (delta, seconds) => !this.blocked && this.simulation.rotateGate(delta, seconds),
      attraction: id => this.scene.focusAttraction(id),
    });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.checkpoint();
    }, { signal: this.events.signal });
    this.sync();
  }

  layout(frame: HomeFrame) {
    this.frame = frame;
    this.screen.layout(frame);
    this.gestures.layout(frame);
    this.resizeWorld();
  }

  private resizeWorld() {
    const frame = this.frame;
    if (!frame) return;
    const dock = this.model.parkUnlocked.length < parkAttractions.length || this.blocked;
    this.scene.resize(390, frame.height, frame.contentTop, frame.navigationY - (dock ? 110 : 8));
  }

  private sync() {
    const population = this.debugPopulation ?? this.model.parkPopulation;
    if (this.savedPopulation !== population) {
      this.savedPopulation = population;
      this.simulation.setPopulation(this.savedPopulation);
    }
    if (!this.construction && this.savedCount !== this.model.parkUnlocked.length) {
      this.savedCount = this.model.parkUnlocked.length;
      this.simulation.setOperational(this.model.parkUnlocked);
      this.resizeWorld();
    }
  }

  private start(id: number) {
    if (this.construction > 0) return;
    try {
      this.flush();
      this.blocked = false;
      this.screen.setSaveError(false);
      if (!id || !this.callbacks.unlockParkAttraction(id)) return;
      this.construction = 2.4;
      this.scene.animateUnlock(id);
      this.scene.focusAttraction(id);
      this.screen.setSceneBusy(true);
      playSound('upgrade'); pulse('soft', .4);
    } catch (error) {
      console.error('Could not save park construction', error);
      this.blocked = true;
      this.screen.setSaveError(true);
    }
  }

  private flush() {
    this.saveClock = 0;
    this.simulation.consumeHappiness(this.reward);
    if (this.reward.compareTo(BigNumber.ZERO) > 0) this.pending.add(this.reward);
    if (this.pending.compareTo(BigNumber.ZERO) <= 0) return;
    this.callbacks.grantParkHappiness(this.pending);
    this.pending.set(BigNumber.ZERO);
  }

  /** Called before leaving Build, opening a puzzle, backgrounding or tearing down. */
  checkpoint() {
    try { this.flush(); return true; }
    catch (error) {
      console.error('Could not save park Happiness', error);
      this.blocked = true;
      this.screen.setSaveError(true);
      return false;
    }
  }

  update(dt: number) {
    const visible = this.root.visible && !!this.root.parent?.visible;
    if (this.wasVisible && !visible) this.checkpoint();
    this.wasVisible = visible;
    if (!visible) { this.gestures.cancel(); return; }
    this.sync();
    // A failed income save pauses visitors, but must not strand a paid reveal behind a disabled retry.
    if (this.construction > 0) {
      this.construction = Math.max(0, this.construction - dt);
      if (!this.construction) {
        this.sync(); this.screen.setSceneBusy(false);
        playSound('slotReveal'); pulse('crisp', .3);
      }
    }
    if (!this.blocked) {
      this.simulation.update(dt);
      this.saveClock += dt; this.soundClock = Math.max(0, this.soundClock - dt);
      if (this.saveClock >= 1) this.checkpoint();
    }
    this.scene.update(dt, this.simulation);
    this.screen.update(dt);
  }

  render(renderer: WebGPURenderer) {
    if (!this.root.visible || !this.root.parent?.visible) return false;
    this.scene.render(renderer);
    return true;
  }

  get angularSpeed() { return this.root.visible && this.root.parent?.visible ? this.simulation.gate.door.angularSpeed : 0; }

  inspect() {
    return { ...this.screen.inspect(), happiness: this.model.happiness.toSaveString(),
      pendingHappiness: this.pending.toSaveString(), simulation: this.simulation.inspect(), scene: this.scene.inspect() };
  }

  setDebugPopulation(count: number | null) {
    if (!(import.meta.env.DEV || import.meta.env.VITE_DEBUG === 'true')) return;
    if (count !== null && (!Number.isSafeInteger(count) || count < 0 || count > 10000))
      throw Error('Use a population between 0 and 10000.');
    this.debugPopulation = count;
    this.sync();
  }

  debugFocus(id: number) {
    if (!(import.meta.env.DEV || import.meta.env.VITE_DEBUG === 'true')) return;
    if (id === 0) this.scene.focusGate();
    else this.scene.focusAttraction(id);
  }

  debugAdvance(seconds: number) {
    if (!(import.meta.env.DEV || import.meta.env.VITE_DEBUG === 'true')) return;
    if (!Number.isFinite(seconds) || seconds < 0 || seconds > 600) throw Error('Use 0 to 600 seconds.');
    if (this.construction || this.blocked) throw Error('Finish construction or retry the save first.');
    const steps = Math.ceil(seconds * 30);
    for (let i = 0; i < steps; i++) this.simulation.update(1 / 30);
    this.scene.update(0, this.simulation);
    this.checkpoint();
  }

  destroy() {
    this.checkpoint();
    this.events.abort(); this.gestures.destroy();
    this.scene.destroy(); this.simulation.destroy(); this.screen.destroy();
  }
}
