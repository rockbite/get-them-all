import { Container } from 'pixi.js';
import type { World } from '../../game/World';
import type { EventContent } from '../content/types';
import type { EventEconomy } from '../economy/EventEconomy';
import { eventGameplay } from './EventGameplay';
import { withLegacyPackageGameplay } from './LegacyPackageGameplay';
import { captureCrash } from '../../platform/crash/CrashReporting';
import { empty, eventClasses } from './registry';
import type { EventClass } from './EventClass';
import { playEventCheer, playEventSound } from '../../audio/GameSound';
import { setMonsterCuePreviews } from '../../audio/MonsterCueMix';
export class EventClassHost {
  private active: EventClass = empty;
  private release?: () => void;
  private reported = false;
  private ended = false;
  private audio?: AbortController;
  mount(content: EventContent, world: World, parent: Container, economy: EventEconomy) {
    this.unmount();
    this.reported = this.ended = false;
    const audio = this.audio = new AbortController();
    const factory = content.installed?.factory ?? eventClasses[content.skin.eventClass];
    if (!factory) throw Error('Unknown event class ' + content.skin.eventClass);
    const scene = world.eventScene(),
      layer = new Container();
    const crowd = world.plaza?.dense;
    layer.eventMode = 'none';
    parent.addChildAt(layer, 0);
    this.release = () => {
      economy.packageAction = undefined;
      try {
        // Package callbacks and diverted routes are scoped to the visit, even if its dispose throws.
        if (crowd) {
          crowd.setArrivalDiversion(null);
          crowd.releaseDiverted();
          crowd.setDiversionEffects(undefined);
        }
        economy.readDivertedLoads = undefined;
        scene.frame(0,0,0,10);
        scene.release();
      } finally {
        layer.destroy({ children: true });
      }
    };
    try {
      this.active = factory({ asset(key) {
        const bytes = content.installed?.assets.get(key);
        if (!bytes) throw Error('Missing installed asset ' + key);
        return bytes;
      }, audio: {
        play: (tones, pan = 0, cue) => playEventSound(tones, pan, audio.signal, cue),
        cheer: (pan = 0) => playEventCheer(pan, audio.signal),
      },
      skin: content.skin, scene, layer, gameplay: withLegacyPackageGameplay(eventGameplay(world, economy), economy), get read() { return economy.model; } });
      if (this.active.audioPreviews) setMonsterCuePreviews(this.active.audioPreviews);
      if (economy.resumingPackage) this.active.onResume?.();
      else this.active.onStart?.();
      if (this.active.onStart || this.active.onResume) economy.packageProgress.started=true;
      return this.active.ready;
    } catch (error) {
      this.fail(error);
    }
  }
  update(dt: number) {
    try {
      this.active.update(dt);
    } catch (error) {
      this.fail(error);
    }
  }
  end() {
    if (this.ended) return;
    this.ended = true;
    this.audio?.abort();
    try { this.active.onEnd?.(); } catch (error) { this.fail(error); }
  }
  unmount() {
    this.audio?.abort(); this.audio = undefined;
    const active = this.active,
      release = this.release;
    this.active = empty;
    this.release = undefined;
    try {
      active.dispose();
    } catch (e) {
      this.report(e);
    } finally {
      release?.();
    }
  }
  private report(error: unknown) {
    if (!this.reported) {
      this.reported = true;
      captureCrash(error);
    }
  }
  private fail(error: unknown) {
    this.report(error);
    this.unmount();
    if (import.meta.env.DEV) throw error;
  }
}
