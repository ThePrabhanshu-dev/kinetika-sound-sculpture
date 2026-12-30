import type { MaterialId, PartType, SculpturePart, Vec3 } from './types';

let idCounter = 0;

export function createPartId(type: PartType): string {
  idCounter += 1;
  const random = Math.floor(Math.random() * 0xffff)
    .toString(36)
    .padStart(3, '0');
  return `${type.replace(/_/g, '-')}-${Date.now().toString(36)}-${idCounter.toString(36)}${random}`;
}

const BASE: Record<PartType, Partial<SculpturePart>> = {
  emitter: {
    material: 'brass',
    emitterBpm: 100,
    emitterSubdivision: 2,
    emitterSpeed: 2.4,
    emitterSpread: 0.04,
    emitterSphereRadius: 0.14,
    emitterSphereMat: 'steel',
    emitterActive: true,
    gainDb: -4,
  },
  chime_bar: { material: 'brass', gainDb: -2, scaleDegree: 0, octaveOffset: 0 },
  glass_plate: { material: 'glass', gainDb: -4, scaleDegree: 2, octaveOffset: 0 },
  brass_rail: { material: 'brass', gainDb: -7, scaleDegree: 3, railArcAngle: 0.55, railArcRadius: 3.1 },
  helical_ramp: { material: 'brass', gainDb: -7, helixTurns: 1.5, scaleDegree: 4 },
  pendulum_mallet: { material: 'brass', pendulumLength: 2.4, gainDb: -3, scaleDegree: 0 },
  bumper_drum: { material: 'rubber', gainDb: -2, scaleDegree: 0 },
  pinwheel_gate: { material: 'wood', gainDb: -2, scaleDegree: 4 },
  funnel_vortex: { material: 'brass', gainDb: -8, scaleDegree: 6 },
  magnetic_well: { material: 'steel', gainDb: 0, wellStrength: 2.2, wellRadius: 3.4, scaleDegree: 7 },
  spring_trampoline: { material: 'rubber', gainDb: -2, trampolineForce: 8.2, scaleDegree: 2 },
  absorber_sink: { material: 'steel', gainDb: 0, scaleDegree: 0 },
};

export function makePart(type: PartType, overrides: Partial<SculpturePart> = {}): SculpturePart {
  const base: SculpturePart = {
    id: overrides.id ?? createPartId(type),
    type,
    position: overrides.position ?? { x: 0, y: 3, z: 0 },
    rotation: overrides.rotation ?? { x: 0, y: 0, z: 0 },
    scale: overrides.scale ?? { x: 1, y: 1, z: 1 },
    material: overrides.material ?? 'brass',
    scaleDegree: overrides.scaleDegree ?? 0,
    octaveOffset: overrides.octaveOffset ?? 0,
    gainDb: overrides.gainDb ?? -2,
    ...BASE[type],
    ...overrides,
  };
  return base;
}

export function vec3(x: number, y: number, z: number): Vec3 {
  return { x, y, z };
}

export function uniformScale(value: number): Vec3 {
  return { x: value, y: value, z: value };
}

/** Sphere material to use for an emitter, with a safe fallback. */
export function emitterMaterial(part: SculpturePart): MaterialId {
  return part.emitterSphereMat ?? 'steel';
}
