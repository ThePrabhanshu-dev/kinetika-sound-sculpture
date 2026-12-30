import type { AcousticMaterialSpec, MaterialId, PartCatalogEntry, PartType } from './types';

export const FIXED_DT = 1 / 120;
export const MAX_SUBSTEPS = 6;
export const MAX_FRAME_DT = 0.05;
export const DEFAULT_MAX_SPHERES = 120;
export const MIN_SPHERES = 30;
export const MAX_SPHERES = 240;
export const MAX_VOICES = 36;
export const CONTACT_FORCE_THRESHOLD = 0.08;
export const REFRACTORY_MS = 38;
export const DEFAULT_SPHERE_RADIUS = 0.14;
/** Converts real material densities into playable proxy body densities (kg/m³). */
export const BODY_DENSITY_SCALE = 0.003;
export const FLOOR_Y = 0;
export const CULL_Y = -28;
export const CULL_RADIUS = 45;
export const MAX_HISTORY = 50;

export const MATERIAL_IDS: MaterialId[] = ['brass', 'steel', 'glass', 'ceramic', 'rubber', 'wood'];

export const MATERIALS: Record<MaterialId, AcousticMaterialSpec> = {
  brass: {
    id: 'brass',
    label: 'Brass',
    descriptor: 'Tubular bell / drawn bar',
    density: 8500,
    restitution: 0.74,
    friction: 0.16,
    modalRatios: [1.0, 2.0, 2.756, 3.98, 5.404],
    modalDecays: [2.8, 1.9, 1.2, 0.7, 0.4],
    modalGains: [1.0, 0.45, 0.32, 0.18, 0.1],
    brightnessHz: 4800,
    pbrColor: '#D4A95B',
    metalness: 0.94,
    roughness: 0.24,
    signalColor: '#D4A95B',
  },
  steel: {
    id: 'steel',
    label: 'Steel',
    descriptor: 'Precision glockenspiel / tuning bar',
    density: 7850,
    restitution: 0.82,
    friction: 0.12,
    modalRatios: [1.0, 2.756, 5.404, 8.933],
    modalDecays: [3.2, 1.6, 0.8, 0.35],
    modalGains: [1.0, 0.28, 0.14, 0.08],
    brightnessHz: 7600,
    pbrColor: '#B8BFC7',
    metalness: 0.96,
    roughness: 0.16,
    signalColor: '#9EA6B0',
  },
  glass: {
    id: 'glass',
    label: 'Glass',
    descriptor: 'Borosilicate harmonic slab',
    density: 2230,
    restitution: 0.68,
    friction: 0.08,
    modalRatios: [1.0, 1.5, 2.0, 2.985, 4.12],
    modalDecays: [4.2, 3.1, 2.2, 1.4, 0.8],
    modalGains: [1.0, 0.35, 0.42, 0.2, 0.11],
    brightnessHz: 6200,
    pbrColor: '#C7E8F3',
    metalness: 0.04,
    roughness: 0.08,
    transmission: 0.82,
    signalColor: '#9CD0E6',
  },
  ceramic: {
    id: 'ceramic',
    label: 'Ceramic',
    descriptor: 'Bone porcelain chime',
    density: 2400,
    restitution: 0.78,
    friction: 0.18,
    modalRatios: [1.0, 2.13, 3.44, 4.91],
    modalDecays: [1.6, 0.9, 0.45, 0.22],
    modalGains: [1.0, 0.4, 0.2, 0.1],
    brightnessHz: 5400,
    pbrColor: '#EAE5DC',
    metalness: 0.06,
    roughness: 0.32,
    signalColor: '#E6E1D6',
  },
  rubber: {
    id: 'rubber',
    label: 'Rubber',
    descriptor: 'Tuned drumhead / membrane bumper',
    density: 1100,
    restitution: 0.92,
    friction: 0.72,
    modalRatios: [1.0, 1.593, 2.136, 2.296, 2.917],
    modalDecays: [0.42, 0.26, 0.18, 0.12, 0.09],
    modalGains: [1.0, 0.42, 0.22, 0.14, 0.08],
    brightnessHz: 1100,
    pbrColor: '#383431',
    metalness: 0.04,
    roughness: 0.82,
    signalColor: '#8A817A',
  },
  wood: {
    id: 'wood',
    label: 'Rosewood',
    descriptor: 'Marimba tone block',
    density: 780,
    restitution: 0.48,
    friction: 0.36,
    modalRatios: [1.0, 3.98, 9.2],
    modalDecays: [0.65, 0.24, 0.08],
    modalGains: [1.0, 0.26, 0.07],
    brightnessHz: 2400,
    pbrColor: '#5D4031',
    metalness: 0.02,
    roughness: 0.62,
    signalColor: '#A9785F',
  },
};

export const ACCENT = '#E04A2A';
export const SIGNAL_BRASS = '#D4A95B';
export const SIGNAL_GLASS = '#9CD0E6';
export const SIGNAL_LIVE = '#6FA37F';

export const PART_CATALOG: PartCatalogEntry[] = [
  { type: 'emitter', label: 'Emitter', code: 'EM', group: 'LAUNCH', description: 'Periodic launcher. BPM, subdivision, velocity and sphere material.' },
  { type: 'chime_bar', label: 'Chime bar', code: 'CB', group: 'RESONATOR', description: 'Tuned acoustic bar. Length is coupled to its quantised pitch.' },
  { type: 'glass_plate', label: 'Glass plate', code: 'GP', group: 'RESONATOR', description: 'Wide borosilicate slab with a long, airy modal ring.' },
  { type: 'brass_rail', label: 'Brass rail', code: 'BR', group: 'KINETIC', description: 'Dual-rail track with arc bend. Spheres roll and sing along it.' },
  { type: 'helical_ramp', label: 'Helical ramp', code: 'HR', group: 'KINETIC', description: 'Parametric spiral chute for a sustained descending cascade.' },
  { type: 'pendulum_mallet', label: 'Pendulum', code: 'PM', group: 'KINETIC', description: 'Compound hinge pendulum that strikes nearby chimes.' },
  { type: 'bumper_drum', label: 'Bumper drum', code: 'BD', group: 'RESONATOR', description: 'High-restitution membrane cylinder. Bright bounce, round tone.' },
  { type: 'pinwheel_gate', label: 'Pinwheel', code: 'PG', group: 'KINETIC', description: 'Free-spinning four-blade gate. Divides a stream into rhythm.' },
  { type: 'funnel_vortex', label: 'Funnel vortex', code: 'FV', group: 'KINETIC', description: 'Conical bowl that captures spheres and drains them at centre.' },
  { type: 'magnetic_well', label: 'Magnetic well', code: 'MW', group: 'FIELD', description: 'Inverse-square attractor or repulsor field node.' },
  { type: 'spring_trampoline', label: 'Trampoline', code: 'ST', group: 'KINETIC', description: 'Elastic launcher that adds a directional impulse on contact.' },
  { type: 'absorber_sink', label: 'Absorber sink', code: 'AS', group: 'FIELD', description: 'Silent recycling collector. Returns spheres to the pool.' },
];

export const PART_LABEL: Record<PartType, string> = {
  emitter: 'Emitter',
  chime_bar: 'Chime bar',
  glass_plate: 'Glass plate',
  brass_rail: 'Brass rail',
  helical_ramp: 'Helical ramp',
  pendulum_mallet: 'Pendulum mallet',
  bumper_drum: 'Bumper drum',
  pinwheel_gate: 'Pinwheel gate',
  funnel_vortex: 'Funnel vortex',
  magnetic_well: 'Magnetic well',
  spring_trampoline: 'Spring trampoline',
  absorber_sink: 'Absorber sink',
};

/** Seconds per repeating emitter hit for subdivision 1 (quarter), 2 (eighth), 4 (sixteenth), 8 (thirty-second). */
export function emitterPeriod(bpm: number, subdivision: number): number {
  return 60 / Math.max(20, Math.min(240, bpm)) / Math.max(1, subdivision);
}

export function dbToLinear(db: number): number {
  return Math.pow(10, db / 20);
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
