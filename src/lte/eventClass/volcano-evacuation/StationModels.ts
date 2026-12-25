import { busDoors, busStop, evacuationBus, mountainTruck, rearShutter, rescueBase, shelterExit } from './StationRoad';
import { railPlatform, rescueTrain, trainDoors } from './RescueTrain';
import { cableTerminal, gondolaDoors, gondolas } from './StationCrossings';

// Each entry is one independently moving part. For the vertex bake, pass the
// surfaceData() of these models to tools/lte/alien-pickup/occlusion.py.
export const stationModels = {
  shelterExit,
  busStop,
  evacuationBus,
  left: () => busDoors(-1),
  right: () => busDoors(1),
  rescueBase,
  mountainTruck,
  rearShutter,
  cableTerminal,
  gondolas,
  gondolaDoors,
  railPlatform,
  rescueTrain,
  trainDoors,
};
