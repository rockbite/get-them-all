import { skinHeading } from './skinCopy';
import type { EventContent, EventContentSummary } from './types';
export function summarizeEventContent(content: EventContent): EventContentSummary {
  return {
    ...skinHeading(content.skin),
    header: content.skin.assets.header,
    stations: content.venue.stations.length,
    stages: content.stages,
    ranks: content.rewardPack.ranks,
  };
}
