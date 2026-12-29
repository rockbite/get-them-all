import { writeFileSync } from 'node:fs';
import { createRescuePlaytest } from '../../src/debug/RescuePlaytest';
import { RescueSave } from '../../src/storage/RescueSave';
import { parkAttraction } from '../../src/game/park/ParkCatalog';

const { storage } = createRescuePlaytest('?puzzle=14', { getItem: () => null })!;
const save = new RescueSave(storage);
save.completeParkArrival();
save.buildParkPart(1, parkAttraction(1).parts[0].id);
const entries = Array.from({ length: storage.length }, (_, i) => storage.key(i)!)
  .map(key => [key, storage.getItem(key)]);
writeFileSync(new URL('./campaign-fixture.json', import.meta.url), JSON.stringify(Object.fromEntries(entries), null, 2) + '\n');
