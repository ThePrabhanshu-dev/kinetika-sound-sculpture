import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import {
  BODY_DENSITY_SCALE,
  clamp,
  CONTACT_FORCE_THRESHOLD,
  CULL_RADIUS,
  CULL_Y,
  DEFAULT_MAX_SPHERES,
  DEFAULT_SPHERE_RADIUS,
  emitterPeriod,
  FIXED_DT,
  MATERIALS,
  MAX_FRAME_DT,
  MAX_SPHERES,
  MAX_SUBSTEPS,
  MIN_SPHERES,
  REFRACTORY_MS,
} from './Constants';
import {
  buildFunnelTrimeshData,
  buildHelixTrimeshData,
  buildRailTrimeshData,
  chimeLength,
  funnelDimensions,
  PENDULUM_REST_ANGLE,
  pendulumEffective,
  pendulumInitialPose,
  pinwheelEffective,
  quaternionFromPart,
} from '../three/PartMeshFactory';
import type {
  CollisionAudioEvent,
  MaterialId,
  MusicalScaleId,
  PartType,
  SculptureDocument,
  SculpturePart,
} from './types';

export type PhysicsMode = 'rapier' | 'fallback';

const POOL_SIZE = MAX_SPHERES;
const WELL_FORCE_GAIN = 2.2;
const MAX_WELL_ACCEL = 42;
const FLOOR_SETTLE_SECONDS = 2.2;
const ZERO = { x: 0, y: 0, z: 0 };

type ColliderMeta =
  | { kind: 'sphere'; index: number }
  | { kind: 'floor' }
  | {
      kind: 'part';
      partId: string;
      partType: PartType;
      material: MaterialId;
      dynamic: boolean;
    };

interface PartRecord {
  config: SculpturePart;
  colliderHandles: number[];
  bodies: RAPIER.RigidBody[];
  joints: RAPIER.ImpulseJoint[];
  dynamicBody?: RAPIER.RigidBody;
  bodyKind?: 'pendulum' | 'pinwheel';
  dynamicInitial?: {
    x: number;
    y: number;
    z: number;
    qx: number;
    qy: number;
    qz: number;
    qw: number;
  };
}

interface EmitterState {
  nextEmit: number;
  seeded: boolean;
}

interface DynamicPose {
  x: number;
  y: number;
  z: number;
  qx: number;
  qy: number;
  qz: number;
  qw: number;
}

const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();
const _q1 = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();

/**
 * Mesh/physics rebuild signature. Gain, labels, emitter timing and field
 * strengths are deliberately excluded so live tweaking never resets motion.
 */
export function partBuildSignature(part: SculpturePart, doc: Pick<SculptureDocument, 'rootMidi' | 'scale'>): string {
  const pitch =
    part.type === 'chime_bar' ? `${doc.rootMidi}:${doc.scale}:${part.scaleDegree}:${part.octaveOffset}` : '';
  return JSON.stringify([
    part.type,
    part.material,
    part.position,
    part.rotation,
    part.scale,
    pitch,
    part.railArcAngle,
    part.railArcRadius,
    part.helixTurns,
    part.pendulumLength,
  ]);
}

export class PhysicsWorld {
  mode: PhysicsMode = 'fallback';
  readonly events: CollisionAudioEvent[] = [];
  readonly spherePositions = new Float32Array(POOL_SIZE * 3);
  readonly sphereQuats = new Float32Array(POOL_SIZE * 4);
  readonly sphereActive = new Uint8Array(POOL_SIZE);
  readonly sphereRadii = new Float32Array(POOL_SIZE);
  readonly sphereMaterials: MaterialId[] = new Array<MaterialId>(POOL_SIZE).fill('steel');

  activeCount = 0;
  maxSpheres = DEFAULT_MAX_SPHERES;
  simTimeSec = 0;
  stepMs = 0;
  peakImpulseNs = 0;
  accumulator = 0;

  private rootMidi = 60;
  private scaleId: MusicalScaleId = 'pentatonic_major';
  private bpm = 100;
  private gravityY = -9.81;
  private fallbackReason = '';

  // Rapier state
  private world: RAPIER.World | null = null;
  private queue: RAPIER.EventQueue | null = null;
  private colliderMeta = new Map<number, ColliderMeta>();
  private partRecords = new Map<string, PartRecord>();
  private sphereBodies: RAPIER.RigidBody[] = [];
  private sphereColliders: RAPIER.Collider[] = [];
  private sphereSettle = new Float32Array(POOL_SIZE);
  private bornAt = new Float64Array(POOL_SIZE);
  private emitterStates = new Map<string, EmitterState>();
  private cooldown = new Map<string, number>();
  private collisionTimestamps: number[] = [];

  // Fallback state
  private fbVel = new Float32Array(POOL_SIZE * 3);
  private fbAng = new Float32Array(POOL_SIZE * 3);
  private fbSettle = new Float32Array(POOL_SIZE);

  async init(): Promise<PhysicsMode> {
    this.spherePositions.fill(0);
    for (let i = 0; i < POOL_SIZE; i += 1) this.spherePositions[i * 3 + 1] = -200;
    for (let i = 0; i < POOL_SIZE; i += 1) this.sphereQuats[i * 4 + 3] = 1;
    try {
      await RAPIER.init();
      const world = new RAPIER.World({ x: 0, y: this.gravityY, z: 0 });
      world.timestep = FIXED_DT;
      world.numSolverIterations = 8;
      this.world = world;
      this.queue = new RAPIER.EventQueue(true);

      const floorBody = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(0, 0, 0));
      const floorCollider = world.createCollider(
        RAPIER.ColliderDesc.cuboid(60, 0.5, 60).setTranslation(0, -0.5, 0).setFriction(0.58).setRestitution(0.22),
        floorBody,
      );
      this.colliderMeta.set(floorCollider.handle, { kind: 'floor' });

      const materialDefault = MATERIALS.steel;
      for (let i = 0; i < POOL_SIZE; i += 1) {
        const body = world.createRigidBody(
          RAPIER.RigidBodyDesc.dynamic()
            .setTranslation(0, -200, 0)
            // Machined-track rolling resistance: keeps fast spheres planted on
            // thin chime ladders and stops runaway orbits in the helix chute.
            .setLinearDamping(0.04)
            .setAngularDamping(0.45)
            .setCcdEnabled(true),
        );
        const collider = world.createCollider(
          RAPIER.ColliderDesc.ball(DEFAULT_SPHERE_RADIUS)
            .setDensity(materialDefault.density * BODY_DENSITY_SCALE)
            .setRestitution(materialDefault.restitution)
            .setFriction(materialDefault.friction)
            .setActiveEvents(RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS)
            .setContactForceEventThreshold(CONTACT_FORCE_THRESHOLD),
          body,
        );
        this.colliderMeta.set(collider.handle, { kind: 'sphere', index: i });
        body.setEnabled(false);
        collider.setEnabled(false);
        this.sphereBodies.push(body);
        this.sphereColliders.push(collider);
      }
      this.mode = 'rapier';
    } catch (error) {
      this.fallbackReason = error instanceof Error ? error.message : 'WASM unavailable';
      console.warn('[KINETIKA] Rapier3D failed to initialise; using the analytic fallback solver.', error);
      this.world = null;
      this.queue = null;
      this.mode = 'fallback';
    }
    return this.mode;
  }

  getFallbackReason(): string {
    return this.fallbackReason;
  }

  setGlobals(doc: SculptureDocument): void {
    this.rootMidi = doc.rootMidi;
    this.scaleId = doc.scale;
    this.bpm = doc.bpm;
    this.gravityY = doc.gravityY;
    if (this.world) this.world.gravity = { x: 0, y: doc.gravityY, z: 0 };
    this.maxSpheres = clamp(this.maxSpheres, MIN_SPHERES, MAX_SPHERES);
  }

  setMaxSpheres(value: number): void {
    this.maxSpheres = Math.round(clamp(value, MIN_SPHERES, MAX_SPHERES));
    while (this.activeCount > this.maxSpheres) {
      const oldest = this.findOldestActive();
      if (oldest < 0) break;
      this.recycleSphere(oldest);
    }
  }

  // ---------------------------------------------------------------------------
  // Part lifecycle
  // ---------------------------------------------------------------------------

  addPart(part: SculpturePart, doc: SculptureDocument): void {
    this.rootMidi = doc.rootMidi;
    this.scaleId = doc.scale;
    const previousEmitter = this.emitterStates.get(part.id);
    this.removePart(part.id);

    const record: PartRecord = {
      config: JSON.parse(JSON.stringify(part)) as SculpturePart,
      colliderHandles: [],
      bodies: [],
      joints: [],
    };
    this.partRecords.set(part.id, record);

    if (this.mode === 'rapier' && this.world) this.buildRapierPart(record, part, doc);

    if (part.type === 'emitter') {
      if (previousEmitter) {
        this.emitterStates.set(part.id, previousEmitter);
      } else {
        this.emitterStates.set(part.id, { nextEmit: this.simTimeSec, seeded: false });
        if (part.emitterActive !== false) this.seedEmitter(part.id);
      }
    }
  }

  updatePartConfig(part: SculpturePart, doc: SculptureDocument): void {
    this.rootMidi = doc.rootMidi;
    this.scaleId = doc.scale;
    this.bpm = doc.bpm;
    const record = this.partRecords.get(part.id);
    if (!record) return;
    const wasActive = record.config.emitterActive !== false;
    record.config = JSON.parse(JSON.stringify(part)) as SculpturePart;
    if (part.type === 'emitter' && part.emitterActive !== false && !wasActive) {
      const state = this.emitterStates.get(part.id);
      if (state) state.nextEmit = Math.min(state.nextEmit, this.simTimeSec + 0.08);
    }
  }

  removePart(id: string): void {
    const record = this.partRecords.get(id);
    if (record) {
      if (this.world && this.mode === 'rapier') {
        for (const joint of record.joints) {
          try {
            this.world.removeImpulseJoint(joint, true);
          } catch {
            /* already removed with its body */
          }
        }
        for (const handle of record.colliderHandles) this.colliderMeta.delete(handle);
        for (const body of record.bodies) {
          try {
            this.world.removeRigidBody(body);
          } catch {
            /* body may have been removed with its parent */
          }
        }
      }
      this.partRecords.delete(id);
    }
    this.emitterStates.delete(id);
    this.fbSettle.fill(0);
  }

  removeAllParts(): void {
    for (const id of Array.from(this.partRecords.keys())) this.removePart(id);
    this.emitterStates.clear();
  }

  private createAcousticCollider(
    desc: RAPIER.ColliderDesc,
    body: RAPIER.RigidBody,
    partId: string,
    partType: PartType,
    material: MaterialId,
    dynamic: boolean,
    record: PartRecord,
    matrix: { friction: number; restitution: number; density?: number },
  ): RAPIER.Collider | null {
    if (!this.world) return null;
    if (matrix.density !== undefined) desc.setDensity(matrix.density);
    desc.setFriction(matrix.friction);
    desc.setRestitution(matrix.restitution);
    desc.setActiveEvents(RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS);
    desc.setContactForceEventThreshold(CONTACT_FORCE_THRESHOLD);
    const collider = this.world.createCollider(desc, body);
    this.colliderMeta.set(collider.handle, { kind: 'part', partId, partType, material, dynamic });
    record.colliderHandles.push(collider.handle);
    return collider;
  }

  private addStaticBody(record: PartRecord, part: SculpturePart): RAPIER.RigidBody | null {
    if (!this.world) return null;
    const q = quaternionFromPart(part);
    const body = this.world.createRigidBody(
      RAPIER.RigidBodyDesc.fixed()
        .setTranslation(part.position.x, part.position.y, part.position.z)
        .setRotation({ x: q.x, y: q.y, z: q.z, w: q.w }),
    );
    record.bodies.push(body);
    return body;
  }

  private buildRapierPart(record: PartRecord, part: SculpturePart, doc: SculptureDocument): void {
    if (!this.world) return;
    const meta = MATERIALS[part.material];
    const friction = meta.friction;
    const restitution = meta.restitution;
    const scaledDensity = meta.density * BODY_DENSITY_SCALE;
    const partType = part.type;
    const scale = part.scale;

    switch (partType) {
      case 'emitter': {
        const body = this.addStaticBody(record, part);
        if (!body) return;
        this.createAcousticCollider(
          RAPIER.ColliderDesc.cuboid(0.23 * scale.x, 0.23 * scale.y, 0.475 * scale.z),
          body,
          part.id,
          partType,
          part.material,
          false,
          record,
          { friction, restitution },
        );
        break;
      }
      case 'chime_bar': {
        const body = this.addStaticBody(record, part);
        if (!body) return;
        const halfLength = 0.5 * chimeLength(part, doc.rootMidi, doc.scale);
        this.createAcousticCollider(
          RAPIER.ColliderDesc.cuboid(0.17 * scale.x, 0.045 * scale.y, halfLength),
          body,
          part.id,
          partType,
          part.material,
          false,
          record,
          { friction, restitution },
        );
        break;
      }
      case 'glass_plate': {
        const body = this.addStaticBody(record, part);
        if (!body) return;
        this.createAcousticCollider(
          RAPIER.ColliderDesc.cuboid(1.2 * scale.x, 0.04 * scale.y, 0.85 * scale.z),
          body,
          part.id,
          partType,
          part.material,
          false,
          record,
          { friction, restitution },
        );
        break;
      }
      case 'spring_trampoline': {
        const body = this.addStaticBody(record, part);
        if (!body) return;
        this.createAcousticCollider(
          RAPIER.ColliderDesc.cuboid(0.75 * scale.x, 0.09 * scale.y, 0.55 * scale.z),
          body,
          part.id,
          partType,
          part.material,
          false,
          record,
          { friction, restitution },
        );
        break;
      }
      case 'bumper_drum': {
        const body = this.addStaticBody(record, part);
        if (!body) return;
        const avgXZ = (scale.x + scale.z) / 2;
        this.createAcousticCollider(
          RAPIER.ColliderDesc.cylinder(0.18 * scale.y, 0.68 * avgXZ),
          body,
          part.id,
          partType,
          part.material,
          false,
          record,
          { friction, restitution },
        );
        break;
      }
      case 'brass_rail':
      case 'helical_ramp':
      case 'funnel_vortex': {
        const body = this.addStaticBody(record, part);
        if (!body) return;
        const data =
          partType === 'brass_rail'
            ? buildRailTrimeshData(part)
            : partType === 'helical_ramp'
              ? buildHelixTrimeshData(part)
              : buildFunnelTrimeshData(part);
        this.createAcousticCollider(
          RAPIER.ColliderDesc.trimesh(data.vertices, data.indices),
          body,
          part.id,
          partType,
          part.material,
          false,
          record,
          { friction: partType === 'funnel_vortex' ? friction * 1.25 : friction, restitution },
        );
        break;
      }
      case 'magnetic_well': {
        // Field nodes are force-only; no rigid body is created.
        break;
      }
      case 'absorber_sink': {
        const body = this.addStaticBody(record, part);
        if (!body) return;
        const desc = RAPIER.ColliderDesc.cuboid(1.0 * scale.x, 0.37 * scale.y, 0.45 * scale.z)
          .setSensor(true)
          .setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS);
        const collider = this.world.createCollider(desc, body);
        this.colliderMeta.set(collider.handle, {
          kind: 'part',
          partId: part.id,
          partType,
          material: part.material,
          dynamic: false,
        });
        record.colliderHandles.push(collider.handle);
        break;
      }
      case 'pendulum_mallet': {
        const { length, bobRadius } = pendulumEffective(part);
        const pivotQ = quaternionFromPart(part);
        const anchor = this.world.createRigidBody(
          RAPIER.RigidBodyDesc.fixed()
            .setTranslation(part.position.x, part.position.y, part.position.z)
            .setRotation({ x: pivotQ.x, y: pivotQ.y, z: pivotQ.z, w: pivotQ.w }),
        );
        const pose = pendulumInitialPose(part);
        const bob = this.world.createRigidBody(
          RAPIER.RigidBodyDesc.dynamic()
            .setTranslation(pose.position.x, pose.position.y, pose.position.z)
            .setRotation({ x: pose.quaternion.x, y: pose.quaternion.y, z: pose.quaternion.z, w: pose.quaternion.w })
            .setLinearDamping(0.006)
            .setAngularDamping(0.012)
            .setCcdEnabled(true),
        );
        bob.enableCcd(true);
        record.bodies.push(anchor, bob);
        record.dynamicBody = bob;
        record.bodyKind = 'pendulum';
        record.dynamicInitial = {
          x: pose.position.x,
          y: pose.position.y,
          z: pose.position.z,
          qx: pose.quaternion.x,
          qy: pose.quaternion.y,
          qz: pose.quaternion.z,
          qw: pose.quaternion.w,
        };
        this.createAcousticCollider(
          RAPIER.ColliderDesc.ball(bobRadius),
          bob,
          part.id,
          partType,
          part.material,
          true,
          record,
          { friction: 0.32, restitution: 0.62, density: scaledDensity },
        );
        const joint = RAPIER.JointData.revolute({ x: 0, y: 0, z: 0 }, { x: 0, y: length, z: 0 }, { x: 0, y: 0, z: 1 });
        record.joints.push(this.world.createImpulseJoint(joint, anchor, bob, true));
        break;
      }
      case 'pinwheel_gate': {
        const { radial, thickness } = pinwheelEffective(part);
        const q = quaternionFromPart(part);
        const anchor = this.world.createRigidBody(
          RAPIER.RigidBodyDesc.fixed()
            .setTranslation(part.position.x, part.position.y, part.position.z)
            .setRotation({ x: q.x, y: q.y, z: q.z, w: q.w }),
        );
        const wheel = this.world.createRigidBody(
          RAPIER.RigidBodyDesc.dynamic()
            .setTranslation(part.position.x, part.position.y, part.position.z)
            .setRotation({ x: q.x, y: q.y, z: q.z, w: q.w })
            .setLinearDamping(0.25)
            .setAngularDamping(0.42)
            .setCcdEnabled(true),
        );
        wheel.enableCcd(true);
        record.bodies.push(anchor, wheel);
        record.dynamicBody = wheel;
        record.bodyKind = 'pinwheel';
        record.dynamicInitial = {
          x: part.position.x,
          y: part.position.y,
          z: part.position.z,
          qx: q.x,
          qy: q.y,
          qz: q.z,
          qw: q.w,
        };
        for (let k = 0; k < 4; k += 1) {
          const angle = (k * Math.PI) / 2;
          const offset = 0.56 * radial;
          const desc = RAPIER.ColliderDesc.cuboid(0.43 * radial, 0.1 * radial, 0.0325 * thickness)
            .setTranslation(Math.cos(angle) * offset, Math.sin(angle) * offset, 0)
            .setRotation({ x: 0, y: 0, z: Math.sin(angle / 2), w: Math.cos(angle / 2) });
          this.createAcousticCollider(desc, wheel, part.id, partType, part.material, true, record, {
            friction: 0.38,
            restitution: 0.5,
            density: scaledDensity,
          });
        }
        this.createAcousticCollider(
          RAPIER.ColliderDesc.ball(0.17 * radial),
          wheel,
          part.id,
          partType,
          part.material,
          true,
          record,
          { friction: 0.38, restitution: 0.5, density: scaledDensity },
        );
        const joint = RAPIER.JointData.revolute({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 });
        record.joints.push(this.world.createImpulseJoint(joint, anchor, wheel, true));
        break;
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Sphere pool, emitters and transport
  // ---------------------------------------------------------------------------

  private findOldestActive(): number {
    let oldest = -1;
    let oldestTime = Number.POSITIVE_INFINITY;
    for (let i = 0; i < POOL_SIZE; i += 1) {
      if (this.sphereActive[i] && this.bornAt[i]! < oldestTime) {
        oldestTime = this.bornAt[i]!;
        oldest = i;
      }
    }
    return oldest;
  }

  private purgeCooldownsForSphere(index: number): void {
    const suffix = `:${index}`;
    for (const key of Array.from(this.cooldown.keys())) {
      if (key.endsWith(suffix)) this.cooldown.delete(key);
    }
  }

  recycleSphere(index: number): void {
    if (index < 0 || index >= POOL_SIZE) return;
    const wasActive = this.sphereActive[index] === 1;
    this.sphereActive[index] = 0;
    if (wasActive) this.activeCount = Math.max(0, this.activeCount - 1);
    this.sphereSettle[index] = 0;
    this.fbSettle[index] = 0;
    this.purgeCooldownsForSphere(index);
    if (this.mode === 'rapier') {
      const body = this.sphereBodies[index];
      const collider = this.sphereColliders[index];
      if (body && collider) {
        body.setLinvel(ZERO, false);
        body.setAngvel(ZERO, false);
        body.setTranslation({ x: 0, y: -200, z: 0 }, false);
        body.setEnabled(false);
        collider.setEnabled(false);
      }
    } else {
      this.fbVel[index * 3] = 0;
      this.fbVel[index * 3 + 1] = 0;
      this.fbVel[index * 3 + 2] = 0;
      this.fbAng[index * 3] = 0;
      this.fbAng[index * 3 + 1] = 0;
      this.fbAng[index * 3 + 2] = 0;
      this.spherePositions[index * 3] = 0;
      this.spherePositions[index * 3 + 1] = -200;
      this.spherePositions[index * 3 + 2] = 0;
    }
  }

  private acquireSphereIndex(): number {
    if (this.activeCount >= this.maxSpheres) {
      const victim = this.findOldestActive();
      if (victim >= 0) this.recycleSphere(victim);
      if (victim >= 0) return victim;
    }
    for (let i = 0; i < POOL_SIZE; i += 1) {
      if (!this.sphereActive[i]) return i;
    }
    const oldest = this.findOldestActive();
    if (oldest >= 0) this.recycleSphere(oldest);
    return Math.max(0, oldest);
  }

  private launchSphere(
    part: SculpturePart,
    options: { speedFactor?: number; spreadScale?: number; originJitter?: number } = {},
  ): void {
    const index = this.acquireSphereIndex();
    const radius = clamp(part.emitterSphereRadius ?? DEFAULT_SPHERE_RADIUS, 0.1, 0.36);
    const material = part.emitterSphereMat ?? 'steel';
    const materialSpec = MATERIALS[material];
    const q = quaternionFromPart(part);
    const dir = _v1.set(0, 0, 1).applyQuaternion(q);
    const spread = (part.emitterSpread ?? 0.04) * (options.spreadScale ?? 1);
    if (spread > 0) {
      const yaw = (Math.random() * 2 - 1) * spread;
      const pitch = (Math.random() * 2 - 1) * spread * 0.65;
      _q1.setFromEuler(new THREE.Euler(pitch, yaw, 0, 'YXZ'));
      dir.applyQuaternion(_q1).normalize();
    }
    const speed = (part.emitterSpeed ?? 2.4) * (options.speedFactor ?? 1);
    const origin = _v2
      .set(part.position.x, part.position.y, part.position.z)
      .addScaledVector(dir, 0.56 * part.scale.z + 0.04);
    if (options.originJitter) {
      origin.x += (Math.random() - 0.5) * options.originJitter;
      origin.y += (Math.random() - 0.5) * options.originJitter * 0.5;
      origin.z += (Math.random() - 0.5) * options.originJitter;
    }

    const density = materialSpec.density * BODY_DENSITY_SCALE;
    this.sphereRadii[index] = radius;
    this.sphereMaterials[index] = material;
    this.sphereActive[index] = 1;
    this.activeCount += 1;
    this.bornAt[index] = Math.max(this.simTimeSec, this.bornAt[index] ?? 0) + 0.0001;
    this.sphereSettle[index] = 0;
    this.fbSettle[index] = 0;
    this.sphereQuats[index * 4] = 0;
    this.sphereQuats[index * 4 + 1] = 0;
    this.sphereQuats[index * 4 + 2] = 0;
    this.sphereQuats[index * 4 + 3] = 1;

    if (this.mode === 'rapier') {
      const body = this.sphereBodies[index];
      const collider = this.sphereColliders[index];
      if (!body || !collider) return;
      body.setEnabled(true);
      collider.setEnabled(true);
      collider.setRadius(radius);
      collider.setDensity(density);
      collider.setFriction(materialSpec.friction);
      collider.setRestitution(materialSpec.restitution);
      body.setTranslation({ x: origin.x, y: origin.y, z: origin.z }, true);
      body.setRotation({ x: 0, y: 0, z: 0, w: 1 }, true);
      body.setLinvel({ x: dir.x * speed, y: dir.y * speed, z: dir.z * speed }, true);
      body.setAngvel(
        { x: (Math.random() - 0.5) * 1.2, y: (Math.random() - 0.5) * 1.2, z: (Math.random() - 0.5) * 1.2 },
        true,
      );
      body.wakeUp();
      this.spherePositions[index * 3] = origin.x;
      this.spherePositions[index * 3 + 1] = origin.y;
      this.spherePositions[index * 3 + 2] = origin.z;
    } else {
      this.spherePositions[index * 3] = origin.x;
      this.spherePositions[index * 3 + 1] = origin.y;
      this.spherePositions[index * 3 + 2] = origin.z;
      this.fbVel[index * 3] = dir.x * speed;
      this.fbVel[index * 3 + 1] = dir.y * speed;
      this.fbVel[index * 3 + 2] = dir.z * speed;
      this.fbAng[index * 3] = (Math.random() - 0.5) * 1.2;
      this.fbAng[index * 3 + 1] = (Math.random() - 0.5) * 1.2;
      this.fbAng[index * 3 + 2] = (Math.random() - 0.5) * 1.2;
    }
  }

  private emitterPeriodFor(part: SculpturePart): number {
    return emitterPeriod(part.emitterBpm ?? this.bpm, part.emitterSubdivision ?? 2);
  }

  private seedEmitter(id: string): void {
    const record = this.partRecords.get(id);
    const state = this.emitterStates.get(id);
    if (!record || !state || record.config.type !== 'emitter' || record.config.emitterActive === false) return;
    state.seeded = true;
    this.launchSphere(record.config, { speedFactor: 1, originJitter: 0.01 });
    const order = this.emitterStates.size;
    state.nextEmit = this.simTimeSec + this.emitterPeriodFor(record.config) * (0.35 + (order % 3) * 0.12);
  }

  private seedAllEmitters(): void {
    this.emitterStates.clear();
    let order = 0;
    for (const [id, record] of this.partRecords) {
      if (record.config.type !== 'emitter') continue;
      if (record.config.emitterActive === false) {
        this.emitterStates.set(id, { nextEmit: Number.POSITIVE_INFINITY, seeded: false });
        continue;
      }
      const state: EmitterState = { nextEmit: this.simTimeSec + 0.01, seeded: false };
      this.emitterStates.set(id, state);
      this.launchSphere(record.config, { speedFactor: 1, originJitter: 0.01 });
      state.seeded = true;
      state.nextEmit = this.simTimeSec + this.emitterPeriodFor(record.config) * (0.45 + order * 0.17);
      order += 1;
    }
  }

  private processEmissions(): void {
    let burstBudget = 8;
    for (const [id, record] of this.partRecords) {
      if (record.config.type !== 'emitter') continue;
      const state = this.emitterStates.get(id);
      if (!state) continue;
      if (record.config.emitterActive === false) continue;
      const period = this.emitterPeriodFor(record.config);
      let guard = 0;
      while (state.nextEmit <= this.simTimeSec && guard < 4 && burstBudget > 0) {
        this.launchSphere(record.config);
        state.nextEmit += period;
        guard += 1;
        burstBudget -= 1;
      }
      if (state.nextEmit < this.simTimeSec - period * 2) state.nextEmit = this.simTimeSec + period;
    }
  }

  /** Drops an immediate musical burst from every active emitter. */
  burst(): void {
    let emitted = false;
    for (const record of this.partRecords.values()) {
      if (record.config.type !== 'emitter' || record.config.emitterActive === false) continue;
      emitted = true;
      this.launchSphere(record.config, { speedFactor: 0.94, originJitter: 0.03, spreadScale: 1.5 });
      this.launchSphere(record.config, { speedFactor: 1.0, originJitter: 0.05, spreadScale: 1.9 });
      this.launchSphere(record.config, { speedFactor: 1.08, originJitter: 0.07, spreadScale: 2.3 });
    }
    if (!emitted) {
      const synthetic = {
        id: 'burst',
        type: 'emitter',
        position: { x: 0, y: 10.5, z: 0 },
        rotation: { x: Math.PI / 2, y: 0, z: 0 },
        scale: { x: 1, y: 1, z: 1 },
        material: 'brass',
        scaleDegree: 0,
        octaveOffset: 0,
        gainDb: -4,
        emitterSpeed: 1.6,
        emitterSpread: 0.12,
        emitterSphereRadius: 0.14,
        emitterSphereMat: 'steel',
      } as SculpturePart;
      for (let i = 0; i < 4; i += 1) this.launchSphere(synthetic, { speedFactor: 0.9 + i * 0.08, spreadScale: 2.5 });
    }
  }

  reset(): void {
    for (let i = 0; i < POOL_SIZE; i += 1) if (this.sphereActive[i]) this.recycleSphere(i);
    this.accumulator = 0;
    this.simTimeSec = 0;
    this.peakImpulseNs = 0;
    this.events.length = 0;
    this.cooldown.clear();
    this.collisionTimestamps = [];
    this.sphereSettle.fill(0);
    this.fbSettle.fill(0);
    if (this.mode === 'rapier' && this.world) {
      for (const record of this.partRecords.values()) {
        if (record.dynamicBody && record.dynamicInitial) {
          const pose = record.dynamicInitial;
          record.dynamicBody.setTranslation({ x: pose.x, y: pose.y, z: pose.z }, true);
          record.dynamicBody.setRotation({ x: pose.qx, y: pose.qy, z: pose.qz, w: pose.qw }, true);
          record.dynamicBody.setLinvel(ZERO, true);
          record.dynamicBody.setAngvel(ZERO, true);
          record.dynamicBody.wakeUp();
        }
      }
    }
    this.seedAllEmitters();
  }

  // ---------------------------------------------------------------------------
  // Simulation
  // ---------------------------------------------------------------------------

  step(scaledDelta: number): void {
    this.events.length = 0;
    const t0 = performance.now();
    const clamped = Math.min(Math.max(scaledDelta, 0), MAX_FRAME_DT * 2);
    this.accumulator += clamped;
    let steps = 0;
    if (this.mode === 'rapier') {
      while (this.accumulator >= FIXED_DT && steps < MAX_SUBSTEPS) {
        this.applyWellsRapier();
        this.world?.step(this.queue ?? undefined);
        this.simTimeSec += FIXED_DT;
        this.processEmissions();
        // EventQueue(autoDrain = true) clears before each step, so drain after
        // every substep into the frame's ring buffer.
        this.processRapierEvents();
        this.accumulator -= FIXED_DT;
        steps += 1;
      }
      this.accumulator = Math.min(this.accumulator, FIXED_DT);
      this.syncRapierSpheres();
    } else {
      while (this.accumulator >= FIXED_DT && steps < MAX_SUBSTEPS) {
        this.stepFallbackSubstep();
        this.simTimeSec += FIXED_DT;
        this.processEmissions();
        this.accumulator -= FIXED_DT;
        steps += 1;
      }
      this.accumulator = Math.min(this.accumulator, FIXED_DT);
    }
    this.stepMs = performance.now() - t0;
    const cutoff = performance.now() - 1000;
    while (this.collisionTimestamps.length > 0 && (this.collisionTimestamps[0] ?? 0) < cutoff) {
      this.collisionTimestamps.shift();
    }
  }

  get collisionsPerSec(): number {
    return this.collisionTimestamps.length;
  }

  getSphereBornAt(index: number): number {
    return this.bornAt[index] ?? 0;
  }

  getSphereVelocity(index: number): { x: number; y: number; z: number } {
    if (index < 0 || index >= POOL_SIZE || !this.sphereActive[index]) return { x: 0, y: 0, z: 0 };
    if (this.mode === 'rapier') {
      const body = this.sphereBodies[index];
      if (!body) return { x: 0, y: 0, z: 0 };
      const v = body.linvel();
      return { x: v.x, y: v.y, z: v.z };
    }
    return {
      x: this.fbVel[index * 3] ?? 0,
      y: this.fbVel[index * 3 + 1] ?? 0,
      z: this.fbVel[index * 3 + 2] ?? 0,
    };
  }

  getDynamicPose(partId: string): DynamicPose | null {
    const record = this.partRecords.get(partId);
    if (!record) return null;
    const part = record.config;
    if (part.type === 'pendulum_mallet') {
      if (this.mode === 'rapier' && record.dynamicBody) {
        const p = record.dynamicBody.translation();
        const q = record.dynamicBody.rotation();
        return { x: p.x, y: p.y, z: p.z, qx: q.x, qy: q.y, qz: q.z, qw: q.w };
      }
      const { length } = pendulumEffective(part);
      const pivotQ = quaternionFromPart(part);
      const omega = Math.sqrt(Math.max(2, -this.gravityY) / Math.max(0.4, length));
      const damping = Math.exp(-0.018 * this.simTimeSec);
      const angle = PENDULUM_REST_ANGLE * damping * Math.cos(omega * this.simTimeSec);
      const swing = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), angle);
      const pivot = new THREE.Vector3(part.position.x, part.position.y, part.position.z);
      const local = new THREE.Vector3(0, -length, 0).applyQuaternion(swing);
      const position = pivot.clone().add(local.applyQuaternion(pivotQ));
      const quaternion = pivotQ.clone().multiply(swing);
      return { x: position.x, y: position.y, z: position.z, qx: quaternion.x, qy: quaternion.y, qz: quaternion.z, qw: quaternion.w };
    }
    if (part.type === 'pinwheel_gate') {
      if (this.mode === 'rapier' && record.dynamicBody) {
        const p = record.dynamicBody.translation();
        const q = record.dynamicBody.rotation();
        return { x: p.x, y: p.y, z: p.z, qx: q.x, qy: q.y, qz: q.z, qw: q.w };
      }
      const pivotQ = quaternionFromPart(part);
      const spin = new THREE.Quaternion().setFromAxisAngle(
        new THREE.Vector3(0, 0, 1),
        1.35 * this.simTimeSec + 0.18 * Math.sin(this.simTimeSec * 2.2),
      );
      const q = pivotQ.clone().multiply(spin);
      return {
        x: part.position.x,
        y: part.position.y,
        z: part.position.z,
        qx: q.x,
        qy: q.y,
        qz: q.z,
        qw: q.w,
      };
    }
    return null;
  }

  // ---------------------------------------------------------------------------
  // Rapier forces, events and sync
  // ---------------------------------------------------------------------------

  private applyWellsRapier(): void {
    if (!this.world) return;
    for (const record of this.partRecords.values()) {
      const part = record.config;
      if (part.type !== 'magnetic_well' || !part.wellStrength) continue;
      const radius = part.wellRadius ?? 3.4;
      const radiusSq = radius * radius;
      const sign = Math.sign(part.wellStrength);
      for (let i = 0; i < POOL_SIZE; i += 1) {
        if (!this.sphereActive[i]) continue;
        const body = this.sphereBodies[i];
        if (!body) continue;
        const p = body.translation();
        const dx = part.position.x - p.x;
        const dy = part.position.y - p.y;
        const dz = part.position.z - p.z;
        const distSq = dx * dx + dy * dy + dz * dz;
        if (distSq > radiusSq || distSq < 0.01) continue;
        const dist = Math.sqrt(distSq);
        const mass = body.mass();
        const accel = Math.min(Math.abs(part.wellStrength) * WELL_FORCE_GAIN / Math.max(distSq, 0.25), MAX_WELL_ACCEL);
        const impulse = (sign * accel * mass * FIXED_DT) / dist;
        body.applyImpulse({ x: dx * impulse, y: dy * impulse, z: dz * impulse }, true);
      }
    }
  }

  private processRapierEvents(): void {
    const queue = this.queue;
    if (!queue || !this.world) return;
    const nowMs = performance.now();

    queue.drainCollisionEvents((h1, h2, started) => {
      if (!started) return;
      const a = this.colliderMeta.get(h1);
      const b = this.colliderMeta.get(h2);
      if (!a || !b) return;
      if (a.kind === 'sphere' && b.kind === 'part' && b.partType === 'absorber_sink') {
        this.recycleSphere(a.index);
      } else if (b.kind === 'sphere' && a.kind === 'part' && a.partType === 'absorber_sink') {
        this.recycleSphere(b.index);
      }
    });

    queue.drainContactForceEvents((event) => {
      const h1 = event.collider1();
      const h2 = event.collider2();
      const a = this.colliderMeta.get(h1);
      const b = this.colliderMeta.get(h2);
      if (!a || !b) return;
      const force = event.totalForceMagnitude();
      if (force <= 0) return;
      const forceDir = event.maxForceDirection();
      const impulse = force * FIXED_DT;
      if (a.kind === 'sphere' && b.kind === 'part') {
        this.handleSpherePartContact(a.index, b, h1, h2, impulse, forceDir, nowMs);
      } else if (b.kind === 'sphere' && a.kind === 'part') {
        this.handleSpherePartContact(b.index, a, h1, h2, impulse, forceDir, nowMs);
      } else if (a.kind === 'part' && b.kind === 'part') {
        this.handlePartPartContact(a, b, h1, h2, impulse, nowMs);
      }
    });

    if (this.cooldown.size > 900) {
      for (const [key, stamp] of this.cooldown) if (nowMs - stamp > 2500) this.cooldown.delete(key);
    }

    // Cull runaways, recycle settled floor spheres and update rest timers.
    for (let i = 0; i < POOL_SIZE; i += 1) {
      if (!this.sphereActive[i]) continue;
      const body = this.sphereBodies[i];
      if (!body) continue;
      const p = body.translation();
      const radius = this.sphereRadii[i] ?? DEFAULT_SPHERE_RADIUS;
      if (p.y < CULL_Y || Math.sqrt(p.x * p.x + p.z * p.z) > CULL_RADIUS) {
        this.recycleSphere(i);
        continue;
      }
      const v = body.linvel();
      if (p.y < radius + 0.03 && Math.hypot(v.x, v.y, v.z) < 0.16) {
        this.sphereSettle[i] = (this.sphereSettle[i] ?? 0) + FIXED_DT;
        if ((this.sphereSettle[i] ?? 0) > FLOOR_SETTLE_SECONDS) this.recycleSphere(i);
      } else {
        this.sphereSettle[i] = 0;
      }
    }
  }

  private readyForContact(key: string, nowMs: number): boolean {
    const last = this.cooldown.get(key);
    if (last !== undefined && nowMs - last < REFRACTORY_MS) return false;
    this.cooldown.set(key, nowMs);
    return true;
  }

  private pushEvent(
    target: SculpturePart,
    materialA: MaterialId,
    materialB: MaterialId,
    worldPos: THREE.Vector3,
    normal: THREE.Vector3,
    normalImpulse: number,
    tangentSpeed: number,
    sphereIndex: number | undefined,
    nowMs: number,
    boosted = false,
  ): void {
    const event: CollisionAudioEvent = {
      partId: target.id,
      partType: target.type,
      materialA,
      materialB,
      worldPos: { x: worldPos.x, y: worldPos.y, z: worldPos.z },
      normalImpulse,
      tangentSpeed,
      scaleDegree: target.scaleDegree,
      octaveOffset: target.octaveOffset,
      gainDb: target.gainDb,
      timestampMs: nowMs,
      panOverride: target.panOverride,
      normal: { x: normal.x, y: normal.y, z: normal.z },
      sphereIndex,
      boosted,
    };
    this.events.push(event);
    this.collisionTimestamps.push(nowMs);
    this.peakImpulseNs = Math.max(this.peakImpulseNs, normalImpulse);
  }

  private handleSpherePartContact(
    sphereIndex: number,
    meta: Extract<ColliderMeta, { kind: 'part' }>,
    h1: number,
    h2: number,
    impulse: number,
    forceDir: { x: number; y: number; z: number },
    nowMs: number,
  ): void {
    if (meta.partType === 'absorber_sink') {
      this.recycleSphere(sphereIndex);
      return;
    }
    if (!this.sphereActive[sphereIndex]) return;
    const record = this.partRecords.get(meta.partId);
    const body = this.sphereBodies[sphereIndex];
    if (!record || !body) return;
    const key = `${meta.partId}:${sphereIndex}`;
    if (!this.readyForContact(key, nowMs)) return;

    const sp = body.translation();
    const contactPoint = _v1.set(sp.x, sp.y, sp.z);
    const normal = _v2.set(forceDir.x, forceDir.y, forceDir.z);
    const cp = _v3;
    let hasPoint = false;
    this.world?.narrowPhase.contactPair(h1, h2, (manifold) => {
      if (hasPoint || manifold.numSolverContacts() <= 0) return;
      const point = manifold.solverContactPoint(0);
      const n = manifold.normal();
      cp.set(point.x, point.y, point.z);
      normal.set(n.x, n.y, n.z);
      hasPoint = true;
    });
    const radius = this.sphereRadii[sphereIndex] ?? DEFAULT_SPHERE_RADIUS;
    if (hasPoint) {
      contactPoint.copy(cp);
      normal.set(sp.x - cp.x, sp.y - cp.y, sp.z - cp.z);
      if (normal.lengthSq() < 1e-6) normal.set(forceDir.x, forceDir.y, forceDir.z);
      normal.normalize();
    } else {
      normal.set(forceDir.x, forceDir.y, forceDir.z);
      if (normal.lengthSq() < 1e-6) normal.set(0, 1, 0);
      normal.normalize();
      contactPoint.set(sp.x, sp.y, sp.z).addScaledVector(normal, -radius);
    }
    if (normal.dot(_v3.set(sp.x - contactPoint.x, sp.y - contactPoint.y, sp.z - contactPoint.z)) < 0) {
      normal.negate();
    }

    const velocity = body.linvel();
    const normalSpeed = velocity.x * normal.x + velocity.y * normal.y + velocity.z * normal.z;
    const tangentSpeed = Math.hypot(
      velocity.x - normal.x * normalSpeed,
      velocity.y - normal.y * normalSpeed,
      velocity.z - normal.z * normalSpeed,
    );

    let boosted = false;
    if (record.config.type === 'spring_trampoline' && impulse > 0.12) {
      const q = quaternionFromPart(record.config);
      const up = _v3.set(0, 1, 0).applyQuaternion(q);
      const toward = velocity.x * up.x + velocity.y * up.y + velocity.z * up.z;
      if (toward < 0.6) {
        const boost = record.config.trampolineForce ?? 8.2;
        const mass = body.mass();
        body.applyImpulse({ x: up.x * boost * mass, y: up.y * boost * mass, z: up.z * boost * mass }, true);
        boosted = true;
      }
    }

    this.pushEvent(
      record.config,
      this.sphereMaterials[sphereIndex] ?? 'steel',
      record.config.material,
      contactPoint,
      normal,
      impulse,
      tangentSpeed,
      sphereIndex,
      nowMs,
      boosted,
    );
  }

  private handlePartPartContact(
    a: Extract<ColliderMeta, { kind: 'part' }>,
    b: Extract<ColliderMeta, { kind: 'part' }>,
    h1: number,
    h2: number,
    impulse: number,
    nowMs: number,
  ): void {
    let striker = a;
    let target = b;
    if (a.dynamic && !b.dynamic) {
      striker = a;
      target = b;
    } else if (b.dynamic && !a.dynamic) {
      striker = b;
      target = a;
    } else if (a.dynamic && b.dynamic) {
      striker = a;
      target = b;
    } else {
      return;
    }
    if (target.partType === 'absorber_sink' || target.partType === 'magnetic_well') return;
    const strikerRecord = this.partRecords.get(striker.partId);
    const targetRecord = this.partRecords.get(target.partId);
    if (!strikerRecord || !targetRecord) return;
    const key = `part:${striker.partId}:${target.partId}`;
    if (!this.readyForContact(key, nowMs)) return;

    const cp = _v1;
    const normal = _v2.set(0, 1, 0);
    let hasPoint = false;
    this.world?.narrowPhase.contactPair(h1, h2, (manifold) => {
      if (hasPoint || manifold.numSolverContacts() <= 0) return;
      const point = manifold.solverContactPoint(0);
      const n = manifold.normal();
      cp.set(point.x, point.y, point.z);
      normal.set(n.x, n.y, n.z);
      hasPoint = true;
    });

    // Estimate the striker's local point velocity (useful for spinning gates).
    let vx = 0;
    let vy = 0;
    let vz = 0;
    const body = strikerRecord.dynamicBody;
    if (body) {
      const lin = body.linvel();
      const ang = body.angvel();
      const p = body.translation();
      const rx = hasPoint ? cp.x - p.x : 0;
      const ry = hasPoint ? cp.y - p.y : 0;
      const rz = hasPoint ? cp.z - p.z : 0;
      vx = lin.x + (ang.y * rz - ang.z * ry);
      vy = lin.y + (ang.z * rx - ang.x * rz);
      vz = lin.z + (ang.x * ry - ang.y * rx);
    }
    const normalComp = vx * normal.x + vy * normal.y + vz * normal.z;
    const tangentSpeed = Math.hypot(vx - normal.x * normalComp, vy - normal.y * normalComp, vz - normal.z * normalComp);

    if (!hasPoint) {
      // Fall back to the midpoint between the two bodies.
      const targetBody = targetRecord.bodies[0];
      const sp = body?.translation();
      const tp = targetBody?.translation();
      if (sp && tp) cp.set((sp.x + tp.x) / 2, (sp.y + tp.y) / 2, (sp.z + tp.z) / 2);
      else return;
    }

    this.pushEvent(
      targetRecord.config,
      strikerRecord.config.material,
      targetRecord.config.material,
      cp,
      normal,
      impulse,
      tangentSpeed,
      undefined,
      nowMs,
    );
  }

  private syncRapierSpheres(): void {
    for (let i = 0; i < POOL_SIZE; i += 1) {
      if (!this.sphereActive[i]) {
        this.sphereQuats[i * 4 + 3] = 1;
        continue;
      }
      const body = this.sphereBodies[i];
      if (!body) continue;
      const p = body.translation();
      const q = body.rotation();
      this.spherePositions[i * 3] = p.x;
      this.spherePositions[i * 3 + 1] = p.y;
      this.spherePositions[i * 3 + 2] = p.z;
      this.sphereQuats[i * 4] = q.x;
      this.sphereQuats[i * 4 + 1] = q.y;
      this.sphereQuats[i * 4 + 2] = q.z;
      this.sphereQuats[i * 4 + 3] = q.w;
    }
  }

  // ---------------------------------------------------------------------------
  // Pure TypeScript fallback solver (symplectic Euler + sphere/capsule/plane)
  // ---------------------------------------------------------------------------

  private stepFallbackSubstep(): void {
    const dt = FIXED_DT;
    const nowMs = performance.now();
    const parts = Array.from(this.partRecords.values()).map((record) => record.config);
    const wells = parts.filter((part) => part.type === 'magnetic_well' && part.wellStrength);

    for (let i = 0; i < POOL_SIZE; i += 1) {
      if (!this.sphereActive[i]) continue;
      const ix = i * 3;
      const radius = this.sphereRadii[i] ?? DEFAULT_SPHERE_RADIUS;
      let px = this.spherePositions[ix] ?? 0;
      let py = this.spherePositions[ix + 1] ?? -200;
      let pz = this.spherePositions[ix + 2] ?? 0;
      let vx = this.fbVel[ix] ?? 0;
      let vy = this.fbVel[ix + 1] ?? 0;
      let vz = this.fbVel[ix + 2] ?? 0;

      // Symplectic Euler: velocity first, then position with the new velocity.
      vy += this.gravityY * dt;
      for (const well of wells) {
        const dx = well.position.x - px;
        const dy = well.position.y - py;
        const dz = well.position.z - pz;
        const distSq = dx * dx + dy * dy + dz * dz;
        const wellRadius = well.wellRadius ?? 3.4;
        if (distSq > wellRadius * wellRadius || distSq < 0.01) continue;
        const dist = Math.sqrt(distSq);
        const accel = Math.min(
          Math.abs(well.wellStrength ?? 0) * WELL_FORCE_GAIN / Math.max(distSq, 0.25),
          MAX_WELL_ACCEL,
        ) * Math.sign(well.wellStrength ?? 0);
        vx += ((dx / dist) * accel) * dt;
        vy += ((dy / dist) * accel) * dt;
        vz += ((dz / dist) * accel) * dt;
      }
      vx *= 1 - 0.012 * dt;
      vz *= 1 - 0.012 * dt;
      px += vx * dt;
      py += vy * dt;
      pz += vz * dt;

      // Floor plane.
      if (py < radius) {
        const e = 0.24;
        const mass = this.fallbackMass(i, radius);
        const vn = vy;
        py = radius;
        if (vn < 0) {
          const jn = -(1 + e) * vn * mass;
          vy = -vn * e;
          const fric = Math.min(1, 0.55 * Math.abs(jn) / Math.max(1e-5, mass * Math.abs(vn)));
          vx *= 1 - fric * 0.35;
          vz *= 1 - fric * 0.35;
          // The floor is deliberately silent; only momentum is exchanged.
          void jn;
        }
        if (Math.hypot(vx, vy, vz) < 0.16) {
          this.fbSettle[i] = (this.fbSettle[i] ?? 0) + dt;
          if ((this.fbSettle[i] ?? 0) > FLOOR_SETTLE_SECONDS) {
            this.recycleSphere(i);
            continue;
          }
        } else {
          this.fbSettle[i] = 0;
        }
      }

      // Part collisions.
      for (const part of parts) {
        if (part.type === 'magnetic_well') continue;
        const kind = part.type;
        if (kind === 'emitter' || kind === 'chime_bar' || kind === 'glass_plate' || kind === 'spring_trampoline' || kind === 'absorber_sink') {
          const ext = this.fallbackBoxExtents(part);
          if (!ext) continue;
          _q1.copy(quaternionFromPart(part));
          _q2.copy(_q1).invert();
          _v1.set(px - part.position.x, py - part.position.y, pz - part.position.z).applyQuaternion(_q2);
          const lx = _v1.x;
          const ly = _v1.y;
          const lz = _v1.z;
          const cx = clamp(lx, -ext.x, ext.x);
          const cy = clamp(ly, -ext.y, ext.y);
          const cz = clamp(lz, -ext.z, ext.z);
          const inside = cx === lx && cy === ly && cz === lz;
          if (kind === 'absorber_sink') {
            if (Math.abs(lx) < ext.x + 0.08 && ly < ext.y + 0.5 && ly > -ext.y - 0.5 && Math.abs(lz) < ext.z + 0.08) {
              this.recycleSphere(i);
              break;
            }
            continue;
          }
          let nx: number;
          let ny: number;
          let nz: number;
          let penetration: number;
          if (inside) {
            const dx = ext.x - Math.abs(lx);
            const dy = ext.y - Math.abs(ly);
            const dz = ext.z - Math.abs(lz);
            if (dy <= dx && dy <= dz) {
              ny = Math.sign(ly) || 1;
              nx = 0;
              nz = 0;
              penetration = dy + radius;
            } else if (dx <= dz) {
              nx = Math.sign(lx) || 1;
              ny = 0;
              nz = 0;
              penetration = dx + radius;
            } else {
              nx = 0;
              ny = 0;
              nz = Math.sign(lz) || 1;
              penetration = dz + radius;
            }
          } else {
            const ddx = lx - cx;
            const ddy = ly - cy;
            const ddz = lz - cz;
            const dist = Math.hypot(ddx, ddy, ddz);
            if (dist >= radius || dist < 1e-6) continue;
            nx = ddx / dist;
            ny = ddy / dist;
            nz = ddz / dist;
            penetration = radius - dist;
          }
          // Local normal -> world normal.
          _v2.set(nx, ny, nz).applyQuaternion(_q1).normalize();
          const nwx = _v2.x;
          const nwy = _v2.y;
          const nwz = _v2.z;
          px += nwx * penetration;
          py += nwy * penetration;
          pz += nwz * penetration;
          const resolved = this.fallbackResolve(
            part,
            i,
            radius,
            nwx,
            nwy,
            nwz,
            px - nwx * radius,
            py - nwy * radius,
            pz - nwz * radius,
            vx,
            vy,
            vz,
            nowMs,
          );
          vx = resolved.x;
          vy = resolved.y;
          vz = resolved.z;
        } else if (kind === 'bumper_drum') {
          _q1.copy(quaternionFromPart(part));
          _q2.copy(_q1).invert();
          _v1.set(px - part.position.x, py - part.position.y, pz - part.position.z).applyQuaternion(_q2);
          const avgXZ = (part.scale.x + part.scale.z) / 2;
          const drumR = 0.68 * avgXZ;
          const halfH = 0.18 * part.scale.y;
          const lx = _v1.x;
          const ly = _v1.y;
          const lz = _v1.z;
          const cy = clamp(ly, -halfH, halfH);
          const radial = Math.hypot(lx, lz);
          let cx = lx;
          let cz = lz;
          if (radial > drumR) {
            cx = (lx / radial) * drumR;
            cz = (lz / radial) * drumR;
          }
          const ddx = lx - cx;
          const ddy = ly - cy;
          const ddz = lz - cz;
          const dist = Math.hypot(ddx, ddy, ddz);
          let nx = 0;
          let ny = 0;
          let nz = 0;
          let penetration = 0;
          if (dist > 1e-6) {
            if (dist >= radius) continue;
            nx = ddx / dist;
            ny = ddy / dist;
            nz = ddz / dist;
            penetration = radius - dist;
          } else {
            // Centre inside the cylinder: push toward the closest flat face.
            const topGap = halfH - ly;
            const bottomGap = ly + halfH;
            const sideGap = drumR - radial;
            if (topGap <= bottomGap && topGap <= sideGap) {
              ny = 1;
              penetration = topGap + radius;
            } else if (bottomGap <= sideGap) {
              ny = -1;
              penetration = bottomGap + radius;
            } else {
              nx = radial > 1e-6 ? lx / radial : 1;
              nz = radial > 1e-6 ? lz / radial : 0;
              penetration = sideGap + radius;
            }
          }
          _v2.set(nx, ny, nz).applyQuaternion(_q1).normalize();
          px += _v2.x * penetration;
          py += _v2.y * penetration;
          pz += _v2.z * penetration;
          const resolved = this.fallbackResolve(
            part,
            i,
            radius,
            _v2.x,
            _v2.y,
            _v2.z,
            px - _v2.x * radius,
            py - _v2.y * radius,
            pz - _v2.z * radius,
            vx,
            vy,
            vz,
            nowMs,
          );
          vx = resolved.x;
          vy = resolved.y;
          vz = resolved.z;
        } else if (kind === 'funnel_vortex') {
          const dims = funnelDimensions(part);
          _q1.copy(quaternionFromPart(part));
          _q2.copy(_q1).invert();
          _v1.set(px - part.position.x, py - part.position.y, pz - part.position.z).applyQuaternion(_q2);
          const lx = _v1.x;
          const ly = _v1.y;
          const lz = _v1.z;
          const r = Math.hypot(lx, lz);
          if (r < dims.innerRadius - radius || r > dims.outerRadius + radius) continue;
          const s = clamp((r - dims.innerRadius) / (dims.outerRadius - dims.innerRadius), 0.02, 1);
          const ySurface = -dims.depth / 2 + dims.depth * Math.pow(s, 1.75);
          const dyDr = (dims.depth * 1.75 * Math.pow(s, 0.75)) / (dims.outerRadius - dims.innerRadius);
          const ca = r > 1e-5 ? lx / r : 1;
          const sa = r > 1e-5 ? lz / r : 0;
          _v2.set(-dyDr * ca, 1, -dyDr * sa).normalize();
          const distance = (ly - ySurface) * _v2.y;
          if (distance > radius - 0.005 || distance < -radius * 1.8) continue;
          const penetration = radius - distance;
          _v3.copy(_v2).applyQuaternion(_q1).normalize();
          px += _v3.x * penetration;
          py += _v3.y * penetration;
          pz += _v3.z * penetration;
          const resolved = this.fallbackResolve(
            part,
            i,
            radius,
            _v3.x,
            _v3.y,
            _v3.z,
            px - _v3.x * radius,
            py - _v3.y * radius,
            pz - _v3.z * radius,
            vx,
            vy,
            vz,
            nowMs,
          );
          vx = resolved.x;
          vy = resolved.y;
          vz = resolved.z;
        } else if (kind === 'brass_rail' || kind === 'helical_ramp') {
          // Capsule-chain approximation of the exact trimesh centreline.
          _q1.copy(quaternionFromPart(part));
          _v1.set(part.position.x, part.position.y, part.position.z);
          const segs = 14;
          const railHalf = 0.034 * part.scale.y;
          let bestDist = Infinity;
          let bx = 0;
          let by = 0;
          let bz = 0;
          for (let s = 0; s < segs; s += 1) {
            const a = this.trackPoint(part, s / segs, _v2);
            const ax = _v1.x + a.x;
            const ay = _v1.y + a.y;
            const az = _v1.z + a.z;
            const b = this.trackPoint(part, (s + 1) / segs, _v3);
            const bxw = _v1.x + b.x;
            const byw = _v1.y + b.y;
            const bzw = _v1.z + b.z;
            const abx = bxw - ax;
            const aby = byw - ay;
            const abz = bzw - az;
            const lenSq = abx * abx + aby * aby + abz * abz;
            const t = clamp(((px - ax) * abx + (py - ay) * aby + (pz - az) * abz) / Math.max(lenSq, 1e-8), 0, 1);
            const qx = ax + abx * t;
            const qy = ay + aby * t;
            const qz = az + abz * t;
            const dist = Math.hypot(px - qx, py - qy, pz - qz);
            if (dist < bestDist) {
              bestDist = dist;
              bx = qx;
              by = qy;
              bz = qz;
            }
          }
          if (bestDist < railHalf + radius && bestDist > 1e-5) {
            const nx = (px - bx) / bestDist;
            const ny = (py - by) / bestDist;
            const nz = (pz - bz) / bestDist;
            const penetration = railHalf + radius - bestDist;
            px += nx * penetration;
            py += ny * penetration;
            pz += nz * penetration;
            const resolved = this.fallbackResolve(
              part,
              i,
              radius,
              nx,
              ny,
              nz,
              bx,
              by,
              bz,
              vx,
              vy,
              vz,
              nowMs,
            );
            vx = resolved.x;
            vy = resolved.y;
            vz = resolved.z;
          }
        }
      }

      // Culling.
      if (py < CULL_Y || Math.hypot(px, pz) > CULL_RADIUS) {
        this.recycleSphere(i);
        continue;
      }

      this.fbVel[ix] = vx;
      this.fbVel[ix + 1] = vy;
      this.fbVel[ix + 2] = vz;
      this.spherePositions[ix] = px;
      this.spherePositions[ix + 1] = py;
      this.spherePositions[ix + 2] = pz;
      // Integrate orientation from angular velocity.
      const ax = this.fbAng[ix] ?? 0;
      const ay = this.fbAng[ix + 1] ?? 0;
      const az = this.fbAng[ix + 2] ?? 0;
      const ox = this.sphereQuats[i * 4] ?? 0;
      const oy = this.sphereQuats[i * 4 + 1] ?? 0;
      const oz = this.sphereQuats[i * 4 + 2] ?? 0;
      const ow = this.sphereQuats[i * 4 + 3] ?? 1;
      const hx = 0.5 * dt * ax;
      const hy = 0.5 * dt * ay;
      const hz = 0.5 * dt * az;
      const nqx = ox + (hy * oz - hz * oy + hx * ow);
      const nqy = oy + (hz * ox - hx * oz + hy * ow);
      const nqz = oz + (hx * oy - hy * ox + hz * ow);
      const nqw = ow - (hx * ox + hy * oy + hz * oz);
      const qLen = Math.hypot(nqx, nqy, nqz, nqw) || 1;
      this.sphereQuats[i * 4] = nqx / qLen;
      this.sphereQuats[i * 4 + 1] = nqy / qLen;
      this.sphereQuats[i * 4 + 2] = nqz / qLen;
      this.sphereQuats[i * 4 + 3] = nqw / qLen;
    }

    // Fallback pendulum/chime strikes and pinwheel ticks keep all presets audible.
    this.fallbackKineticEvents(nowMs);
  }

  private fallbackKineticEvents(nowMs: number): void {
    const parts = Array.from(this.partRecords.values()).map((record) => record.config);
    const pendulums = parts.filter((part) => part.type === 'pendulum_mallet');
    const chimes = parts.filter((part) => part.type === 'chime_bar');
    for (const pendulum of pendulums) {
      const pose = this.getDynamicPose(pendulum.id);
      if (!pose) continue;
      const { bobRadius, length } = pendulumEffective(pendulum);
      for (const chime of chimes) {
        const ext = this.fallbackBoxExtents(chime);
        if (!ext) continue;
        _q1.copy(quaternionFromPart(chime));
        _q2.copy(_q1).invert();
        _v1.set(pose.x - chime.position.x, pose.y - chime.position.y, pose.z - chime.position.z).applyQuaternion(_q2);
        const dx = Math.max(Math.abs(_v1.x) - ext.x, 0);
        const dy = Math.max(Math.abs(_v1.y) - ext.y, 0);
        const dz = Math.max(Math.abs(_v1.z) - ext.z, 0);
        const dist = Math.hypot(dx, dy, dz);
        if (dist > bobRadius + 0.02) continue;
        const key = `fbpend:${pendulum.id}:${chime.id}`;
        if (!this.readyForContact(key, nowMs)) continue;
        const omega = Math.sqrt(Math.max(2, -this.gravityY) / Math.max(0.4, length));
        const speed = Math.abs(PENDULUM_REST_ANGLE * omega * length * Math.sin(omega * this.simTimeSec));
        const impulse = clamp(0.35 + speed * 0.65, 0.35, 6);
        _v2.set(pose.x - chime.position.x, pose.y - chime.position.y, pose.z - chime.position.z).normalize();
        _v3.set(pose.x - _v2.x * bobRadius, pose.y - _v2.y * bobRadius, pose.z - _v2.z * bobRadius);
        this.pushEvent(chime, pendulum.material, chime.material, _v3, _v2.negate(), impulse, speed, undefined, nowMs);
      }
    }
    for (const part of parts) {
      if (part.type !== 'pinwheel_gate') continue;
      let near = false;
      for (let i = 0; i < POOL_SIZE; i += 1) {
        if (!this.sphereActive[i]) continue;
        const dx = (this.spherePositions[i * 3] ?? 0) - part.position.x;
        const dy = (this.spherePositions[i * 3 + 1] ?? 0) - part.position.y;
        const dz = (this.spherePositions[i * 3 + 2] ?? 0) - part.position.z;
        if (dx * dx + dy * dy + dz * dz < 2.6) {
          near = true;
          break;
        }
      }
      if (!near) continue;
      const key = `fbwheel:${part.id}`;
      if (this.cooldown.has(key) && nowMs - (this.cooldown.get(key) ?? 0) < 300) continue;
      // A quarter-turn click when the animated wheel passes a cardinal position.
      const phase = (1.35 * this.simTimeSec + 0.18 * Math.sin(this.simTimeSec * 2.2)) / (Math.PI / 2);
      const quarter = Math.floor(phase);
      const prevPhase = Math.floor((1.35 * (this.simTimeSec - FIXED_DT) + 0.18 * Math.sin((this.simTimeSec - FIXED_DT) * 2.2)) / (Math.PI / 2));
      if (quarter === prevPhase) continue;
      this.cooldown.set(key, nowMs);
      _v1.set(part.position.x, part.position.y - 0.55, part.position.z);
      _v2.set(0, 1, 0);
      this.pushEvent(part, part.material, part.material, _v1, _v2, 1.1, 0.7, undefined, nowMs);
    }
  }

  private fallbackBoxExtents(part: SculpturePart): { x: number; y: number; z: number } | null {
    const s = part.scale;
    switch (part.type) {
      case 'chime_bar':
        return { x: 0.17 * s.x, y: 0.045 * s.y, z: 0.5 * chimeLength(part, this.rootMidi, this.scaleId) };
      case 'glass_plate':
        return { x: 1.2 * s.x, y: 0.04 * s.y, z: 0.85 * s.z };
      case 'spring_trampoline':
        return { x: 0.75 * s.x, y: 0.09 * s.y, z: 0.55 * s.z };
      case 'emitter':
        return { x: 0.23 * s.x, y: 0.23 * s.y, z: 0.475 * s.z };
      case 'absorber_sink':
        return { x: 1.0 * s.x, y: 0.37 * s.y, z: 0.45 * s.z };
      default:
        return null;
    }
  }

  private trackPoint(part: SculpturePart, u: number, out: THREE.Vector3): THREE.Vector3 {
    _q1.copy(quaternionFromPart(part));
    if (part.type === 'helical_ramp') {
      const turns = Math.max(0.5, Math.min(3, part.helixTurns ?? 1.5));
      const avgXZ = (part.scale.x + part.scale.z) / 2;
      const radius = 1.35 * avgXZ;
      const theta = u * turns * Math.PI * 2;
      out.set(radius * Math.cos(theta), 1.5 * part.scale.y - u * 3.0 * part.scale.y, radius * Math.sin(theta));
      return out.applyQuaternion(_q1);
    }
    const angle = part.railArcAngle ?? 0.55;
    const radiusBase = part.railArcRadius ?? 5.8;
    const sx = part.scale.x;
    const sy = part.scale.y;
    const sz = part.scale.z;
    if (Math.abs(angle) < 0.08) {
      out.set(0, 0.38 * sy - u * 0.76 * sy, -1.6 * sz + u * 3.2 * sz);
      return out.applyQuaternion(_q1);
    }
    const radius = radiusBase * ((sx + sz) / 2);
    const arcLength = radius * Math.abs(angle);
    const drop = Math.min(1.3, Math.max(0.32, 0.24 * arcLength)) * sy;
    const theta = (u - 0.5) * angle;
    out.set(radius * (Math.cos(theta) - Math.cos(angle / 2)), drop / 2 - u * drop, radius * Math.sin(theta));
    return out.applyQuaternion(_q1);
  }

  private fallbackMass(index: number, radius: number): number {
    const material = MATERIALS[this.sphereMaterials[index] ?? 'steel'];
    return (material.density * BODY_DENSITY_SCALE * 4 * Math.PI * radius * radius * radius) / 3;
  }

  private fallbackResolve(
    part: SculpturePart,
    index: number,
    radius: number,
    nx: number,
    ny: number,
    nz: number,
    cxp: number,
    cyp: number,
    czp: number,
    vx: number,
    vy: number,
    vz: number,
    nowMs: number,
  ): { x: number; y: number; z: number } {
    const spec = MATERIALS[part.material];
    const mass = this.fallbackMass(index, radius);
    const vn = vx * nx + vy * ny + vz * nz;
    if (vn >= 0) return { x: vx, y: vy, z: vz };
    let restitution = spec.restitution;
    if (part.type === 'spring_trampoline') restitution = Math.max(restitution, 0.8);
    if (part.type === 'bumper_drum') restitution = Math.max(restitution, MATERIALS.rubber.restitution);
    const jn = -(1 + restitution) * vn * mass;
    let outX = vx + nx * (-(1 + restitution) * vn);
    let outY = vy + ny * (-(1 + restitution) * vn);
    let outZ = vz + nz * (-(1 + restitution) * vn);
    // Coulomb friction on the tangential velocity.
    const tx = outX - nx * (outX * nx + outY * ny + outZ * nz);
    const ty = outY - ny * (outX * nx + outY * ny + outZ * nz);
    const tz = outZ - nz * (outX * nx + outY * ny + outZ * nz);
    const tLen = Math.hypot(tx, ty, tz);
    if (tLen > 1e-5) {
      const reduce = Math.min(1, spec.friction * 2.2 * (1 + Math.abs(vn) * 0.4));
      outX -= tx * reduce;
      outY -= ty * reduce;
      outZ -= tz * reduce;
    }
    if (part.type === 'spring_trampoline') {
      const q = quaternionFromPart(part);
      _v3.set(0, 1, 0).applyQuaternion(q);
      const boost = part.trampolineForce ?? 8.2;
      outX += _v3.x * boost;
      outY += _v3.y * boost;
      outZ += _v3.z * boost;
    }
    const key = `${part.id}:${index}`;
    if (jn > 0.12 && this.readyForContact(key, nowMs)) {
      _v1.set(cxp, cyp, czp);
      _v2.set(nx, ny, nz);
      const tangent = Math.hypot(vx - nx * vn, vy - ny * vn, vz - nz * vn);
      this.pushEvent(part, this.sphereMaterials[index] ?? 'steel', part.material, _v1, _v2, jn, tangent, index, nowMs, part.type === 'spring_trampoline');
    }
    return { x: outX, y: outY, z: outZ };
  }

  dispose(): void {
    this.removeAllParts();
    this.colliderMeta.clear();
    this.emitterStates.clear();
    this.cooldown.clear();
    this.collisionTimestamps = [];
    if (this.world) {
      try {
        this.queue?.free();
        this.world.free();
      } catch {
        /* already freed */
      }
      this.world = null;
      this.queue = null;
    }
    this.sphereBodies = [];
    this.sphereColliders = [];
    this.events.length = 0;
  }
}

