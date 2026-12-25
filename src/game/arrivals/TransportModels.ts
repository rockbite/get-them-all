import { ClayShapes } from './ClayShapes';

const ivory = 0xffeed6, amber = 0xf2a334, glass = 0x45615f, ink = 0x454448, tyre = 0x504741;
const teal = 0x68aaa1, red = 0xc97857;

function wheels(m: ClayShapes, axles: number[], track: number) {
  for (const x of axles) for (const side of [-1, 1]) {
    m.cylinder(tyre, x, .21, side * track, .21, .21, .105, Math.PI / 2);
    m.cylinder(ivory, x, .21, side * (track + .061), .098, .098, .025, Math.PI / 2);
  }
}
function windows(m: ClayShapes, x: number, y: number, side: number, n: number, pitch: number) {
  for (const s of [-1, 1]) for (let i = 0; i < n; i++)
    m.box(glass, x + pitch * (i - (n - 1) / 2), y, side * s, pitch - .055, .27, .028, .013);
}
function bus(m: ClayShapes) {
  m.box(amber, 0, .56, 0, 2.22, .8, .91, .095);
  m.box(ivory, 0, .96, 0, 2.24, .12, .93);
  m.box(glass, 1.105, .74, 0, .038, .33, .74);
  windows(m, -.08, .74, .46, 5, .37);
  m.box(ivory, 0, .47, .46, 2.1, .06, .025);
  for (const z of [-.31, .31]) m.oval(ivory, 1.115, .44, z, .04, .1, .15);
  m.box(amber, 0, 1.05, 0, .53, .10, .55);
  wheels(m, [-.7, .70], .46);
}
function ferry(m: ClayShapes) {
  m.hull(teal, .06, .37, [[-1.23,-.45],[.76,-.49],[1.48,0],[.76,.49],[-1.23,.45]], .78);
  m.hull(ivory, .43, .08, [[-1.23,-.45],[.76,-.49],[1.48,0],[.76,.49],[-1.23,.45]]);
  m.box(ivory, -.16, .69, 0, 1.82, .42, .76);
  windows(m, -.17, .71, .382, 5, .31);
  m.box(teal, -.16, .94, 0, 1.92, .11, .84);
  m.box(ivory, .3, 1.09, 0, .66, .25, .56);
  m.box(glass, .632, 1.10, 0, .03, .14, .46);
  m.cylinder(red, -.58, 1.11, 0, .13, .16, .33);
  m.cylinder(ink, -.58, 1.29, 0, .14, .14, .06);
  for (const x of [-.86,.46]) for (const z of [-.4,.4]) {
    m.cylinder(red, x, .60, z, .12, .12, .045, Math.PI / 2);
    m.cylinder(ivory, x, .60, z * 1.07, .06, .06, .02, Math.PI / 2);
  }
}
function rail(m: ClayShapes, metro: boolean) {
  const cars = metro ? 2 : 3, length = metro ? 1.21 : 1.35, color = metro ? teal : red;
  for (let i = 0; i < cars; i++) {
    const x = (i - (cars - 1) / 2) * (length + .12);
    m.box(ivory, x, .59, 0, length, .72, .79, .09);
    m.box(color, x, .39, 0, length + .01, .23, .8, .05);
    m.box(color, x, .96, 0, length, .1, .79);
    windows(m, x, .74, .396, 3, length / 3.5);
    wheels(m, [x - length * .32, x + length * .32], .33);
    if (i < cars - 1) m.box(ink, x + length / 2 + .06, .52, 0, .18, .48, .53);
    else m.box(glass, x + length / 2, .74, 0, .05, .28, .56);
  }
}
function plane(m: ClayShapes) {
  m.oval(ivory, 0, .64, 0, 3.20, .65, .70);
  m.oval(glass, 1.05, .79, 0, .62, .30, .51);
  m.hull(ivory, .49, .095, [[-.94,-1.8],[-.60,-1.8],[.46,-.23],[.46,.23],[-.60,1.8],[-.94,1.8],[-.32,0]]);
  for (const z of [-.72,.72]) m.oval(amber, -.03, .43, z, .65, .27, .27);
  m.box(amber, -1.21, .91, 0, .38, .68, .12, .04, .32);
  m.oval(amber, -1.20, .65, 0, .54, .085, 1.37);
  for (const s of [-1,1]) for (let i = 0; i < 6; i++)
    m.oval(glass, -.64 + i * .25, .72, s * (.325 - .027 * Math.abs(i - 2.5)), .105, .11, .07);
  wheels(m, [-.25,.92], .22);
}
export function transportGeometry(id: string) {
  const m = new ClayShapes();
  switch (id) {
    case 'bus': bus(m); break;
    case 'ferry': ferry(m); break;
    case 'metro': rail(m, true); break;
    case 'train': rail(m, false); break;
    case 'plane': plane(m); break;
    default: throw Error('Unknown transport ' + id);
  }
  return m.bake();
}
export function stopGeometry(id: string) {
  const m = new ClayShapes();
  const rail = id === 'metro' || id === 'train';
  const water = id === 'ferry';
  // The shallow inset is a little harbour, track bed, taxiway or bus bay.
  m.box(water ? 0x91c7be : rail ? 0xc6b6a5 : 0xdccbb6, 3.7, .014, .05, 11.9, .035, water ? 1.85 : 1.48, .016);
  if (water) {
    m.oval(0x91c7be, -2.22, .03, .05, .65, .043, 1.84);
    for (const x of [-1.65, .15, 1.65]) {
      m.cylinder(0x8c715d, x, .15, -.65, .062, .07, .29);
      m.cylinder(ivory, x, .305, -.65, .068, .068, .038);
    }
  }
  if (id === 'metro') {
    // A cutaway stairwell marks the underground stop at the end of its platform.
    m.box(teal, 1.47, .25, -.93, .76, .22, .52);
    for (let i = 0; i < 4; i++) m.box(ivory, 1.17 + .16*i, .37 + .065*i, -.92, .16, .07, .43, .014);
    m.box(teal, 1.48, .52, -1.17, .85, .35, .06);
  }
  if (rail) for (const z of [-.32,.32]) m.box(0x928e83, 3.7, .047, z, 11.9, .035, .055, .015);
  for (let i = -2; i <= 9; i++) {
    if (water) m.oval(0xb1d8cc, i + .2, .043, .54 + .1 * Math.sin(i*3), .49, .017, .063);
    else if (rail) m.box(0xac9783, i, .037, 0, .13, .022, .95, .01);
    else m.box(ivory, i, .043, .54, .42, .018, .055, .008);
  }
  m.box(water ? 0xba9876 : ivory, 0, .08, -.89, 3.9, .15, .46);
  for (const x of [-1.6,-.8,0,.8,1.6]) m.box(amber, x,.16,-.72,.41,.016,.055,.007);
  m.cylinder(ink, -1.48,.49,-.91,.034,.045,.73);
  m.box(rail ? red : teal, -1.48,.83,-.91,.41,.26,.075);
  m.box(ivory, -1.48,.84,-.865,.22,.046,.018,.008);
  return m.bake();
}
