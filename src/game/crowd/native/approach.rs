// Station-to-door pedestrian simulation. Rebuild with tools/build-walker-sim.sh.
mod approach_output;
use approach_output::DrawStreams;
use std::f32::consts::{PI, TAU};

const DIAMETER: f32 = 0.44;
const QUEUE_DEPTH: f32 = 15.;
const ENTRY_DEPTH: f32 = 4.;
const CELL: f32 = 0.56;
const SIDE: i32 = 512;
const EMPTY: i32 = -1;

#[derive(Clone, Copy, Default)]
#[repr(C)]
pub struct Agent {
    x: f32,
    z: f32,
    to_x: f32,
    to_z: f32,
    yaw: f32,
    turn: f32,
    phase: f32,
    speed: f32,
    vx: f32,
    vz: f32,
    pace: f32,
    lane: f32,
    born: f32,
    stopped: f32,
    gait: f32,
    last_gait: f32,
    crowd: f32,
    station: u32,
    next: i32,
    cell: usize,
    plan_index: usize,
}

#[derive(Default)]
pub struct Sim {
    lane_load: Vec<u32>,
    lane_step: Vec<i32>,
    agents: Vec<Agent>,
    heads: Vec<i32>,
    first: Vec<[f32; 2]>,
    second: Vec<[f32; 2]>,
    obstacle_heads: Vec<i32>,
    obstacles: Vec<(f32, f32, i32)>,
    offsets: Vec<u32>,
    cursor: Vec<u32>,
    order: Vec<usize>,
    bins: Vec<usize>,
    density: Vec<u16>,
    contacts: Vec<f32>,
    candidates: Vec<u32>,
    near: usize,
    waiting: usize,
    nav: Vec<u8>,
    left: i32,
    top: i32,
    width: i32,
    height: i32,
    lanes: Vec<f32>,
    draw: DrawStreams,
    pose: [f32; 10],
    neighbors: [u32; 32],
}
#[no_mangle]
pub extern "C" fn create() -> *mut Sim {
    Box::into_raw(Box::new(Sim {
        heads: vec![EMPTY; (SIDE * SIDE) as usize],
        obstacle_heads: vec![EMPTY; (SIDE * SIDE) as usize],
        offsets: vec![0; (SIDE * SIDE + 1) as usize],
        cursor: vec![0; (SIDE * SIDE) as usize],
        density: vec![0; (256 * 256) as usize],
        ..Sim::default()
    }))
}
#[inline]
fn cell(x: i32, z: i32) -> usize {
    ((z & (SIDE - 1)) * SIDE + (x & (SIDE - 1))) as usize
}
#[inline]
fn bin(x: f32) -> i32 {
    (x / CELL).floor() as i32
}
#[inline]
fn norm(x: f32, z: f32) -> f32 {
    (x * x + z * z).sqrt()
}
#[inline]
fn turn(mut angle: f32) -> f32 {
    if angle > PI {
        angle -= TAU
    } else if angle < -PI {
        angle += TAU
    }
    angle
}
fn nav_cell(s: &Sim, x: f32, z: f32) -> Option<usize> {
    let ix = (x * 2.).floor() as i32 - s.left;
    let iz = (z * 2.).floor() as i32 - s.top;
    if ix >= 0 && iz >= 0 && ix < s.width && iz < s.height {
        Some((iz * s.width + ix) as usize)
    } else {
        None
    }
}
fn solid(s: &Sim, x: f32, z: f32) -> bool {
    nav_cell(s, x, z).is_some_and(|i| s.nav[i] & 16 != 0)
}
#[no_mangle]
pub extern "C" fn layout(s: &mut Sim, left: i32, top: i32, width: i32, height: i32) -> *mut u8 {
    s.left = left;
    s.top = top;
    s.width = width;
    s.height = height;
    s.nav.resize((width * height) as usize, 0);
    s.nav.as_mut_ptr()
}
#[no_mangle]
pub extern "C" fn set_lanes(s: &mut Sim, count: usize) -> *mut f32 {
    s.lanes.resize(count * 2, 0.);
    s.lanes.as_mut_ptr()
}
#[no_mangle]
pub extern "C" fn add(
    s: &mut Sim,
    x: f32,
    z: f32,
    yaw: f32,
    phase: f32,
    pace: f32,
    lane: f32,
    station: usize,
    born: f32,
) -> usize {
    let id = s.agents.len();
    s.draw.add(id);
    let c = cell(bin(x), bin(z));
    s.agents.push(Agent {
        x,
        z,
        to_x: x,
        to_z: z,
        yaw,
        phase,
        pace,
        lane,
        born,
        station: station as u32,
        cell: c,
        next: s.heads[c],
        plan_index: usize::MAX,
        ..Agent::default()
    });
    s.heads[c] = id as i32;
    id
}
fn replace_link(s: &mut Sim, id: usize, replacement: i32) {
    let c = s.agents[id].cell;
    let mut index = s.heads[c];
    if index == id as i32 {
        s.heads[c] = replacement;
        return;
    }
    while index >= 0 {
        let a = &mut s.agents[index as usize];
        if a.next == id as i32 {
            a.next = replacement;
            return;
        }
        index = a.next;
    }
}
#[no_mangle]
pub extern "C" fn remove(s: &mut Sim, id: usize) -> i32 {
    let last = s.agents.len() - 1;
    replace_link(s, id, s.agents[id].next);
    if id != last {
        replace_link(s, last, id as i32)
    }
    let slot = s.draw.remove(id, last, s.agents[id].station);
    s.agents.swap_remove(id);
    slot
}
#[no_mangle]
pub extern "C" fn clear_obstacles(s: &mut Sim) {
    for &(x, z, _) in &s.obstacles {
        s.obstacle_heads[cell(bin(x), bin(z))] = EMPTY
    }
    s.obstacles.clear();
}
#[no_mangle]
pub extern "C" fn obstacle(s: &mut Sim, x: f32, z: f32) {
    let c = cell(bin(x), bin(z));
    let next = s.obstacle_heads[c];
    s.obstacle_heads[c] = s.obstacles.len() as i32;
    s.obstacles.push((x, z, next));
}
#[no_mangle]
pub extern "C" fn room(s: &Sim, x: f32, z: f32, px: f32, pz: f32, r: f32, t: f32) -> u32 {
    let reach = r + 0.58;
    for cz in bin(z - reach)..=bin(z + reach) {
        for cx in bin(x - reach)..=bin(x + reach) {
            let mut id = s.heads[cell(cx, cz)];
            while id >= 0 {
                let a = &s.agents[id as usize];
                id = a.next;
                let ax = a.x + (a.to_x - a.x) * t;
                let az = a.z + (a.to_z - a.z) * t;
                let mut sq = (ax - x) * (ax - x) + (az - z) * (az - z);
                if x == px && z == pz {
                    // A new arrival occupies its landing throughout the current
                    // interpolation segment. Check the walker's remaining stride.
                    let dx = a.to_x - ax;
                    let dz = a.to_z - az;
                    let u = (((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz).max(1e-10))
                        .clamp(0., 1.);
                    sq = (ax + u * dx - x).powi(2) + (az + u * dz - z).powi(2);
                }
                if sq < r * r
                    && (x == px && z == pz || sq < (ax - px) * (ax - px) + (az - pz) * (az - pz))
                {
                    return 0;
                }
            }
        }
    }
    1
}
#[inline]
fn correction(x: f32, z: f32, other: [f32; 2], share: f32, i: usize, j: usize) -> [f32; 2] {
    let dx = x - other[0];
    let dz = z - other[1];
    let squared = dx * dx + dz * dz;
    if squared >= DIAMETER * DIAMETER {
        return [0., 0.];
    }
    if squared < 1e-12 {
        let hash = i
            .min(j)
            .wrapping_mul(0x83b58237)
            .wrapping_add(i.max(j).wrapping_mul(0x833e3e29))
            .wrapping_add(0x19bf);
        let a = (hash & 65535) as f32 * (TAU / 65535.);
        let length = (DIAMETER - 0.001) * share * if i < j { -1. } else { 1. };
        return [a.cos() * length, a.sin() * length];
    }
    let d = squared.sqrt();
    let gain = (DIAMETER - d) * share / d;
    [dx * gain, dz * gain]
}
#[inline]
fn coarse(x: i32, z: i32) -> usize {
    (((z + 128) & 255) * 256 + ((x + 128) & 255)) as usize
}
fn separate(
    offsets: &[u32],
    bins: &[usize],
    obs: &[(f32, f32, i32)],
    obs_heads: &[i32],
    input: &[[f32; 2]],
    output: &mut [[f32; 2]],
    contacts: &mut [f32],
    begin: usize,
    end: usize,
) {
    for i in begin..end {
        let [x, z] = input[i];
        let mut dx = 0.;
        let mut dz = 0.;
        let mut touch = 0.;
        let mut budget = 96;
        let c = bins[i] as i32;
        let cx = c & (SIDE - 1);
        let cz = c / SIDE;
        for row in cz - 1..=cz + 1 {
            let row_base = (row & (SIDE - 1)) * SIDE;
            let edge = cx == 0 || cx == SIDE - 1;
            for part in 0..if edge { 3 } else { 1 } {
                let left = if edge {
                    (cx + part - 1) & (SIDE - 1)
                } else {
                    cx - 1
                };
                let width = if edge { 1 } else { 3 };
                let begin = offsets[(row_base + left) as usize] as usize;
                let finish =
                    (offsets[(row_base + left + width) as usize] as usize).min(begin + budget);
                for (offset, &position) in input[begin..finish].iter().enumerate() {
                    let j = begin + offset;
                    if j == i {
                        continue;
                    }
                    let ax = x - position[0];
                    let az = z - position[1];
                    let d2 = ax * ax + az * az;
                    if d2 < 0.50 * 0.50 {
                        touch += 1.
                    }
                    if d2 >= DIAMETER * DIAMETER {
                        continue;
                    }
                    let v = correction(x, z, position, 0.5, i, j);
                    dx += v[0];
                    dz += v[1];
                }
                budget -= finish - begin;
            }
            for col in cx - 1..=cx + 1 {
                let mut k = obs_heads[cell(col, row)];
                while k >= 0 {
                    let (ox, oz, n) = obs[k as usize];
                    k = n;
                    let v = correction(x, z, [ox, oz], 1., i, input.len() + 1);
                    dx += v[0];
                    dz += v[1];
                }
            }
        }
        let strength = 0.85f32.min(0.132 / norm(dx, dz).max(1e-8));
        output[i] = [x + dx * strength, z + dz * strength];
        contacts[i] = touch;
    }
}
const NAV_X: [f32; 8] = [
    1.,
    0.,
    -1.,
    0.,
    0.70710677,
    -0.70710677,
    -0.70710677,
    0.70710677,
];
const NAV_Z: [f32; 8] = [
    0.,
    1.,
    0.,
    -1.,
    0.70710677,
    0.70710677,
    -0.70710677,
    -0.70710677,
];
#[no_mangle]
pub extern "C" fn snapshot(s: &mut Sim, live: &mut Sim) {
    for (i, a) in live.agents.iter_mut().enumerate() {
        a.plan_index = i
    }
    s.agents.clone_from(&live.agents);
}
#[no_mangle]
pub extern "C" fn prepare_snapshot(s: &mut Sim) {
    let count = s.agents.len();
    s.first.resize(count, [0.; 2]);
    s.second.resize(count, [0.; 2]);
    s.offsets.fill(0);
    s.density.fill(0);
    s.contacts.resize(count, 0.);
    s.order.resize(count, 0);
    s.bins.resize(count, 0);
    for a in &s.agents {
        let c = coarse((a.to_x / 1.5).floor() as i32, (a.to_z / 1.5).floor() as i32);
        s.density[c] = s.density[c].saturating_add(1)
    }
    s.near = 0;
    s.waiting = 0;
}
#[no_mangle]
pub extern "C" fn predict(
    s: &mut Sim,
    dt: f32,
    lip: f32,
    width: f32,
    entry: f32,
    speed: f32,
    entry_pace: f32,
) {
    let count = s.agents.len();
    let band = lip + ENTRY_DEPTH;
    let lanes = s.lanes.len() / 2;
    s.lane_load.resize(lanes, 0);
    s.lane_load.fill(0);
    s.lane_step.resize(lanes, 0);
    for a in &s.agents {
        if a.to_x * a.to_x + a.to_z * a.to_z >= band * band {
            continue;
        }
        let offset = turn(a.to_z.atan2(a.to_x) - entry);
        if offset.abs() < width * 0.5 {
            let lane = (((offset / width + 0.5) * lanes as f32) as usize).min(lanes - 1);
            s.lane_load[lane] += 1;
        }
    }
    let density = |i: usize| {
        let a = i.saturating_sub(2);
        let b = (i + 3).min(lanes);
        s.lane_load[a..b].iter().sum::<u32>() as f32 / (b - a) as f32
    };
    for i in 0..lanes {
        let mut best = density(i) - 0.6;
        s.lane_step[i] = 0;
        for j in i.saturating_sub(9)..(i + 10).min(lanes) {
            let cost = density(j) + 0.18 * (i.abs_diff(j) as f32);
            if cost < best {
                best = cost;
                s.lane_step[i] = j as i32 - i as i32
            }
        }
    }
    for i in 0..count {
        let a = s.agents[i];
        let x = a.to_x;
        let z = a.to_z;
        let r = norm(x, z);
        let lane = (((a.lane + 1.) * 0.5 * lanes as f32) as usize).min(lanes - 1);
        let mut gx = s.lanes[lane * 2];
        let mut gz = s.lanes[lane * 2 + 1];
        let near = r < band;
        if near {
            s.near += 1
        }
        let mut at_mouth = false;
        if r < lip + 16. {
            let offset = turn(z.atan2(x) - entry);
            if offset.abs() < width * 0.5 {
                at_mouth = r < lip + 2.;
                // Keep striding across the threshold until wheel physics takes this body.
                let target = if near { lip * 0.42 } else { lip };
                gx = x * target / r.max(0.001);
                gz = z * target / r.max(0.001);
                if near && r > lip + 0.7 {
                    let lane = (((offset / width + 0.5) * lanes as f32) as usize).min(lanes - 1);
                    let room = (r - lip) * 0.9;
                    let side = (s.lane_step[lane] as f32 * 0.53).clamp(-room, room);
                    if side != 0. {
                        let angle =
                            entry + (offset + side / lip).clamp(-width * 0.499, width * 0.499);
                        gx = target * angle.cos();
                        gz = target * angle.sin();
                    }
                }
            }
        }
        let dx = gx - x;
        let dz = gz - z;
        let goal_distance = norm(dx, dz);
        let inv = 1. / goal_distance.max(0.0001);
        let mut ux = dx * inv;
        let mut uz = dz * inv;
        if let Some(c) = nav_cell(s, x, z) {
            let dir = (s.nav[c] & 15) as usize;
            if !at_mouth
                && dir >= 1
                && dir <= 8
                && (s.nav[c] & 32 != 0
                    || solid(s, x + ux * 1.2, z + uz * 1.2)
                    || solid(s, x + ux * 2.4, z + uz * 2.4))
            {
                ux = NAV_X[dir - 1];
                uz = NAV_Z[dir - 1];
                if s.nav[c] & (64 | 128) != 0 {
                    // Aim through the next tile's center. A parallel diagonal can
                    // otherwise graze the same blocked corner on every plan.
                    let tx = ((x * 2.).floor() + 0.5 + ux.round()) * 0.5;
                    let tz = ((z * 2.).floor() + 0.5 + uz.round()) * 0.5;
                    let inv = 1. / norm(tx - x, tz - z).max(0.001);
                    ux = (tx - x) * inv;
                    uz = (tz - z) * inv;
                }
            }
        }
        let pace = (speed * a.pace * if near { entry_pace } else { 1. }).min(9.);
        let col = (x / 1.5).floor() as i32;
        let row = (z / 1.5).floor() as i32;
        let east = s.density[coarse(col + 1, row)] as f32;
        let west = s.density[coarse(col - 1, row)] as f32;
        let north = s.density[coarse(col, row + 1)] as f32;
        let south = s.density[coarse(col, row - 1)] as f32;
        let load = (((east + west + north + south) * 0.25 - 3.) * 0.25).clamp(0., 1.);
        let mut fx = (west - east) * 0.2 * load;
        let mut fz = (south - north) * 0.2 * load;
        let flow = (1.2 / norm(fx, fz).max(0.001)).min(1.);
        fx *= flow;
        fz *= flow;
        let queue = if r < lip + QUEUE_DEPTH {
            1.
        } else {
            (1. - (a.crowd - 2.) / 5.).clamp(0., 1.)
        };
        let pace = pace.min(goal_distance / dt);
        let ease = (5. * dt).min(1.);
        let vx = a.vx + ((ux * pace * queue + fx) - a.vx) * ease;
        let vz = a.vz + ((uz * pace * queue + fz) - a.vz) * ease;
        let pred = [x + dt * vx, z + dt * vz];
        let c = cell(bin(pred[0]), bin(pred[1]));
        let b = &mut s.agents[i];
        b.x = x;
        b.z = z;
        b.to_x = pred[0];
        b.to_z = pred[1];
        b.yaw = turn(b.yaw + b.turn);
        b.phase = (b.phase + dt * 4.8 * b.speed.min(4.)) % TAU;
        b.cell = c;
        s.offsets[c + 1] += 1;
    }
    let grid_size = s.cursor.len();
    let mut total = 0;
    for c in 0..grid_size {
        s.cursor[c] = total;
        total += s.offsets[c + 1];
        s.offsets[c + 1] = total
    }
    for (i, a) in s.agents.iter().enumerate() {
        let j = s.cursor[a.cell] as usize;
        s.cursor[a.cell] += 1;
        s.order[j] = i;
        s.bins[j] = a.cell;
        s.first[j] = [a.to_x, a.to_z];
    }
}
#[no_mangle]
pub extern "C" fn relax(s: &mut Sim, pass: usize, part: usize, parts: usize) {
    let count = s.agents.len();
    let begin = count * part / parts;
    let end = count * (part + 1) / parts;
    if pass == 0 {
        separate(
            &s.offsets,
            &s.bins,
            &s.obstacles,
            &s.obstacle_heads,
            &s.first,
            &mut s.second,
            &mut s.contacts,
            begin,
            end,
        )
    } else {
        separate(
            &s.offsets,
            &s.bins,
            &s.obstacles,
            &s.obstacle_heads,
            &s.second,
            &mut s.first,
            &mut s.contacts,
            begin,
            end,
        )
    }
}
#[no_mangle]
pub extern "C" fn finish(s: &mut Sim, dt: f32, lip: f32, part: usize, parts: usize) {
    let count = s.agents.len();
    for j in count * part / parts..count * (part + 1) / parts {
        let i = s.order[j];
        let a = s.agents[i];
        let [mut x, mut z] = s.first[j];
        s.agents[i].crowd = s.contacts[j];
        let r = norm(x, z);
        if r < lip && r > 0. {
            x *= lip / r;
            z *= lip / r
        }
        // A gangway or a manager's clearance can share a blocked cell with the bank.
        // A released walker may leave that cell onto land, never further into water.
        let dest_cell = nav_cell(s, x, z);
        let destination = dest_cell.map_or(0, |cell| s.nav[cell]);
        // Once awake, a boundary passenger must be able to move within their
        // starting tile toward its clear neighbour. Keep the bank closed to entrants.
        let blocked_bank = destination & 64 != 0
            && !nav_cell(s, a.x, a.z).is_some_and(|from| {
                let dir = (s.nav[from] & 15) as usize;
                if s.nav[from] & 64 == 0 || !(1..=4).contains(&dir) {
                    return false;
                }
                let dx = NAV_X[dir - 1];
                let dz = NAV_Z[dir - 1];
                let next = from as i32 + dx as i32 + s.width * dz as i32;
                (dest_cell == Some(from) || dest_cell == Some(next as usize))
                    && (x - a.x) * dx + (z - a.z) * dz > 0.
            });
        if blocked_bank || (destination & 16 != 0 && !solid(s, a.x, a.z)) {
            if !solid(s, x, a.z) {
                z = a.z
            } else if !solid(s, a.x, z) {
                x = a.x
            } else {
                x = a.x;
                z = a.z
            }
        }

        let r = norm(x, z);
        if r < lip && r > 0. {
            x *= lip / r;
            z *= lip / r
        }
        // Body contacts were solved on the predicted positions in relax().
        // Testing the corrected stride against old positions would stop a
        // follower from stepping into the space its neighbour just vacated.
        let b = &mut s.agents[i];
        b.to_x = x;
        b.to_z = z;
        b.vx = (x - a.x) / dt;
        b.vz = (z - a.z) / dt;
        b.speed = norm(b.vx, b.vz);
        let gain = 9. / b.speed.max(9.);
        b.vx *= gain;
        b.vz *= gain;
        b.last_gait = b.gait;
        b.gait += (b.speed.min(1.3) - b.gait).clamp(-13. * dt, 13. * dt);
        b.turn = if b.speed > 0.08 {
            turn((-b.vx).atan2(-b.vz) - b.yaw) * (14. * dt).min(1.)
        } else {
            0.
        };
        b.stopped = if b.speed < 0.12 { b.stopped + dt } else { 0. };
        if b.stopped > 0.55 {
            s.waiting += 1
        }
    }
}
#[no_mangle]
pub extern "C" fn agent_size() -> usize {
    std::mem::size_of::<Agent>()
}
#[no_mangle]
pub extern "C" fn resize_agents(s: &mut Sim, count: usize) -> *mut Agent {
    s.agents.resize(count, Agent::default());
    s.agents.as_mut_ptr()
}
#[no_mangle]
pub extern "C" fn counters(s: &mut Sim, near: usize, waiting: usize) {
    s.near = near;
    s.waiting = waiting;
}
#[no_mangle]
pub extern "C" fn rebase(s: &mut Sim, t: f32, dt: f32) {
    s.heads.fill(EMPTY);
    for (id, a) in s.agents.iter_mut().enumerate() {
        a.x += (a.to_x - a.x) * t;
        a.z += (a.to_z - a.z) * t;
        a.to_x = a.x;
        a.to_z = a.z;
        a.yaw = turn(a.yaw + a.turn * t);
        a.turn = 0.;
        a.phase = (a.phase + t * dt * a.speed.min(4.) * 4.8) % TAU;
        a.cell = cell(bin(a.x), bin(a.z));
        a.next = s.heads[a.cell];
        s.heads[a.cell] = id as i32;
    }
    s.candidates.clear();
}
#[no_mangle]
pub extern "C" fn commit(live: &mut Sim, plan: &Sim, lip: f32, width: f32, entry: f32) {
    live.heads.fill(EMPTY);
    live.candidates.clear();
    live.near = plan.near;
    live.waiting = plan.waiting;
    for (id, a) in live.agents.iter_mut().enumerate() {
        if let Some(next) = plan.agents.get(a.plan_index) {
            *a = *next
        }
        let c = cell(bin((a.x + a.to_x) * 0.5), bin((a.z + a.to_z) * 0.5));
        a.cell = c;
        a.next = live.heads[c];
        live.heads[c] = id as i32;
        let r = a.to_x * a.to_x + a.to_z * a.to_z;
        if r < (lip + ENTRY_DEPTH + 0.02).powi(2)
            && turn(a.to_z.atan2(a.to_x) - entry).abs() < width * 0.5 + 0.01
        {
            live.candidates.push(id as u32);
        }
    }
    protect_arrivals(live);
}
// The worker's snapshot predates arrivals in the last planning interval.
fn protect_arrivals(s: &mut Sim) {
    for id in 0..s.agents.len() {
        let fresh = s.agents[id];
        if fresh.plan_index != usize::MAX {
            continue;
        }
        let extent = DIAMETER + 0.75;
        for row in bin(fresh.z - extent)..=bin(fresh.z + extent) {
            for col in bin(fresh.x - extent)..=bin(fresh.x + extent) {
                let mut next = s.heads[cell(col, row)];
                while next >= 0 {
                    let q = &mut s.agents[next as usize];
                    next = q.next;
                    if q.plan_index == usize::MAX {
                        continue;
                    }
                    let ax = q.x - fresh.x;
                    let az = q.z - fresh.z;
                    let dx = q.to_x - q.x;
                    let dz = q.to_z - q.z;
                    let towards = ax * dx + az * dz;
                    if towards >= 0. {
                        continue;
                    }
                    let free = (ax * ax + az * az - DIAMETER * DIAMETER).max(0.);
                    let disc = towards * towards - (dx * dx + dz * dz) * free;
                    if disc > 0. {
                        let t = free / (-towards + disc.sqrt());
                        if t < 1. {
                            q.to_x = q.x + t * dx;
                            q.to_z = q.z + t * dz;
                            q.vx *= t;
                            q.vz *= t;
                            q.speed *= t;
                        }
                    }
                }
            }
        }
    }
}

// Gameplay proximity queries use the existing street hash. Even a pathological pile in
// one cell cannot turn a neighborhood query into a scan of the entire packed simulation.
#[no_mangle]
pub extern "C" fn neighbors(s: &mut Sim, x: f32, z: f32, radius: f32, t: f32) -> usize {
    let reach = radius.min(2.) + 0.58;
    let mut count = 0;
    let mut inspected = 0;
    for cz in bin(z - reach)..=bin(z + reach) {
        for cx in bin(x - reach)..=bin(x + reach) {
            let mut id = s.heads[cell(cx, cz)];
            while id >= 0 {
                let a = &s.agents[id as usize];
                let dx = a.x + (a.to_x - a.x) * t - x;
                let dz = a.z + (a.to_z - a.z) * t - z;
                if dx * dx + dz * dz <= radius * radius {
                    s.neighbors[count] = id as u32;
                    count += 1;
                    if count == s.neighbors.len() {
                        return count;
                    }
                }
                inspected += 1;
                if inspected >= 96 {
                    return count;
                }
                id = a.next;
            }
        }
    }
    count
}
#[no_mangle]
pub extern "C" fn neighbor_ids(s: &Sim) -> *const u32 {
    s.neighbors.as_ptr()
}
