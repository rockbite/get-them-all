// Swept circular bodies against the retained blade chords. Static wall and
// exit crossings use the same resolver as the rest of the game.
#[link(wasm_import_module = "gate")]
extern "C" {
    fn wall(x: f64, z: f64, previous_x: f64, previous_z: f64, state: u32, out: *mut f64) -> u32;
}
#[derive(Default, Clone, Copy)]
#[repr(C)]
struct Point {
    x: f64,
    z: f64,
}
pub struct Wheel {
    shape: [f64; 16],
    runs: [f32; 60],
    chords: [f32; 600],
    mask: Vec<u16>,
    spans: Vec<u16>,
    bodies: Vec<[f64; 6]>,
    heads: Vec<i32>,
    next: Vec<i32>,
    keys: Vec<i32>,
    order: Vec<usize>,
    cells: Vec<(i32, i32)>,
    before: Vec<Point>,
    indexed: Vec<Point>,
    pairs: Vec<[usize; 2]>,
    side: i32,
    half: i32,
    run_count: usize,
    start: f64,
    delta: f64,
    sine: [f64; 1089],
    cosine: [f64; 1089],
    cached: [bool; 33],
    out: [f64; 4],
}
#[no_mangle]
pub extern "C" fn create() -> *mut Wheel {
    Box::into_raw(Box::new(Wheel {
        shape: [0.; 16],
        runs: [0.; 60],
        chords: [0.; 600],
        mask: Vec::new(),
        spans: Vec::new(),
        bodies: Vec::new(),
        heads: Vec::new(),
        next: Vec::new(),
        keys: Vec::new(),
        order: Vec::new(),
        cells: Vec::new(),
        before: Vec::new(),
        indexed: Vec::new(),
        pairs: Vec::new(),
        side: 0,
        half: 0,
        run_count: 0,
        start: 0.,
        delta: 0.,
        sine: [0.; 1089],
        cosine: [0.; 1089],
        cached: [false; 33],
        out: [0.; 4],
    }))
}
#[no_mangle]
pub extern "C" fn shape(g: &mut Wheel) -> *mut f64 {
    g.shape.as_mut_ptr()
}
#[no_mangle]
pub extern "C" fn runs(g: &mut Wheel) -> *mut f32 {
    g.runs.as_mut_ptr()
}
#[no_mangle]
pub extern "C" fn chords(g: &mut Wheel) -> *mut f32 {
    g.chords.as_mut_ptr()
}
#[no_mangle]
pub extern "C" fn masks(g: &mut Wheel, side: i32, half: i32, count: usize) -> *mut u16 {
    g.side = side;
    g.half = half;
    g.run_count = count;
    g.mask.resize((side * side) as usize, 0);
    g.spans.resize((side * side * 10) as usize, 0);
    g.mask.as_mut_ptr()
}
#[no_mangle]
pub extern "C" fn spans(g: &mut Wheel) -> *mut u16 {
    g.spans.as_mut_ptr()
}
#[no_mangle]
pub extern "C" fn result(g: &Wheel) -> *const f64 {
    g.out.as_ptr()
}
#[no_mangle]
pub extern "C" fn sweep(g: &mut Wheel, start: f64, end: f64, push: f64, pump: f64) {
    g.start = start;
    g.delta = end - start;
    g.cached.fill(false);
    g.shape[14] = push;
    g.shape[15] = pump;
}
#[inline]
fn norm(x: f64, z: f64) -> f64 {
    (x * x + z * z).sqrt()
}
impl Wheel {
    #[inline]
    fn cell(&self, p: Point) -> Option<usize> {
        let col = p.x.floor() as i32 + self.half;
        let row = p.z.floor() as i32 + self.half;
        if col < 0 || col >= self.side || row < 0 || row >= self.side {
            None
        } else {
            Some((row * self.side + col) as usize)
        }
    }
    fn blade(&self, w: &mut Point, r: f64, c: f64, s: f64, travel: f64, dt: f64) -> bool {
        let [radius, start, length, thickness, tip_thickness, bend, hub, _, entry_x, entry_z, entry_cos, exit_x, exit_z, exit_cos, push, pump] =
            self.shape;
        let sq = w.x * w.x + w.z * w.z;
        let tip = start + length;
        if sq > (tip + r + thickness * 0.5).powi(2) {
            return false;
        }
        let radial = sq.sqrt();
        if radial < hub + r {
            if radial > 1e-6 {
                w.x *= (hub + r) / radial;
                w.z *= (hub + r) / radial;
            } else {
                w.x = 0.;
                w.z = hub + r;
            }
        }
        let mut p = Point {
            x: c * w.x - s * w.z,
            z: s * w.x + c * w.z,
        };
        let Some(mut cell) = self.cell(p) else {
            return false;
        };
        let mut mask = self.mask[cell];
        if mask == 0 {
            return false;
        }
        let in_exit = w.x * exit_x + w.z * exit_z > radial * exit_cos;
        let in_entry = w.x * entry_x + w.z * entry_z > radial * entry_cos;
        let flow = if radial >= 0.5 * radius {
            i32::from(in_exit) - i32::from(in_entry)
        } else {
            0
        } as f64;
        let mut slide = push * dt + pump * travel;
        if bend < 0. {
            slide = slide.min(0.75 * travel)
        }
        let half = (thickness
            + (tip_thickness - thickness) * ((radial - start) / length).clamp(0., 1.))
            * 0.5;
        let mut hit = false;
        while mask != 0 {
            let run = mask.trailing_zeros() as usize;
            mask &= mask - 1;
            let o = 6 * run;
            if p.x < (self.runs[o + 2] as f64) - r
                || p.z < (self.runs[o + 3] as f64) - r
                || p.x > (self.runs[o + 4] as f64) + r
                || p.z > (self.runs[o + 5] as f64) + r
            {
                continue;
            }
            let first = self.runs[o] as usize;
            let end = self.runs[o + 1] as usize;
            let span = self.spans[10 * cell + run];
            let mut best = (half + r) * (half + r);
            let mut nearest = None;
            for i in
                (first + 5 * (span >> 8) as usize..first + 5 * (span & 255) as usize).step_by(5)
            {
                let x = self.chords[i] as f64;
                let z = self.chords[i + 1] as f64;
                let tx = self.chords[i + 2] as f64;
                let tz = self.chords[i + 3] as f64;
                let l = self.chords[i + 4] as f64;
                let from = if i == first {
                    (thickness.min(l)) * 0.5
                } else {
                    0.
                };
                let to = if i + 5 == end {
                    l - tip_thickness.min(l) * 0.5
                } else {
                    l
                };
                let t = ((p.x - x) * tx + (p.z - z) * tz).min(to).max(from);
                let dx = p.x - (x + t * tx);
                let dz = p.z - (z + t * tz);
                let sq = dx * dx + dz * dz;
                if sq < best {
                    best = sq;
                    nearest = Some((dx, dz, tx, tz));
                }
            }
            let Some((dx, dz, tx, tz)) = nearest else {
                continue;
            };
            hit = true;
            let distance = best.sqrt();
            let (mut nx, mut nz) = if distance > 1e-6 {
                (dx / distance, dz / distance)
            } else {
                (tz, -tx)
            };
            if flow != 0. && (nx * p.x + nz * p.z) * flow < 0. {
                let r = norm(p.x, p.z);
                let ax = -p.z / r;
                let az = p.x / r;
                let n = ax * nx + az * nz;
                let gain = (if n >= 0. { 1. } else { -1. }) / n.abs().max(0.3);
                nx = ax * gain;
                nz = az * gain;
            }
            p.x += nx * (half + r - distance);
            p.z += nz * (half + r - distance);
            let gx = (radius + 1.) * (c * exit_x - s * exit_z) - p.x;
            let gz = (radius + 1.) * (s * exit_x + c * exit_z) - p.z;
            let dir = if flow != 0. {
                flow
            } else if tx * gx + tz * gz >= 0. {
                1.
            } else {
                -((radial / radius - 0.45) / 0.25).clamp(0., 1.)
            };
            p.x += tx * slide * dir;
            p.z += tz * slide * dir;
            if let Some(next) = self.cell(p) {
                cell = next;
                mask = self.mask[cell] & !((2 << run) - 1)
            } else {
                break;
            }
        }
        if hit {
            w.x = c * p.x + s * p.z;
            w.z = c * p.z - s * p.x;
            if bend != 0. && in_exit && radial >= 0.3 * radius && travel > 0. {
                let k = 0.5 * travel / norm(w.x, w.z);
                w.x += w.x * k;
                w.z += w.z * k;
            }
        }
        hit
    }
}
#[no_mangle]
pub extern "C" fn walk(
    g: &mut Wheel,
    x: f64,
    z: f64,
    end_x: f64,
    end_z: f64,
    r: f64,
    steps: usize,
    travel: f64,
    dt: f64,
    state: u32,
) -> u32 {
    let at = steps * 33;
    if !g.cached[steps] {
        for k in 1..=steps {
            let a = g.start + g.delta * k as f64 / steps as f64;
            g.cosine[at + k] = a.cos();
            g.sine[at + k] = a.sin();
        }
        g.cached[steps] = true;
    }
    let mx = (end_x - x) / steps as f64;
    let mz = (end_z - z) / steps as f64;
    let free = g.shape[7] - r;
    let radius = g.shape[0];
    let mut p = Point { x, z };
    let mut flags = 0;
    for k in 1..=steps {
        let old = p;
        p.x += mx;
        p.z += mz;
        if g.blade(&mut p, r, g.cosine[at + k], g.sine[at + k], travel, dt) {
            flags |= 1
        }
        if free <= 0.
            || p.x * p.x + p.z * p.z >= free * free
            || old.x * old.x + old.z * old.z >= radius * radius
        {
            let crossed = unsafe { wall(p.x, p.z, old.x, old.z, state, g.out.as_mut_ptr()) };
            p.x = g.out[0];
            p.z = g.out[1];
            if state == 1 && crossed != 0 {
                flags |= 2;
                break;
            }
        }
    }
    g.out[0] = p.x;
    g.out[1] = p.z;
    flags
}

#[no_mangle]
pub extern "C" fn bodies(g: &mut Wheel, n: usize, mask: usize) -> *mut f64 {
    g.heads.resize((mask + 1) * (mask + 1), -1);
    g.bodies.resize(n, [0.; 6]);
    g.next.resize(n, -1);
    g.keys.resize(n, 0);
    g.before.resize(n, Point::default());
    g.bodies.as_mut_ptr().cast()
}
// Two Jacobi passes, as in SeparateJob. Both read the predicted poses from
// the previous pass. The second scatters its answer back to the walker slot.
#[no_mangle]
pub extern "C" fn shoulders(g: &mut Wheel, mask: i32) {
    const DIAMETER: f64 = 0.44;
    const PITCH: f64 = DIAMETER * 1.25;
    const MAX_CHECKS: usize = 96;
    let side = mask + 1;
    let bucket = |x: i32, z: i32| ((x & mask) + (z & mask) * side) as usize;
    g.heads.fill(0);
    g.before.resize(g.bodies.len(), Point::default());
    g.indexed.resize(g.bodies.len(), Point::default());
    g.order.resize(g.bodies.len(), 0);
    g.cells.resize(g.bodies.len(), (0, 0));
    for (i, b) in g.bodies.iter().enumerate() {
        if b[2] < 0. {
            continue;
        }
        let cell = ((b[0] / PITCH).floor() as i32, (b[1] / PITCH).floor() as i32);
        g.cells[i] = cell;
        let count = &mut g.heads[bucket(cell.0, cell.1)];
        g.next[i] = *count;
        *count += 1;
    }
    let mut end = 0;
    for head in &mut g.heads {
        end += *head;
        *head = end;
    }
    for (i, b) in g.bodies.iter().enumerate() {
        if b[2] < 0. {
            continue;
        }
        let (x, z) = g.cells[i];
        let key = bucket(x, z);
        let start = if key == 0 { 0 } else { g.heads[key - 1] };
        let slot = (start + g.next[i]) as usize;
        g.order[slot] = i;
        g.before[slot] = Point { x: b[0], z: b[1] };
    }
    for _ in 0..2 {
        for k in 0..end as usize {
            let i = g.order[k];
            let (cx, cz) = g.cells[i];
            let p = g.before[k];
            let priority = g.bodies[i][3];
            let mut count = MAX_CHECKS;
            let (mut dx, mut dz) = (0., 0.);
            'neighbors: for z in cz - 1..=cz + 1 {
                for x in cx - 1..=cx + 1 {
                    let key = bucket(x, z);
                    let start = if key == 0 {
                        0
                    } else {
                        g.heads[key - 1] as usize
                    };
                    let stop = (g.heads[key] as usize).min(start + count);
                    count -= stop - start;
                    for (offset, q) in g.before[start..stop].iter().enumerate() {
                        let j = start + offset;
                        if j == k {
                            continue;
                        }
                        let (mut ax, mut az) = (p.x - q.x, p.z - q.z);
                        let mut sq = ax * ax + az * az;
                        if sq >= DIAMETER * DIAMETER {
                            continue;
                        }
                        let other = g.order[j];
                        if sq < 1e-10 {
                            let hash = i
                                .min(other)
                                .wrapping_mul(0x83b58237)
                                .wrapping_add(i.max(other).wrapping_mul(0x833e3e29))
                                .wrapping_add(0x19bf);
                            let angle = (hash & 65535) as f64 * std::f64::consts::TAU / 65535.;
                            let sign = if i < other { 0.001 } else { -0.001 };
                            (ax, az) = (angle.cos() * sign, angle.sin() * sign);
                            sq = 1e-6;
                        }
                        let other_priority = g.bodies[other][3];
                        let share = if priority == other_priority {
                            0.5
                        } else if priority > other_priority {
                            0.15
                        } else {
                            0.85
                        };
                        let gain = share * (DIAMETER / sq.sqrt() - 1.);
                        dx += gain * ax;
                        dz += gain * az;
                    }
                    if count == 0 {
                        break 'neighbors;
                    }
                }
            }
            // Separation stiffness .85 and a maximum shift of .6 body radii.
            let scale = if dx * dx + dz * dz > (0.132f64 / 0.85).powi(2) {
                0.132 / (dx * dx + dz * dz).sqrt()
            } else {
                0.85
            };
            g.indexed[k] = Point {
                x: p.x + dx * scale,
                z: p.z + dz * scale,
            };
        }
        std::mem::swap(&mut g.before, &mut g.indexed);
    }
    for k in 0..end as usize {
        let b = &mut g.bodies[g.order[k]];
        b[0] = g.before[k].x;
        b[1] = g.before[k].z;
    }
}
// Cache a short list of reachable shoulders across contact iterations. A body
// moving half the padding invalidates the list before the next pass.
fn index_pairs(g: &mut Wheel, mask: i32) {
    const PITCH: f64 = 0.64;
    g.heads.fill(-1);
    g.pairs.clear();
    g.indexed.resize(g.bodies.len(), Point::default());
    for i in 0..g.bodies.len() {
        let [x, z, ..] = g.bodies[i];
        g.indexed[i] = Point { x, z };
        let cx = (x / PITCH).floor() as i32;
        let cz = (z / PITCH).floor() as i32;
        for col in cx - 1..=cx + 1 {
            for row in cz - 1..=cz + 1 {
                let mut next = g.heads[((col & mask) + (row & mask) * (mask + 1)) as usize];
                while next >= 0 {
                    let j = next as usize;
                    next = g.next[j];
                    if g.keys[j] != col + 65536 * row {
                        continue;
                    }
                    let q = g.bodies[j];
                    if (x - q[0]).powi(2) + (z - q[1]).powi(2) < PITCH * PITCH {
                        g.pairs.push([i, j])
                    }
                }
            }
        }
        let key = ((cx & mask) + (cz & mask) * (mask + 1)) as usize;
        g.keys[i] = cx + 65536 * cz;
        g.next[i] = g.heads[key];
        g.heads[key] = i as i32;
    }
}
fn relax_pairs(g: &mut Wheel) -> f64 {
    let mut overlap = 0.0f64;
    for &[i, j] in &g.pairs {
        let mut dx = g.bodies[i][0] - g.bodies[j][0];
        let mut dz = g.bodies[i][1] - g.bodies[j][1];
        let sq = dx * dx + dz * dz;
        // Converged pockets rest while the remaining blade contacts settle.
        if sq >= (0.44f64 - 0.004).powi(2) {
            continue;
        }
        let d = sq.sqrt();
        if d < 1e-6 {
            dx = ((i + j) as f64).cos();
            dz = ((i + j) as f64).sin();
        }
        overlap = overlap.max(0.44 - d);
        let gain = 0.75 * (0.44 - d) / if d < 1e-6 { 1. } else { d };
        g.bodies[i][0] += dx * gain;
        g.bodies[i][1] += dz * gain;
        g.bodies[j][0] -= dx * gain;
        g.bodies[j][1] -= dz * gain;
    }
    overlap
}
#[no_mangle]
pub extern "C" fn settle(g: &mut Wheel, mask: i32) {
    let a = g.start + g.delta;
    let c = a.cos();
    let s = a.sin();
    let r = 0.22;
    let free = g.shape[7] - r;
    let radius = g.shape[0];
    let mut rebuild = true;
    for pass in 0..32 {
        if rebuild {
            index_pairs(g, mask);
            rebuild = false;
        }
        for (p, prev) in g.bodies.iter().zip(&mut g.before) {
            prev.x = p[0];
            prev.z = p[1];
        }
        let overlap = relax_pairs(g);
        if overlap == 0. {
            break;
        }
        for i in 0..g.bodies.len() {
            let old = g.before[i];
            let [x, z, state, ..] = g.bodies[i];
            if x == old.x && z == old.z {
                continue;
            }
            let mut p = Point { x, z };
            if g.blade(&mut p, r, c, s, 0., 0.) {
                g.bodies[i][3] = 1.;
            }
            if free <= 0.
                || p.x * p.x + p.z * p.z >= free * free
                || old.x * old.x + old.z * old.z >= radius * radius
            {
                let crossed =
                    unsafe { wall(p.x, p.z, old.x, old.z, state as u32, g.out.as_mut_ptr()) };
                p.x = g.out[0];
                p.z = g.out[1];
                if state == 1. && crossed != 0 {
                    g.bodies[i][2] = 2.;
                    g.bodies[i][4] = g.out[2];
                    g.bodies[i][5] = g.out[3];
                }
            }
            g.bodies[i][0] = p.x;
            g.bodies[i][1] = p.z;
            let origin = g.indexed[i];
            if (p.x - origin.x).powi(2) + (p.z - origin.z).powi(2) >= 0.01 {
                rebuild = true;
            }
        }
        if overlap < 0.008 || pass >= 11 && overlap < 0.06 {
            break;
        }
    }
}
