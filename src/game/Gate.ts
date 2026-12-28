import { Group } from 'three/webgpu';
import { ClayPaint, ClayPart } from './batch/ClayBatch';
import { DecalPart } from './batch/DecalBatch';
import type { SceneArt } from './batch/SceneArt';
import { balance, motorSpeed, radiusAt, retention } from '#rules/UpgradeCatalog';
import { stockWheel, type DoorLevels, type WheelParts } from './economy/types';
import { FACADE_LENGTH, type SceneSettings } from './settings';
import { normalCrankSpeed } from './gate/FlywheelDrive';
import { HandCrankDrive, type HandCrankSettings } from './gate/HandCrankDrive';
import { FlywheelArt } from './gate/FlywheelArt';
import { halfOpening } from './gate/GateOpenings';
import { bladeProfiles, ratedAngularSpeed } from './gate/BladeProfile';
import { BarrierGeometry, BarrierRun } from './gate/BarrierGeometry';
import { ENTRY_ANGLE, EXIT_ANGLE, GateContact } from './gate/GateContact';
import { ContactShadowGeometry } from './gate/ContactShadow';
import { managerClearanceRadius } from './managers/ManagerClearance';

const shapeFields = ['radius', 'wallHeight', 'wallThickness', 'opening', 'wingThickness', 'wallLength', 'wallAngle', 'wallOffset'] as const;
const animatedFields = [...shapeFields, 'offsetX', 'offsetZ', 'rotationSpeed'] as const;
type AnimatedField = typeof animatedFields[number];
const RAD = Math.PI / 180;


export interface SuperDoorEffect { motor: number; crank: number; entrancePull: number }

class Spring {
  value = 0;
  target = 0;
  private velocity = 0;

  snap() {
    this.value = this.target;
    this.velocity = 0;
  }

  move(dt: number) {
    const offset = this.value - this.target;
    if (offset === 0 && this.velocity === 0) return false;
    // Analytic underdamped spring, independent of refresh rate and stable on a long frame.
    const decay = 8.5, frequency = 11;
    const damping = Math.exp(-decay * dt);
    const c = Math.cos(frequency * dt), s = Math.sin(frequency * dt);
    const nextOffset = damping * (offset * c + (this.velocity + decay * offset) * s / frequency);
    this.velocity = damping * (this.velocity * c - (decay * this.velocity + (decay * decay + frequency * frequency) * offset) * s / frequency);
    if (Math.abs(nextOffset) < .0002 && Math.abs(this.velocity) < .002) {
      this.value = this.target;
      this.velocity = 0;
    } else this.value = this.target + nextOffset;
    return true;
  }
}

export class Gate {
  readonly root = new Group();
  private readonly walls = [new BarrierRun(42, true), new BarrierRun(42, true), new BarrierRun(8), new BarrierRun(8)];
  private readonly blades = Array.from({ length: 10 }, () => Object.assign(new BarrierRun(12), { swept: true }));
  private readonly wallPaint = new ClayPaint(1, false);
  private readonly doorPaint = new ClayPaint(1, false);
  private readonly wallShape = new BarrierGeometry(this.walls);
  // Turbine's raised tip ring clears the pavement. Only its wings contact walkers.
  private readonly flywheel = new FlywheelArt();
  private readonly tipBand = new BarrierRun(96, true);
  private readonly rotorShape = new BarrierGeometry([...this.blades, this.tipBand, ...this.flywheel.runs], true);
  private readonly wallLobe = new ContactShadowGeometry(this.walls);
  private readonly rotorLobe = new ContactShadowGeometry(this.blades);
  // The parts place the gate in the scene. They are only drawn once `join` hands them to the shared batches.
  private readonly surround = new ClayPart(this.wallShape, this.wallPaint);
  private readonly rotor = new ClayPart(this.rotorShape, this.doorPaint);
  private readonly wallShadow = new DecalPart(this.wallLobe);
  private readonly rotorShadow = new DecalPart(this.rotorLobe);
  private readonly values = Object.fromEntries(animatedFields.map(key => [key, new Spring()])) as Record<AnimatedField, Spring>;
  readonly contact = new GateContact(this.walls, this.blades);
  manualAngle = 0;
  angle = .12;
  previousAngle = .12;
  private handSpeed = 0;
  /** Delivered rotor speed, including motor drive, hand motion and flywheel inertia. */
  angularSpeed = 0;
  private readonly handDrive = new HandCrankDrive();
  private handMeterRange = 0;
  private levels?: Readonly<DoorLevels>;
  private parts: Readonly<WheelParts> = stockWheel;
  /** Sample the campaign effect once per physics tick. Lab and event gates use stock settings. */
  readSuperDoor?: () => Readonly<SuperDoorEffect> | undefined;
  private boost: Readonly<SuperDoorEffect> | undefined;
  get entrancePull() { return this.boost?.entrancePull ?? 1; }
  private get baseGearRatio() { return balance.gearRatios[this.levels?.gear ?? 0] / this.parts.gear; }
  get gearRatio() { return this.baseGearRatio / (this.boost?.crank ?? 1); }
  get coasts() { return !!this.levels?.flywheel || this.parts.coast > 0; }
  private radiusStart = 0;
  private radiusTime = 0;
  private radiusDuration = 0;
  private bladeLevel = 0;
  private turbineWings: number = bladeProfiles[5].count;
  private readonly bladeMorph = new Spring();
  private previousBlade = 0;
  private readonly facadeTier = new Spring();
  get height() { return this.values.wallHeight.value; }
  get spin() { return this.handSpeed; }
  get handSpeedShare() {
    return this.handMeterRange > 0 ? Math.min(1, this.handSpeed / this.handMeterRange) : 0;
  }
  get normalCrankRating() {
    return normalCrankSpeed(ratedAngularSpeed(this.bladeLevel, this.radius / this.parts.width), this.levels?.gear ?? 0) * this.parts.gear;
  }

  /** Bonus doors share the hand gearing and shaft limit; they do not inherit momentum or the motor. */
  handCrankSettings(): HandCrankSettings {
    return { gearRatio: this.gearRatio, rating: this.normalCrankRating };
  }

  /** Keeps `levels` and reads its gear and flywheel live, so pass the run's own door levels. */
  setUpgrades(levels: Readonly<DoorLevels>, base: SceneSettings, snap: boolean, motorMultiplier = 1, turbineWings: number = bladeProfiles[5].count,
    parts: Readonly<WheelParts> = stockWheel) {
    this.turbineWings = turbineWings;
    this.levels = levels;
    this.parts = parts;
    const hardwareRadius = radiusAt(levels.size, base.radius);
    const target = hardwareRadius * this.parts.width;
    if (target !== this.values.radius.target || snap) {
      this.radiusStart = this.radius;
      this.radiusTime = 0;
      this.radiusDuration = Math.min(1.6, .6 + .12 * Math.abs(target - this.radiusStart));
      this.values.radius.target = target;
    }
    if (snap) this.values.radius.value = target;
    this.facadeTier.target = balance.facadeTierSizeLevels.filter(level => levels.size >= level).length;
    this.values.wallHeight.target = base.wallHeight * Math.sqrt(target / base.radius);
    this.values.rotationSpeed.target = motorSpeed(levels.motor, levels.blade, hardwareRadius, motorMultiplier);
    if (this.bladeLevel !== levels.blade) {
      this.previousBlade = this.bladeLevel;
      this.bladeLevel = levels.blade;
      this.bladeMorph.value = 0;
      this.bladeMorph.target = 1;
    }
    if (snap) {
      this.handDrive.reset();
      this.manualAngle = this.handSpeed = this.handMeterRange = 0;
      this.previousAngle = this.angle;
      this.facadeTier.value = this.facadeTier.target;
      this.values.rotationSpeed.snap();
      this.angularSpeed = this.values.rotationSpeed.value;
      this.values.wallHeight.value = this.values.wallHeight.target;
      this.bladeMorph.value = this.bladeMorph.target;
      this.reshape(true, true);
    }
  }
  private initialized = false;
  private facadeLength = FACADE_LENGTH;
  private facadeLengths?: readonly [number, number];
  private shadowX = 1;
  private shadowZ = 0;

  constructor() {
    this.surround.name = 'Ring and approach walls';
    this.rotor.name = 'Revolving door blades';
    this.rotor.rotation.y = .12;
    this.rotorShadow.rotation.y = this.rotor.rotation.y;
    this.root.add(this.surround, this.rotor, this.wallShadow, this.rotorShadow);
  }

  private clay?: SceneArt['clay'];
  goldenDoorEquipped?: () => boolean;
  get goldenDoorActive() { return this.goldenDoorEquipped?.() === true; }

  /** Have the gate drawn by the scene's shared batches. Build them afterwards. */
  join(art: SceneArt) {
    this.clay = art.clay;
    art.clay.add(this.surround);
    art.clay.add(this.rotor);
    art.shadows.add(this.wallShadow);
    art.shadows.add(this.rotorShadow);
  }

  crank(delta: number, seconds: number) {
    if (this.levels) {
      if (delta > 0) {
        // Store unboosted shaft input so expiry also restores the correct flywheel momentum.
        this.handDrive.crank(delta, seconds, this.baseGearRatio);
      }
      return;
    }
    const rate = Math.max(-12, Math.min(12, delta / Math.max(1 / 120, seconds)));
    this.handSpeed += (rate - this.handSpeed) * .65;
  }

  private travelReach = Infinity;
  private travelTwist = 0;

  poseTravel(ring: number, door: number, reach: number) {
    this.surround.scale.set(ring, ring * ring, ring);
    this.wallShadow.scale.copy(this.surround.scale);
    this.rotor.scale.setScalar(door);
    this.rotorShadow.scale.copy(this.rotor.scale);
    this.travelTwist = (door - 1) * .46;
    if (reach !== this.travelReach) {
      this.travelReach = reach;
      this.drawWalls();
    }
  }

  private drawWalls() {
    // Trim the two visual wall runs for travel. Collision keeps the full facade.
    const left = this.walls[2], right = this.walls[3];
    const leftLength = left.length, rightLength = right.length;
    left.length = Math.min(leftLength, this.travelReach);
    right.length = Math.min(rightLength, this.travelReach);
    const bound = this.radius + Math.max(left.length, right.length) + this.height + this.values.wallThickness.value + 1;
    this.wallShape.reshape(bound);
    this.wallLobe.reshape(bound, this.height * .47);
    left.length = leftLength; right.length = rightLength;
    this.surround.needsUpdate = this.wallShadow.needsUpdate = true;
  }

  present(alpha: number) {
    this.clay?.setGoldenPart(this.goldenDoorActive ? this.rotor : undefined);
    this.rotor.rotation.y = this.previousAngle + (this.angle - this.previousAngle) * alpha + this.travelTwist;
    this.rotorShadow.rotation.y = this.rotor.rotation.y;
  }
  get radius() { return this.values.radius.value; }
  get opening() { return this.values.opening.value * RAD; }
  get entryHalfGap() { return halfOpening(this.opening); }
  get exitHalfGap() { return halfOpening(this.opening); }
  get offsetX() { return this.root.position.x; }
  get offsetZ() { return this.root.position.z; }
  get wallAngle() { return this.values.wallAngle.value * RAD; }

  private readonly wallManagerSpots: { x: number; z: number }[] = [];
  get lastWallManagerSpot() { return this.wallManagerSpots.at(-1); }

  private splitManagers = false;
  setWallManagerCount(count: number, split = false) {
    if (this.wallManagerSpots.length !== count || split !== this.splitManagers) {
      this.splitManagers = split;
      while (this.wallManagerSpots.length < count) this.wallManagerSpots.push({ x: 0, z: 0 });
      this.wallManagerSpots.length = count;
      this.placeWallManagers();
    }
    return this.wallManagerSpots;
  }

  private placeWallManagers() {
    // Keep the last placement on the right for the camera's pan limit.
    const left = this.splitManagers ? Math.max(0, this.wallManagerSpots.length - 1) : 0;
    for (const [i, spot] of this.wallManagerSpots.entries()) {
      const wall = this.walls[i < left ? 3 : 2];
      const dx = Math.cos(wall.angle), dz = Math.sin(wall.angle);
      // Clear the saucer patrol and the timer on the right. Across the gate,
      // stagger the second manager toward the camera to keep both in frame.
      const slot = i < left ? i : i - left;
      let inset = wall.thickness / 2 + managerClearanceRadius;
      let along = (1 + 2 * slot) * managerClearanceRadius;
      if (this.splitManagers) {
        inset += i < left ? .43 + slot * 1.48 : 1;
        along += i < left ? -.71 - slot * 1.03 : .92;
      }
      if (i < left) inset = -inset;
      spot.x = wall.x + along * dx - inset * dz;
      spot.z = wall.z + along * dz + inset * dx;
    }
  }

  apply(settings: SceneSettings) {
    for (const key of animatedFields) {
      this.values[key].target = settings[key];
      if (!this.initialized) this.values[key].value = settings[key];
    }
    this.wallPaint.color.set(settings.wallColor);
    this.doorPaint.color.set(settings.doorColor);
    this.wallPaint.roughness = this.doorPaint.roughness = settings.roughness;
    this.wallShadow.opacity = .34 * settings.shadowStrength;
    this.rotorShadow.opacity = .34 * settings.shadowStrength;
    this.shadowX = Math.cos(settings.lightAngle * RAD);
    this.shadowZ = Math.sin(settings.lightAngle * RAD);
    this.placeShadows();
    if (!this.initialized) {
      this.reshape(true, true);
      this.root.position.set(this.values.offsetX.value, 0, this.values.offsetZ.value);
      this.initialized = true;
    }
  }

  update(dt: number, load: number, drive = 1, clearing = false) {
    this.boost = this.readSuperDoor?.();
    let wallsChanged = this.facadeTier.move(dt), rotorChanged = this.bladeMorph.move(dt);
    rotorChanged ||= this.flywheel.level !== (this.levels?.flywheel ?? 0) || this.flywheel.ballast !== this.parts.coast;
    for (const field of shapeFields) {
      if (field === 'radius' && this.levels) {
        if (this.radius === this.values.radius.target) continue;
        this.radiusTime += dt;
        const t = Math.min(1, this.radiusTime / this.radiusDuration);
        this.values.radius.value = t === 1 ? this.values.radius.target :
          this.radiusStart + (this.values.radius.target - this.radiusStart) * t * t * (3 - 2 * t);
      } else if (!this.values[field].move(dt)) continue;
      if (field !== 'wingThickness') wallsChanged = true;
      if (field === 'radius' || field === 'wallThickness' || field === 'wallHeight' || field === 'wingThickness') rotorChanged = true;
    }
    if (wallsChanged || rotorChanged) this.reshape(wallsChanged, rotorChanged);
    this.values.offsetX.move(dt);
    this.values.offsetZ.move(dt);
    this.values.rotationSpeed.move(dt);
    this.root.position.set(this.values.offsetX.value, 0, this.values.offsetZ.value);
    this.previousAngle = this.angle;
    const rated = ratedAngularSpeed(this.bladeLevel, this.radius / this.parts.width);
    // Give the last walkers a full turn even at a hand-powered gate.
    let motor = clearing ? rated : this.values.rotationSpeed.value;
    if (this.levels) {
      motor = Math.min(motor, rated);
      const rating = normalCrankSpeed(rated, this.levels.gear) * this.parts.gear;
      const tau = retention(this.levels.flywheel) + this.parts.coast;
      this.handSpeed = this.handDrive.step(dt, motor, rating, tau, !!this.levels.flywheel);
      this.manualAngle += this.handDrive.travel;
      this.handMeterRange = this.handDrive.meterRange;
    } else this.handSpeed *= Math.exp(-dt * (1.8 + load));
    this.angularSpeed = (motor * (this.boost?.motor ?? 1) + this.handSpeed * (this.boost?.crank ?? 1)) * drive;
    this.angle += this.angularSpeed * dt;
  }

  coverGround(reach: number) {
    // The full-length preset also covers the prototype's panoramic crowd views.
    const length = Math.max(FACADE_LENGTH, FACADE_LENGTH * Math.ceil(reach / FACADE_LENGTH));
    if (length === this.facadeLength) return;
    this.facadeLength = length;
    if (this.values.wallLength.target === FACADE_LENGTH) this.reshape(true, false);
  }

  /** Embedded doors can continue one facade into a wall while leaving the other side short. */
  setFacadeLengths(left: number, right: number) {
    if (!Number.isFinite(left) || !Number.isFinite(right) || left < .2 || right < .2)
      throw Error('Invalid gate facade lengths');
    this.facadeLengths = [left, right];
    this.reshape(true, false);
  }

  private placeShadows() {
    const height = this.values.wallHeight.value;
    this.wallShadow.position.set(this.shadowX * height * .046, .006, this.shadowZ * height * .046);
    this.rotorShadow.position.set(this.shadowX * height * .13, .008, this.shadowZ * height * .13);
  }

  private reshape(wallsChanged: boolean, rotorChanged: boolean) {
    const radius = Math.max(.45, this.radius);
    const height = Math.max(.12, this.values.wallHeight.value);
    const thickness = Math.max(.06, this.values.wallThickness.value);
    const wallLength = this.values.wallLength;
    const extension = wallLength.target === FACADE_LENGTH ? this.facadeLength - FACADE_LENGTH : 0;
    const length = Math.max(.2, wallLength.value + extension);
    const entryHalf = this.entryHalfGap;
    const exitHalf = this.exitHalfGap;
    this.contact.setOpenings(entryHalf, exitHalf);
    const exit = EXIT_ANGLE;
    for (let i = 0; i < 2; i++) {
      const arc = this.walls[i];
      arc.radius = radius;
      arc.angle = i === 0 ? ENTRY_ANGLE + entryHalf : exit + exitHalf;
      const end = i === 0 ? exit - exitHalf : ENTRY_ANGLE + 2 * Math.PI - entryHalf;
      arc.length = radius * (end - arc.angle);
      arc.height = height;
      arc.thickness = thickness;
      arc.bevel = .056;

      const straight = this.walls[i + 2];
      straight.angle = this.wallAngle + i * Math.PI;
      const startRadius = radius + thickness * .13;
      const offset = Math.max(-radius * .92, Math.min(radius * .92, this.values.wallOffset.value));
      const ux = Math.cos(straight.angle), uz = Math.sin(straight.angle);
      const intersection = Math.sqrt(startRadius ** 2 - (offset * ux) ** 2) - offset * uz;
      const angle = Math.atan2(offset + intersection * uz, intersection * ux);
      // Keep each wall attached to its own curved section when the offset or mouth is extreme.
      const arcStart = i === 0 ? exit + exitHalf : ENTRY_ANGLE + entryHalf;
      const arcEnd = i === 0 ? ENTRY_ANGLE + 2 * Math.PI - entryHalf : exit - exitHalf;
      const arcMiddle = (arcStart + arcEnd) / 2;
      const delta = Math.atan2(Math.sin(angle - arcMiddle), Math.cos(angle - arcMiddle));
      const arcHalfSpan = (arcEnd - arcStart) * .5 - .022;
      const joint = arcMiddle + Math.max(-arcHalfSpan, Math.min(arcHalfSpan, delta));
      straight.x = startRadius * Math.cos(joint);
      straight.z = startRadius * Math.sin(joint);
      straight.length = this.facadeLengths?.[i] ?? length;
      straight.height = height * (.965 + .26 * this.facadeTier.value);
      straight.thickness = thickness * 1.24;
      straight.bevel = .045;
    }
    // The outward wall face receives soft occlusion from its straight-wall joint.
    this.walls[0].joint = this.walls[3];
    this.walls[1].joint = this.walls[2];
    const t = Math.min(1, Math.max(0, this.bladeMorph.value));
    const mix = (a: number, b: number) => a + (b - a) * t;
    const oldProfile = bladeProfiles[this.previousBlade], profile = bladeProfiles[this.bladeLevel];
    const oldWings = this.previousBlade === 5 ? this.turbineWings : oldProfile.count;
    const wings = this.bladeLevel === 5 ? this.turbineWings : profile.count;
    const hubRadius = Math.max(.36, .085 * radius, radius * mix(oldProfile.hubShare, profile.hubShare));
    this.contact.hubRadius = hubRadius;
    this.contact.push = mix(oldProfile.push, profile.push);
    this.contact.pump = mix(oldProfile.pump, profile.pump);
    const oldFork = this.previousBlade === 3, fork = this.bladeLevel === 3;
    const turbine = mix(Number(this.previousBlade === 5), Number(this.bladeLevel === 5));
    const baseWidth = Math.max(.06, this.values.wingThickness.value);
    const turbineWidth = .12 * Math.max(1, Math.sqrt(radius / 4));
    for (let i = 0; i < this.blades.length; i++) {
      const blade = this.blades[i];
      const oldActive = i < (oldFork ? 6 : oldWings), active = i < (fork ? 6 : wings);
      const weight = mix(Number(oldActive), Number(active));
      blade.active = weight > .001;
      const oldAngle = oldFork ? i % 3 * Math.PI * 2 / 3 : i * (Math.PI * 2 / oldWings);
      const angle = fork ? i % 3 * Math.PI * 2 / 3 : i * (Math.PI * 2 / wings);
      blade.angle = mix(oldAngle, angle);
      blade.bend = mix(oldProfile.bend, profile.bend);
      blade.bendAt = mix(this.previousBlade === 1 ? .6 : 0, this.bladeLevel === 1 ? .6 : 0);
      blade.bendPower = mix(oldProfile.power, profile.power);
      const forkWeight = mix(Number(oldFork), Number(fork));
      blade.fork = (i < 3 ? -.524 : .524) * forkWeight;
      const start = hubRadius * .74;
      blade.x = Math.cos(blade.angle) * start;
      blade.z = Math.sin(blade.angle) * start;
      const reach = Math.max(.08, radius - thickness * .5 - start - .055);
      blade.forkAt = Math.max(0, (.42 * radius - start) / reach) * forkWeight;
      blade.forkStart = i >= 3 ? blade.forkAt : 0;
      blade.startRadius = start + reach * blade.forkStart;
      blade.length = Math.max(.01, reach * (1 - blade.forkStart) * weight);
      blade.height = height * .99;
      blade.thickness = baseWidth + (1.6 * turbineWidth - baseWidth) * turbine;
      blade.tipThickness = turbine > 0 ? baseWidth + (.6 * turbineWidth - baseWidth) * turbine : undefined;
      blade.bevel = .091;
      blade.lift = .024;
    }
    const band = this.tipBand;
    band.active = turbine > .001;
    band.thickness = Math.max(.18, .022 * radius) * turbine;
    band.radius = this.contact.tipRadius - .5 * band.thickness;
    band.length = Math.PI * 2 * band.radius;
    band.height = .14 * height * turbine;
    band.lift = 1.42 * height - band.height;
    band.bevel = .035;
    const doorBound = radius + height + 1;
    if (wallsChanged) {
      this.placeWallManagers();
      this.contact.syncWalls();
      this.drawWalls();
    }
    if (rotorChanged) {
      this.flywheel.reshape(this.levels?.flywheel ?? 0, radius, height, mix(Number(this.previousBlade === 2), Number(this.bladeLevel === 2)), this.parts.coast);
      this.contact.syncBlades(this.bladeLevel === 3 && t === 1, turbine > .001);
      this.rotorShape.reshape(doorBound, hubRadius, height * 1.15);
      this.rotorLobe.reshape(doorBound, height * .38);
      this.rotor.needsUpdate = this.rotorShadow.needsUpdate = true;
    }
    this.placeShadows();
  }

  dispose() {
    this.root.removeFromParent();
    this.wallShape.dispose();
    this.rotorShape.dispose();
    this.wallLobe.dispose();
    this.rotorLobe.dispose();
    this.root.clear();
  }
}
