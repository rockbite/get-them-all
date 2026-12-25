import type { Gate } from '../Gate';
import type { DoorTraffic } from './DoorTraffic';
import { boundsSize, movementStride, writeWalker, type WheelJob, type WheelResult } from './wheelMovementData';

/** One outstanding fixed tick. The main thread owns the committed poses and fares. */
export class WheelMovement {
  private worker?: Worker;
  private failed = false;
  private ready = false;
  private busy = false;
  private revision = -1;
  private buffer?: ArrayBuffer;
  private serial = 0;
  private job?: { id: number; start: number; local: () => void; accept: (buffer: ArrayBuffer) => void };
  enabled = false;
  get pendingId() { return this.job?.id ?? 0; }
  get pending() { return this.job !== undefined; }

  constructor(private readonly completed: () => void) {}

  prewarm() {
    if (!this.worker && !this.failed && typeof Worker !== 'undefined') this.startWorker();
  }

  private startWorker() {
    try {
      const worker = new Worker(new URL('./wheelWorker.ts', import.meta.url), {type: 'module'});
      this.worker = worker;
      worker.onmessage = ({data}: MessageEvent<'ready' | WheelResult>) => {
        if (data === 'ready') { this.ready = true; return; }
        this.busy = false;
        this.buffer = data.buffer;
        if (this.job?.id !== data.id) return;
        const job = this.job;
        this.job = undefined;
        job.accept(data.buffer);
        this.completed();
      };
      worker.onerror = () => { this.flush(); this.dispose(); };
    } catch {
      this.failed = true;
    }
  }

  schedule(traffic: DoorTraffic, gate: Gate, dt: number, tip: number, pressure: number,
    viewReach: number, mask: number, finish: (result?: Float64Array) => void) {
    const people = traffic.people;
    if (!this.enabled || this.failed || people.length < 512 || !gate.contact.supportsCompiledSweep) return false;
    this.prewarm();
    if (!this.worker || !this.ready || this.busy) return false;
    if (gate.contact.revision !== this.revision) {
      this.worker.postMessage(gate.contact.movementLayout());
      this.revision = gate.contact.revision;
    }
    const size = (people.length * movementStride + boundsSize) * Float64Array.BYTES_PER_ELEMENT;
    const buffer = this.buffer && this.buffer.byteLength >= size ? this.buffer : new ArrayBuffer(Math.ceil(size/65536)*65536);
    const slots = new Float64Array(buffer);
    for (let i = 0; i < people.length; i++) {
      const p = people[i];
      // Stairs and boarding curves are mutable station-owned objects on the main thread.
      if (p.stairs || p.boardingPath) { this.buffer = buffer; return false; }
      writeWalker(slots, i, p);
    }
    this.buffer = undefined;
    const {radius, previousAngle, angle, entryHalfGap, exitHalfGap, offsetX, offsetZ} = gate;
    const id = ++this.serial;
    const input: WheelJob = { id, buffer, count: people.length, dt, tip, pressure, viewReach, mask,
      gate: {radius, previousAngle, angle, entryHalfGap, exitHalfGap, offsetX, offsetZ},
      entrancePull: traffic.entrancePull,
      push: gate.contact.push, pump: gate.contact.pump, walkMultiplier: traffic.walkMultiplier,
      terminalOpen: traffic.terminalOpen, managers: traffic.managerClearance?.centers };
    this.job = {id, start: performance.now(), local: () => {
      traffic.moveGround(gate, dt, tip, pressure, viewReach, mask);
      finish();
    }, accept: buffer => finish(new Float64Array(buffer))};
    this.busy = true;
    this.worker.postMessage(input, [buffer]);
    return true;
  }

  /** Deterministic tools and geometry changes can finish the same tick synchronously. */
  flush() {
    const job = this.job;
    if (job) { this.job = undefined; job.local(); }
  }

  check() {
    if (this.job && performance.now() - this.job.start > 150) this.flush();
  }

  dispose() {
    this.flush();
    this.worker?.terminate();
    this.worker = undefined;
    this.failed = true;
  }
}
