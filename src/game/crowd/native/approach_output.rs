// Native views read by gameplay and the renderer. Body and queue queries do not need draw streams.
use super::{turn, Sim, TAU};

#[derive(Default)]
pub(super) struct DrawStreams {
    active: bool,
    planes: [f32; 24],
    placement: Vec<f32>,
    motion: Vec<f32>,
    gait: Vec<f32>,
    visible_inside: Vec<u32>,
    visible_edge: Vec<(usize, usize)>,
    render_slot: Vec<i32>,
    draw_ids: Vec<u32>,
    new_slots: Vec<usize>,
    visible: Vec<u32>,
}

impl DrawStreams {
    pub(super) fn add(&mut self, id: usize) {
        if self.active {
            self.render_slot.push(-2);
            self.new_slots.push(id);
        }
    }

    pub(super) fn remove(&mut self, id: usize, last: usize, station: u32) -> i32 {
        if !self.active {
            return -1;
        }
        let slot = self.render_slot.swap_remove(id);
        if slot >= 0 {
            let palette = slot as usize * 4 + 3;
            if self.gait[palette] == 0. {
                self.visible_inside[station as usize] -= 1;
            }
            self.gait[palette] = 1.;
        }
        if id != last && self.render_slot[id] == -2 {
            self.new_slots.push(id);
        }
        slot
    }
}

#[no_mangle]
pub extern "C" fn suspend_draw(s: &mut Sim) {
    s.draw.active = false;
    s.draw.new_slots.clear();
}

#[no_mangle]
pub extern "C" fn planes(s: &mut Sim) -> *mut f32 {
    s.draw.planes.as_mut_ptr()
}
#[no_mangle]
pub extern "C" fn placement(s: &Sim) -> *const f32 {
    s.draw.placement.as_ptr()
}
#[no_mangle]
pub extern "C" fn motion(s: &Sim) -> *const f32 {
    s.draw.motion.as_ptr()
}
#[no_mangle]
pub extern "C" fn by_station(s: &Sim) -> *const u32 {
    s.draw.visible.as_ptr()
}
// Publish the two ends of each visible walk once per simulation plan. A swept
// sphere keeps people entering the view between ticks in the instance stream.
#[no_mangle]
pub extern "C" fn draw_plan(
    s: &mut Sim,
    reset: bool,
    now: f32,
    dt: f32,
    ox: f32,
    oz: f32,
) -> usize {
    let draw = &mut s.draw;
    if reset || !draw.active {
        draw.active = true;
        draw.draw_ids.clear();
        draw.placement.clear();
        draw.motion.clear();
        draw.gait.clear();
        draw.visible_edge.clear();
        draw.visible_inside.fill(0);
        draw.new_slots.clear();
        draw.new_slots.extend(0..s.agents.len());
        draw.render_slot.clear();
        draw.render_slot.resize(s.agents.len(), -2);
    }
    for &i in &draw.new_slots {
        if draw.render_slot.get(i) != Some(&-2) {
            continue;
        }
        draw.render_slot[i] = -1;
        let a = &s.agents[i];
        let station = a.station as usize;
        if station >= draw.visible_inside.len() {
            draw.visible_inside.resize(station + 1, 0);
        }
        let mut edge = now < a.born + 0.6;
        let culled = draw.planes.chunks_exact(4).any(|p| {
            let base = p[3] + p[0] * ox + p[2] * oz;
            let start = base + p[0] * a.x + p[2] * a.z;
            let end = base + p[0] * a.to_x + p[2] * a.to_z;
            let extent = 0.65 * p[1] + 0.78;
            edge |= start.min(end) < 0.;
            start.max(end) < -extent
        });
        if culled {
            continue;
        }
        let slot = draw.placement.len() / 4;
        draw.render_slot[i] = slot as i32;
        draw.draw_ids.push(i as u32);
        draw.placement
            .extend_from_slice(&[a.x, a.z, a.to_x, a.to_z]);
        draw.motion
            .extend_from_slice(&[a.yaw, a.turn, a.phase, dt * a.speed.min(4.) * 4.8]);
        draw.gait.extend_from_slice(&[
            a.last_gait / 1.3,
            a.gait / 1.3,
            a.born,
            if edge { 0.5 } else { 0. },
        ]);
        if edge {
            draw.visible_edge.push((slot, station));
        } else {
            draw.visible_inside[station] += 1;
        }
    }
    draw.new_slots.clear();
    draw.placement.len() / 4
}
#[no_mangle]
pub extern "C" fn draw_ids(s: &Sim) -> *const u32 {
    s.draw.draw_ids.as_ptr()
}
#[no_mangle]
pub extern "C" fn draw_row(s: &Sim, id: usize) -> i32 {
    s.draw.render_slot[id]
}
#[no_mangle]
pub extern "C" fn gait(s: &Sim) -> *const f32 {
    s.draw.gait.as_ptr()
}

#[no_mangle]
pub extern "C" fn count_visible(s: &mut Sim, t: f32, now: f32, ox: f32, oz: f32) -> usize {
    let draw = &mut s.draw;
    draw.visible.clone_from(&draw.visible_inside);
    for &(slot, station) in &draw.visible_edge {
        let at = slot * 4;
        if draw.gait[at + 3] == 1. {
            continue;
        }
        let path = &draw.placement[at..at + 4];
        let fade = ((now - draw.gait[at + 2]) / 0.6).clamp(0., 1.);
        let scale = fade * fade * (3. - 2. * fade);
        if scale < 0.001 {
            continue;
        }
        let x = ox + path[0] + t * (path[2] - path[0]);
        let z = oz + path[1] + t * (path[3] - path[1]);
        if draw
            .planes
            .chunks_exact(4)
            .all(|p| p[0] * x + p[1] * 0.65 * scale + p[2] * z + p[3] >= -0.78 * scale)
        {
            draw.visible[station] += 1;
        }
    }
    draw.visible.iter().map(|n| *n as usize).sum()
}

#[no_mangle]
pub extern "C" fn station_count(s: &Sim) -> usize {
    s.draw.visible.len()
}

#[no_mangle]
pub extern "C" fn doors(s: &Sim) -> *const u32 {
    s.candidates.as_ptr()
}
#[no_mangle]
pub extern "C" fn door_count(s: &Sim) -> usize {
    s.candidates.len()
}
#[no_mangle]
pub extern "C" fn nearby(s: &Sim) -> usize {
    s.near
}
#[no_mangle]
pub extern "C" fn waiting(s: &Sim) -> usize {
    s.waiting
}
#[no_mangle]
pub extern "C" fn pose(s: &mut Sim, i: usize, t: f32, dt: f32) -> *const f32 {
    let a = s.agents[i];
    s.pose = [
        a.x + (a.to_x - a.x) * t,
        a.z + (a.to_z - a.z) * t,
        turn(a.yaw + t * a.turn),
        (a.phase + t * dt * a.speed.min(4.) * 4.8) % TAU,
        a.speed,
        a.last_gait + t * (a.gait - a.last_gait),
        a.vx,
        a.vz,
        a.x,
        a.z,
    ];
    s.pose.as_ptr()
}
