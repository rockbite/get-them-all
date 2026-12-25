export class EventClock {
  constructor(private calendar: {serverNow(): number}, private end: () => number) {}
  serverNow() { return this.calendar.serverNow(); }
  nowMs() { return Math.min(this.serverNow(), this.end()); }
}
