import type { EventClassContext } from '../EventClass';

// The shared action draws three localized runs with an edge anchor.
// Fit this event's own caption as a unit inside its 286-wide art card.
export function rescueCaption({ layer, gameplay }: EventClassContext) {
  let panel: typeof layer | undefined;
  let lastLine: typeof layer | undefined;
  let lastCount = -1;
  return () => {
    const count = gameplay.state.captured;
    // Called by the count widget after it has attached the line, before
    // filling its runs. A locale or ad status change creates a new line.
    if (!panel?.parent) panel = layer?.parent?.parent?.getChildByLabel('Package action', true) ?? undefined;
    const line = panel?.getChildByLabel('Package action count', true);
    if (line && (line !== lastLine || count !== lastCount)) {
      lastLine = line;
      lastCount = count;
      queueMicrotask(() => {
        if (line.destroyed || !line.parent) return;
        const bounds = line.getLocalBounds();
        const scale = Math.min(1, 266 / Math.max(1, bounds.width));
        line.scale.set(scale);
        line.x = 170 - (bounds.x + bounds.width * 0.5) * scale;
      });
    }
    return count;
  };
}
