import type { Container } from 'pixi.js';
import type { World } from '../../game/World';
import type { SkinDoc } from '../content/types';
import type { EventReadModel } from '../economy/EventReadModel';
export type EventClassScene = Omit<ReturnType<World['eventScene']>, 'release'>;
export interface EventClass {
  readonly audioPreviews?: Readonly<Record<string, readonly import('../../audio/CueCatalog').SynthTone[]>>;
  /** Resolve once the first pose is ready to render. The host reveals it over the game world. */
  readonly ready?: Promise<void>;
  onStart?(): void;
  onResume?(): void;
  onEnd?(): void;
  update(dt: number): void;
  dispose(): void;
}
export interface EventClassContext {
  /** Catalog 11: synthesized world sounds, scoped to this visit and stopped on exit. */
  readonly audio: { play(tones: readonly import('../../audio/CueCatalog').SynthTone[], pan?: number, cue?: string): boolean; cheer(pan?: number): boolean };
  asset(key: string): Uint8Array;
  readonly gameplay: import('./PackageGameplay').PackageGameplay;
  readonly skin: SkinDoc;
  readonly scene: EventClassScene;
  readonly layer: Container;
  readonly read: EventReadModel;
}
export type EventClassFactory = (context: EventClassContext) => EventClass;
