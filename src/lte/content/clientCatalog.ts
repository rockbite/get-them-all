import { LTE_CATALOG_VERSION } from './catalogVersion';
import { questCopyTypes } from '../questCopyLines';
import { crateArtKeys } from '../crateArt';
import { eventClasses } from '../eventClass/registry';
import { exclusiveRotation } from './exclusiveRotation';
import type { ClientCatalog } from './types';
import layouts from '../../game/data/station-layouts.json';
import portraits from '../../ui/managers/portraits.json';
import fields from '../../../assets/runtime/managers/field-cards.json';
import managers from '../../game/data/managers.json';
import level1 from '../../game/data/levels/level-1.json';
import level2 from '../../game/data/levels/level-2.json';
import level3 from '../../game/data/levels/level-3.json';
import level4 from '../../game/data/levels/level-4.json';
import level5 from '../../game/data/levels/level-5.json';
import level6 from '../../game/data/levels/level-6.json';
import level7 from '../../game/data/levels/level-7.json';

const levels = [level1, level2, level3, level4, level5, level6, level7];
export { LTE_CATALOG_VERSION } from './catalogVersion';
export const clientCatalog: ClientCatalog = {
  version: LTE_CATALOG_VERSION,
  layouts: Object.fromEntries(
    Object.entries(layouts).filter(([id]) => levels.some(level => level.layoutId === id)).map(([id, layout]) => [
      id,
      {
        stations: Object.fromEntries(Object.entries(layout.stations).map(([key, s]) => [key, s.type])),
        levelIds: levels.filter((level) => level.layoutId === id).map((level) => level.id),
      },
    ])
  ),
  managerArt: portraits.ids.filter((id) => fields.managers.includes(id)),
  managers: managers.roster.filter(m => !m.premiumExclusive).map(m => m.id),
  eventExclusives: Object.fromEntries(exclusiveRotation.map(({ manager, skin }) => [manager, skin])),
  eventClasses: [...Object.keys(eventClasses), 'package-v1'],
  boxes: ['small', 'big'],
  questTypes: [...questCopyTypes],
  crateDisplayTypes: [...crateArtKeys],
};
