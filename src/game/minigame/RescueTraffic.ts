import { drumPace } from '../crowd/walkingPace';
import { advanceWalkPhase } from '../crowd/bakedWalk';
import type { RescueActor, RescuePuzzle } from './RescuePuzzle';
import { RescueCrowdSpacing, rescuePersonalSpace } from './RescueCrowdSpacing';
import { rescueTarget } from './RescueEncounters';
import { RescueRoomNavigation } from './RescueRoomNavigation';
import { rescueGroupCount, rescueRoomFloor } from './RescueLayout';
import { rescueAdmission, rescueDeparturePort, rescueExitAccepts, rescueExits, type RescueOutlet } from './RescueRoutes';

export const rescueMouthHalfAngle = .4;
export const rescueBodyRadius = .24;
/** Between a waiting person and the middle of the glass. */
const glassGap = .42;
const quarter = Math.PI / 2;
const wrap = (angle: number) => Math.atan2(Math.sin(angle), Math.cos(angle));
const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value));
const pocketIndex = (angle: number) => (Math.round(angle / quarter) % 4 + 4) % 4;

/** Mouth admission, reserved compartment places and independent walking, following the campaign crowd model. */
export class RescueTraffic {
  private readonly exits;
  private readonly admits;
  private readonly rooms;
  private readonly dens;
  private readonly sourceRooms;
  private readonly bladeClearance: number;
  private readonly rimInset: number;
  private readonly spacing: RescueCrowdSpacing;

  constructor(private readonly puzzle: RescuePuzzle, wingThickness: number, wallThickness: number) {
    this.rooms = puzzle.layout.rooms.map(room => new RescueRoomNavigation(room));
    this.dens = puzzle.layout.rooms.map(room => room.woodenDoor && new RescueRoomNavigation({ floor: [room.woodenDoor.den] }));
    this.exits = rescueExits(puzzle.layout).map(exit => ({ center: exit.center, serial: 0,
      people: rescueGroupCount(puzzle.layout, group => rescueExitAccepts(puzzle.layout, exit, group)) }));
    this.admits = rescueAdmission(puzzle.layout);
    this.sourceRooms = puzzle.layout.wheels.map((_, i) => puzzle.layout.rooms.findIndex(room => room.kind === 'people' && room.wheel === i));
    this.bladeClearance = rescueBodyRadius + wingThickness / 2 + .025;
    this.rimInset = rescueBodyRadius + wallThickness / 2 + .025;
    this.spacing = new RescueCrowdSpacing(puzzle, actor => this.constrain(actor));
  }

  /** From here the den, its neck and the room are one floor for pursuit and walls alike. */
  openWoodenDoor(index: number) {
    const room = this.puzzle.layout.rooms[index], door = room.woodenDoor!;
    const x = (door.passage[0] + door.passage[2]) / 2;
    this.rooms[index] = new RescueRoomNavigation({ floor: rescueRoomFloor(room), corners: [...(room.corners ?? []),
      [x, door.passage[1] + rescueBodyRadius + .02], [x, door.passage[3] - rescueBodyRadius - .02]] });
  }

  /** The closed glass door this person is waiting behind. Zombies never wait. */
  private holding(actor: RescueActor, x = actor.x, z = actor.z) {
    if (actor.zombie || actor.area === 'wheel' || actor.area === 'exit') return undefined;
    for (const door of this.puzzle.glassDoors)
      if (door.room === actor.room && !door.opened && door.before(x, z) > 0) return door;
    return undefined;
  }

  private pound(actor: RescueActor, dt: number) {
    const door = this.puzzle.layout.rooms[actor.room].woodenDoor!, columns = door.columns;
    const x = (door.passage[0] + door.passage[2]) / 2 + (actor.slot % columns - (columns - 1) / 2) * .64;
    actor.encounterAge = this.puzzle.woodenDoors.find(item => item.room === actor.room)!.age + actor.slot * .17;
    this.move(actor, x, door.den[3] - rescueBodyRadius - .02 - Math.floor(actor.slot / columns) * .62, this.puzzle.layout.walkSpeed * dt);
  }

  private move(actor: RescueActor, x: number, z: number, stride: number) {
    const dx = x - actor.x, dz = z - actor.z, distance = Math.hypot(dx, dz);
    const share = distance ? Math.min(1, stride / distance) : 1;
    actor.x += dx * share; actor.z += dz * share;
    return distance <= stride;
  }

  private vacancy(wheel: number, pocket: number, zombie: boolean, lane: number) {
    for (let i = 0; i < this.puzzle.layout.capacity; i++) {
      const slot = i < 2 ? i * 2 + lane : (i - 2) * 2 + 1 - lane;
      let occupied = false;
      for (const actor of this.puzzle.actors) if (actor.state === 'walking' && actor.area === 'wheel'
        && actor.wheel === wheel && actor.pocket === pocket && actor.slot === slot && actor.zombie === zombie) { occupied = true; break; }
      if (!occupied) return slot;
    }
    return -1;
  }

  private queue(actor: RescueActor, dt: number) {
    if (actor.breached && rescueTarget(actor, this.puzzle)) { actor.motion = 'hunt'; this.hunt(actor, dt); return; }
    const glass = this.holding(actor);
    if (glass) {
      const back = glassGap + actor.queueRank * .64, side = actor.lane ? .36 : -.36;
      this.move(actor, glass.x + glass.ux * back - glass.uz * side, glass.z + glass.uz * back + glass.ux * side,
        this.puzzle.layout.walkSpeed * dt);
      return;
    }
    const wheel = actor.queueWheel, port = actor.queuePort;
    const layout = this.puzzle.layout.wheels[wheel], rotor = this.puzzle.wheels[wheel];
    const angle = port * quarter + (actor.lane ? .12 : -.12);
    const radius = layout.radius + this.rimInset + actor.queueRank * .64;
    if (!this.move(actor, layout.center[0] + Math.sin(angle) * radius,
      layout.center[1] - Math.cos(angle) * radius, this.puzzle.layout.walkSpeed * dt) || actor.queueRank > 0) return;
    // An exposed occupied pocket does not protect its people from an approaching zombie.
    const pocket = pocketIndex(angle - rotor.angle), slot = this.vacancy(wheel, pocket, actor.zombie, actor.lane);
    const margin = Math.asin(this.bladeClearance / (layout.radius - this.rimInset));
    if (slot < 0 || Math.abs(wrap(angle - rotor.angle - pocket * quarter)) > quarter / 2 - margin) return;
    actor.area = 'wheel'; actor.motion = 'entering'; actor.wheel = wheel; actor.pocket = pocket;
    actor.slot = slot; actor.port = port; actor.radial = radius; actor.across = angle;
  }

  private enter(actor: RescueActor, dt: number) {
    const layout = this.puzzle.layout.wheels[actor.wheel], wheel = this.puzzle.wheels[actor.wheel];
    const rim = layout.radius - this.rimInset, margin = Math.asin(this.bladeClearance / rim);
    const across = wrap(actor.across - wheel.angle - actor.pocket * quarter);
    if (Math.abs(across) > quarter / 2 - margin) {
      if (actor.radial <= layout.radius) {
        actor.motion = 'riding'; actor.radial = Math.min(actor.radial, rim);
        actor.across = clamp(across, -quarter / 2 + margin, quarter / 2 - margin);
        this.ride(actor, dt);
        return;
      }
      // A passing blade closes this admission lane; the person keeps their physical place outside it.
      actor.area = this.puzzle.layout.rooms[actor.room].kind;
      actor.motion = 'queue'; actor.wheel = actor.pocket = -1;
      return;
    }
    actor.radial = Math.max(rim, actor.radial - this.puzzle.layout.walkSpeed * dt);
    actor.x = layout.center[0] + Math.sin(actor.across) * actor.radial;
    actor.z = layout.center[1] - Math.cos(actor.across) * actor.radial;
    if (actor.radial === rim) { actor.motion = 'riding'; actor.across = across; }
  }

  private ride(actor: RescueActor, dt: number) {
    const layout = this.puzzle.layout.wheels[actor.wheel], wheel = this.puzzle.wheels[actor.wheel];
    const center = actor.pocket * quarter + wheel.angle, rim = layout.radius - this.rimInset;
    const stride = this.puzzle.layout.walkSpeed * drumPace(Math.abs(wheel.angularSpeed) * layout.radius) * dt;
    if (actor.zombie) {
      const target = rescueTarget(actor, this.puzzle);
      if (target) {
        this.carry(actor);
        this.move(actor, target.x, target.z, stride);
        this.constrain(actor);
        return;
      }
    }
    let port = layout.outlets ? -1 : 2;
    if (layout.outlets) {
      port = rescueDeparturePort(layout, center);
      if (this.refuses(actor, port)) { this.stepAside(actor, center, stride); return; }
    } else if (actor.zombie && this.sourceRooms[actor.wheel] !== -1
      && Math.abs(wrap(center)) < quarter / 2) port = 0;
    const difference = port < 0 ? Infinity : wrap(port * quarter - center);
    // Blend towards the mouth instead of switching all four people to one target at an angular threshold.
    const approach = clamp((quarter / 2 + rescueMouthHalfAngle - this.bladeClearance / rim - Math.abs(difference)) / .28, 0, 1);
    const seatRadius = layout.radius * (actor.slot < 2 ? .46 : .74);
    const side = actor.slot % 2 ? 1 : -1;
    const exitAngle = port * quarter + side * .12;
    const seatAcross = side * .28;
    const targetAcross = seatAcross + (wrap(exitAngle - center) - seatAcross) * approach;
    const open = approach > .9 && Math.abs(wrap(center + actor.across - port * quarter)) < rescueMouthHalfAngle - rescueBodyRadius / layout.radius;
    let goal = open ? layout.radius + this.rimInset : seatRadius + (rim - seatRadius) * approach;
    // The rear row follows the front row through each lane instead of overtaking it at the lip.
    if (approach > .5) for (const other of this.puzzle.actors) {
      if (other === actor || other.state !== 'walking' || other.area !== 'wheel' || other.wheel !== actor.wheel
        || other.pocket !== actor.pocket || other.slot % 2 !== actor.slot % 2 || other.radial <= actor.radial + .05
        || layout.outlets && this.refuses(other, port)) continue;
      goal = Math.min(goal, other.radial - rescuePersonalSpace);
    }
    actor.radial += clamp(goal - actor.radial, -stride, stride);
    const limit = quarter / 2 - Math.asin(Math.min(.95, this.bladeClearance / actor.radial));
    actor.across = clamp(actor.across + clamp(targetAcross - actor.across, -stride / actor.radial, stride / actor.radial), -limit, limit);
    const angle = center + actor.across;
    actor.x = layout.center[0] + Math.sin(angle) * actor.radial;
    actor.z = layout.center[1] - Math.cos(angle) * actor.radial;
    this.constrain(actor);
    if (open && actor.radial >= layout.radius + this.rimInset - .001) this.leave(actor, port);
  }

  /** This way leads only to other groups' exits, so the person stays aboard. */
  private refuses(actor: RescueActor, port: number) {
    return !actor.zombie && !this.admits(actor.wheel, port, actor.group);
  }

  /** Wait along the blades, leaving the middle of the compartment free for those who are getting off. */
  private stepAside(actor: RescueActor, center: number, stride: number) {
    let leaving = false;
    for (const other of this.puzzle.actors) if (other.state === 'walking' && other.area === 'wheel' && other.wheel === actor.wheel
      && other.pocket === actor.pocket && other.group !== actor.group) { leaving = true; break; }
    const layout = this.puzzle.layout.wheels[actor.wheel], side = actor.slot % 2 ? 1 : -1;
    const seat = layout.radius * (actor.slot < 2 ? .46 : .74);
    actor.radial += clamp(seat - actor.radial, -stride, stride);
    const limit = quarter / 2 - Math.asin(Math.min(.95, this.bladeClearance / actor.radial));
    const across = side * (leaving ? limit : .28);
    actor.across = clamp(actor.across + clamp(across - actor.across, -stride / actor.radial, stride / actor.radial), -limit, limit);
    const angle = center + actor.across;
    actor.x = layout.center[0] + Math.sin(angle) * actor.radial;
    actor.z = layout.center[1] - Math.cos(angle) * actor.radial;
    this.constrain(actor);
  }

  private waypoint(actor: RescueActor, x: number, z: number) {
    actor.path[actor.pathLength++] = x; actor.path[actor.pathLength++] = z;
  }

  private leave(actor: RescueActor, port: number) {
    const d = this.puzzle.layout, wheel = d.wheels[actor.wheel];
    actor.pathLength = actor.pathCursor = 0; actor.motion = 'walking'; actor.breached = false;
    let outlet: RescueOutlet | undefined;
    if (wheel.outlets) for (const route of wheel.outlets) if (route.port === port) { outlet = route; break; }
    if (outlet && outlet.room >= 0) {
      const room = d.rooms[outlet.room];
      actor.room = outlet.room; actor.area = room.kind;
      actor.lane = actor.slot % 2;
      actor.queueWheel = room.wheel; actor.queuePort = room.port;
      const angle = port * quarter + (actor.lane ? .12 : -.12);
      this.waypoint(actor, wheel.center[0] + Math.sin(angle) * (wheel.radius + .5),
        wheel.center[1] - Math.cos(angle) * (wheel.radius + .5));
      const target = d.wheels[actor.queueWheel], entrance = actor.queuePort * quarter + (actor.lane ? .12 : -.12);
      this.waypoint(actor, target.center[0] + Math.sin(entrance) * (target.radius + .6),
        target.center[1] - Math.cos(entrance) * (target.radius + .6));
      return;
    }
    const laneX = (actor.slot % 2 ? 1 : -1) * .32 * (port === 2 ? -1 : 1);
    actor.lane = laneX > 0 ? 1 : 0;
    this.waypoint(actor, wheel.center[0] + laneX, wheel.center[1] + (port === 0 ? -1 : 1) * (wheel.radius + .5));
    if (port === 0) {
      actor.room = this.sourceRooms[actor.wheel];
      actor.area = 'people';
      this.waypoint(actor, wheel.center[0] + laneX, d.rooms[actor.room].spawn[1]);
    } else if (!outlet && wheel.nextRoom !== -1) {
      actor.room = wheel.nextRoom; actor.area = 'holding';
      const room = d.rooms[actor.room];
      actor.queueWheel = room.wheel; actor.queuePort = room.port;
      if (room.corners?.length) {
        // Clear the branch before crossing the shared horizontal passage.
        const z = room.corners[0][1];
        this.waypoint(actor, wheel.center[0] + laneX, z);
        this.waypoint(actor, room.spawn[0] + (actor.lane ? .36 : -.36), z);
      }
      this.waypoint(actor, room.spawn[0] + (actor.lane ? .36 : -.36),
        room.spawn[1] + (Math.floor(actor.slot / 2) - .5) * .72);
    } else {
      actor.area = 'exit'; actor.room = outlet?.room ?? -1;
      const exit = this.exits[-1 - actor.room], [exitX, exitZ] = exit.center;
      if (actor.zombie) this.waypoint(actor, exitX + (actor.slot % 2 - .5) * .72, wheel.center[1] + wheel.radius + .65);
      else {
        this.waypoint(actor, exitX + laneX, exitZ - d.safeRadius + .35);
        actor.slot = exit.serial++;
        const columns = Math.ceil(Math.sqrt(exit.people));
        const rows = Math.ceil(exit.people / columns);
        const spacing = Math.min(.62, d.safeRadius * 1.1 / Math.max(columns - 1, rows - 1, 1));
        this.waypoint(actor, exitX + (actor.slot % columns - (columns - 1) / 2) * spacing,
          exitZ + ((rows - 1) / 2 - Math.floor(actor.slot / columns)) * spacing);
      }
    }
  }

  /** Two people exactly abreast whose lanes cross would press shoulders forever: they trade lanes instead. */
  private uncross(actor: RescueActor) {
    const end = actor.pathLength - 2;
    if (end < 0 || actor.pathCursor !== end) return;
    for (const other of this.puzzle.actors) {
      if (other === actor || other.motion !== 'walking' || other.area !== actor.area || other.room !== actor.room
        || other.lane === actor.lane || other.pathLength < 2 || other.pathCursor !== other.pathLength - 2) continue;
      const dx = other.x - actor.x, dz = other.z - actor.z, distance = Math.hypot(dx, dz);
      if (distance > rescuePersonalSpace + .01) continue;
      const theirs = other.pathLength - 2;
      const wantX = other.path[theirs] - actor.path[end], wantZ = other.path[theirs + 1] - actor.path[end + 1];
      if (dx * wantX + dz * wantZ > -.99999 * distance * Math.hypot(wantX, wantZ)) continue;
      for (let i = 0; i < 2; i++) {
        const swap = actor.path[end + i]; actor.path[end + i] = other.path[theirs + i]; other.path[theirs + i] = swap;
      }
      const lane = actor.lane; actor.lane = other.lane; other.lane = lane;
      return;
    }
  }

  private walk(actor: RescueActor, dt: number) {
    const glass = this.holding(actor);
    if (glass && this.rooms[actor.room].clear(actor.x, actor.z, glass.x + glass.ux * glassGap, glass.z + glass.uz * glassGap)) {
      actor.motion = 'queue'; this.queue(actor, dt); return;
    }
    const passage = actor.area !== 'exit' && this.puzzle.layout.wheels[actor.wheel].outlets;
    const joinsQueue = passage || actor.area === 'holding';
    if (passage) this.uncross(actor);
    // Rotation and shoulder separation can carry someone past a mouth waypoint.
    // Never walk back into the following row if the next segment is already clear.
    // Test the whole segment against inset room walls so corners cannot be skipped through walls.
    while (actor.area !== 'exit' && actor.pathCursor + 2 < actor.pathLength) {
      const i = actor.pathCursor, x = actor.path[i], z = actor.path[i + 1];
      const nextX = actor.path[i + 2], nextZ = actor.path[i + 3];
      if ((actor.x - x) * (nextX - x) + (actor.z - z) * (nextZ - z) < 0
        || !this.rooms[actor.room].clear(actor.x, actor.z, nextX, nextZ)) break;
      actor.pathCursor += 2;
    }
    if (actor.pathCursor < actor.pathLength) {
      const x = actor.path[actor.pathCursor], z = actor.path[actor.pathCursor + 1];
      let arrived: boolean;
      if (passage) {
        const room = this.rooms[actor.room];
        room.toward(actor.x, actor.z, x, z);
        this.move(actor, room.x, room.z, this.puzzle.layout.walkSpeed * dt);
        arrived = Math.hypot(actor.x - x, actor.z - z) < .04;
      } else arrived = this.move(actor, x, z, this.puzzle.layout.walkSpeed * dt);
      // Every corridor hands off before body spacing blocks its exact endpoint.
      // The queue still owns separate places, blade clearance and compartment capacity.
      if (arrived || joinsQueue && actor.pathCursor === actor.pathLength - 2
        && Math.hypot(actor.x - x, actor.z - z) < rescuePersonalSpace) actor.pathCursor += 2;
    }
    if (actor.pathCursor < actor.pathLength) return;
    actor.motion = joinsQueue ? 'queue' : actor.zombie ? 'hunt' : 'safe';
  }

  private hunt(actor: RescueActor, dt: number) {
    const closest = rescueTarget(actor, this.puzzle);
    if (closest) {
      const room = this.rooms[actor.room];
      if (room) {
        room.toward(actor.x, actor.z, closest.x, closest.z);
        this.move(actor, room.x, room.z, this.puzzle.layout.walkSpeed * dt);
        room.constrain(actor);
      } else this.move(actor, closest.x, closest.z, this.puzzle.layout.walkSpeed * dt);
    } else if (actor.breached) {
      // Nobody left in here: walk clear of the broken frame, then queue for the revolving door.
      const layout = this.puzzle.layout.wheels[actor.queueWheel], room = this.rooms[actor.room];
      const angle = actor.queuePort * quarter + (actor.lane ? .12 : -.12), radius = layout.radius + this.rimInset;
      const x = layout.center[0] + Math.sin(angle) * radius, z = layout.center[1] - Math.cos(angle) * radius;
      if (actor.z > this.puzzle.layout.rooms[actor.room].woodenDoor!.passage[3]) { actor.motion = 'queue'; return; }
      room.toward(actor.x, actor.z, x, z);
      this.move(actor, room.x, room.z, this.puzzle.layout.walkSpeed * dt);
      room.constrain(actor);
    }
  }

  private carry(actor: RescueActor) {
    if (actor.area !== 'wheel') return;
    const layout = this.puzzle.layout.wheels[actor.wheel], wheel = this.puzzle.wheels[actor.wheel];
    const angle = actor.pocket * quarter + wheel.angle + actor.across;
    actor.x = layout.center[0] + Math.sin(angle) * actor.radial;
    actor.z = layout.center[1] - Math.cos(angle) * actor.radial;
    if (actor.motion === 'attacking' || actor.motion === 'bitten') actor.yaw += wheel.angle - wheel.previousAngle;
  }

  private constrain(actor: RescueActor) {
    const d = this.puzzle.layout;
    if (actor.area === 'wheel') {
      const layout = d.wheels[actor.wheel], rotor = this.puzzle.wheels[actor.wheel];
      const x = actor.x - layout.center[0], z = actor.z - layout.center[1];
      const rim = layout.radius - this.rimInset;
      let radial = Math.max(.7, Math.hypot(x, z)), angle = Math.atan2(x, -z);
      if (actor.motion === 'entering') {
        angle = actor.port * quarter + clamp(wrap(angle - actor.port * quarter), -.2, .2);
        radial = Math.max(rim, radial);
        actor.across = angle;
      } else {
        const center = actor.pocket * quarter + rotor.angle;
        let limit = quarter / 2 - Math.asin(Math.min(.95, this.bladeClearance / radial));
        let across = clamp(wrap(angle - center), -limit, limit);
        if (radial > rim) {
          const mouth = rescueMouthHalfAngle - rescueBodyRadius / layout.radius;
          let nearest = Infinity, destination = across;
          for (const port of layout.ports) {
            const local = wrap(port * quarter - center);
            const low = Math.max(-limit, local - mouth), high = Math.min(limit, local + mouth);
            if (low > high) continue;
            const candidate = clamp(across, low, high), distance = Math.abs(candidate - across);
            if (distance < nearest) { nearest = distance; destination = candidate; }
          }
          if (nearest <= .15) across = destination;
          else {
            radial = rim;
            limit = quarter / 2 - Math.asin(this.bladeClearance / radial);
            across = clamp(across, -limit, limit);
          }
        }
        actor.across = across; angle = center + across;
      }
      actor.radial = radial;
      actor.x = layout.center[0] + Math.sin(angle) * radial;
      actor.z = layout.center[1] - Math.cos(angle) * radial;
      return;
    }
    if (actor.area === 'den') this.dens[actor.room]!.constrain(actor);
    else if (actor.area !== 'exit') {
      this.rooms[actor.room].constrain(actor);
      // Where the person started this step decides the side, so a crowd cannot push anyone through the glass.
      const glass = this.holding(actor, actor.previousX, actor.previousZ);
      const push = glass ? glassGap - .04 - glass.before(actor.x, actor.z) : 0;
      if (push > 0) { actor.x += glass!.ux * push; actor.z += glass!.uz * push; }
    }
    else if (actor.z < this.exits[-1 - actor.room].center[1] - d.safeRadius) {
      const wheel = d.wheels[actor.wheel], half = Math.sin(rescueMouthHalfAngle) * wheel.radius - rescueBodyRadius;
      actor.x = clamp(actor.x, wheel.center[0] - half, wheel.center[0] + half);
    }
  }

  step(dt: number) {
    // Freeze each queue's lane order before admissions mutate it during this tick.
    for (let i = 0; i < this.puzzle.actors.length; i++) {
      const actor = this.puzzle.actors[i];
      actor.previousX = actor.x; actor.previousZ = actor.z; actor.queueRank = 0;
      if (actor.motion !== 'queue') continue;
      const wheel = this.puzzle.layout.wheels[actor.queueWheel], glass = this.holding(actor);
      const ux = Math.sin(actor.queuePort * quarter), uz = -Math.cos(actor.queuePort * quarter);
      const distance = (actor.x - wheel.center[0]) * ux + (actor.z - wheel.center[1]) * uz;
      for (let j = 0; j < this.puzzle.actors.length; j++) {
        const other = this.puzzle.actors[j];
        if (other === actor || other.state !== 'walking' || other.motion !== 'queue' || other.room !== actor.room
          || other.queueWheel !== actor.queueWheel || other.queuePort !== actor.queuePort || other.lane !== actor.lane) continue;
        // People behind the glass and everyone past it form separate queues.
        if (this.holding(other) !== glass) continue;
        const ahead = (other.x - wheel.center[0]) * ux + (other.z - wheel.center[1]) * uz;
        if (ahead < distance - .001 || Math.abs(ahead - distance) <= .001 && j < i) actor.queueRank++;
      }
    }
    for (const actor of this.puzzle.actors) {
      if (actor.state === 'lost') {
        if (actor.motion === 'bitten' && actor.fade > 0) this.carry(actor);
        continue;
      }
      if (actor.state === 'rescued' && actor.motion !== 'walking') continue;
      switch (actor.motion) {
        case 'queue': this.queue(actor, dt); break;
        case 'entering': this.enter(actor, dt); break;
        case 'riding': this.ride(actor, dt); break;
        case 'walking': this.walk(actor, dt); break;
        case 'hunt': this.hunt(actor, dt); break;
        case 'pounding': this.pound(actor, dt); break;
        case 'attacking': case 'bitten': this.carry(actor); break;
      }
    }
    this.spacing.solve();
    const blend = -Math.expm1(-dt / .1);
    for (const actor of this.puzzle.actors) {
      if (actor.state === 'lost' || actor.motion === 'attacking' || actor.motion === 'bitten') continue;
      const vx = (actor.x - actor.previousX) / dt, vz = (actor.z - actor.previousZ) / dt;
      actor.poseVx += (vx - actor.poseVx) * blend; actor.poseVz += (vz - actor.poseVz) * blend;
      actor.gaitSpeed = Math.hypot(actor.poseVx, actor.poseVz);
      if (actor.gaitSpeed < .08) actor.gaitSpeed = 0;
      actor.moving = actor.gaitSpeed > 0;
      actor.phase = advanceWalkPhase(actor.phase, actor.gaitSpeed, dt);
      if (actor.moving) actor.yaw += wrap(Math.atan2(-actor.poseVx, -actor.poseVz) - actor.yaw) * Math.min(1, 14 * dt);
      else if (actor.state === 'rescued') actor.yaw += wrap(Math.PI - actor.yaw) * Math.min(1, 8 * dt);
    }
  }
}
