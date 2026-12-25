import type { EventClass, EventClassFactory } from './EventClass';
export const empty: EventClass = { update() {}, dispose() {} };
export const eventClasses: Readonly<Record<string, EventClassFactory>> = { none: () => empty };
