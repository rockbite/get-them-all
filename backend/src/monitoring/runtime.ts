import { monitorEventLoopDelay, PerformanceObserver } from 'node:perf_hooks';
import { Counter, Gauge, Histogram, type Registry } from '@prometheus-io/client';

/** Process-only sampling. No filesystem, database or Redis queries. */
export class RuntimeMetrics {
  private readonly delay = monitorEventLoopDelay({ resolution: 100 });
  private readonly gc: PerformanceObserver;
  private readonly cpu: Counter;
  private readonly rss: Gauge;
  private readonly heap: Gauge;
  private readonly loop: Gauge;
  private readonly loopMax: Gauge;
  private previousCpu = process.cpuUsage();

  constructor(registry: Registry, report: (error: unknown) => void) {
    const registers = [registry];
    this.cpu = new Counter({ name: 'process_cpu_seconds_total', help: 'CPU seconds consumed by this process.', registers });
    this.rss = new Gauge({ name: 'process_resident_memory_bytes', help: 'Process resident memory.', registers });
    this.heap = new Gauge({ name: 'nodejs_heap_size_used_bytes', help: 'V8 used heap.', registers });
    this.loop = new Gauge({ name: 'et_event_loop_delay_seconds', help: 'Event-loop p99 delay in the last sample, excluding the 100ms sampling interval.', registers });
    this.loopMax = new Gauge({ name: 'et_event_loop_delay_max_seconds', help: 'Maximum event-loop delay in the last sample, excluding the 100ms sampling interval.', registers });
    new Gauge({ name: 'process_start_time_seconds', help: 'Process start time.', registers })
      .set(Date.now() / 1000 - process.uptime());
    const pauses = new Histogram({ name: 'nodejs_gc_duration_seconds', help: 'Garbage collection pause duration.',
      buckets: [0.001, 0.005, 0.01, 0.05, 0.1, 0.5, 1], registers });
    this.gc = new PerformanceObserver(list => {
      try {
        for (const entry of list.getEntries()) pauses.observe(entry.duration / 1000);
      } catch (error) { report(error); }
    });
    this.gc.observe({ entryTypes: ['gc'] });
    this.delay.enable();
  }

  sample() {
    const cpu = process.cpuUsage();
    this.cpu.inc((cpu.user + cpu.system - this.previousCpu.user - this.previousCpu.system) / 1e6);
    this.previousCpu = cpu;
    const memory = process.memoryUsage();
    this.rss.set(memory.rss);
    this.heap.set(memory.heapUsed);
    this.loop.set(Math.max(0, this.delay.percentile(99) / 1e9 - 0.1));
    this.loopMax.set(Math.max(0, this.delay.max / 1e9 - 0.1));
    this.delay.reset();
  }

  close() {
    this.delay.disable();
    this.gc.disconnect();
  }
}
