import measured from '../data/route-lifetime.json';

/** Six-route venues use the first six heliport positions and the same opening camera. */
export const sixRouteId = 'level-6-six';
const heliport = measured['level-6'];
export const routeLifetimes: Readonly<Record<string, { sparse: number[][]; dense: number[][] }>> = {
  ...measured,
  [sixRouteId]: {
    sparse: heliport.sparse.map(sample => sample.slice(0, 6)),
    dense: heliport.dense.map(sample => sample.slice(0, 6)),
  },
};
