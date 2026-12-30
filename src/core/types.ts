export type MaterialId = 'brass' | 'steel' | 'glass' | 'ceramic' | 'rubber' | 'wood';

export type PartType =
  | 'emitter'
  | 'chime_bar'
  | 'glass_plate'
  | 'brass_rail'
  | 'helical_ramp'
  | 'pendulum_mallet'
  | 'bumper_drum'
  | 'pinwheel_gate'
  | 'funnel_vortex'
  | 'magnetic_well'
  | 'spring_trampoline'
  | 'absorber_sink';

export type MusicalScaleId =
  | 'pentatonic_major'
  | 'pentatonic_minor'
  | 'lydian'
  | 'dorian'
  | 'phrygian_dominant'
  | 'hirajoshi'
  | 'whole_tone'
  | 'chromatic';

export type CameraMode = 'orbit' | 'director_follow' | 'director_orbit' | 'top_down';
export type GizmoMode = 'translate' | 'rotate' | 'scale';
export type DelaySubdivision = '1/4' | '1/8d' | '1/8' | '1/16';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface Quat {
  x: number;
  y: number;
  z: number;
  w: number;
}

export interface AcousticMaterialSpec {
  id: MaterialId;
  label: string;
  descriptor: string;
  density: number;
  restitution: number;
  friction: number;
  modalRatios: number[];
  modalDecays: number[];
  modalGains: number[];
  brightnessHz: number;
  pbrColor: string;
  metalness: number;
  roughness: number;
  transmission?: number;
  signalColor: string;
}

export interface SculpturePart {
  id: string;
  type: PartType;
  label?: string;
  position: Vec3;
  rotation: Vec3;
  scale: Vec3;
  material: MaterialId;
  // Acoustic / pitch coupling
  scaleDegree: number;
  octaveOffset: number;
  gainDb: number;
  panOverride?: number;
  // Part-specific kinetic parameters
  emitterBpm?: number;
  emitterSubdivision?: 1 | 2 | 4 | 8;
  emitterSpeed?: number;
  emitterSpread?: number;
  emitterSphereRadius?: number;
  emitterSphereMat?: MaterialId;
  emitterActive?: boolean;
  railArcAngle?: number;
  railArcRadius?: number;
  helixTurns?: number;
  wellStrength?: number;
  wellRadius?: number;
  trampolineForce?: number;
  pendulumLength?: number;
  locked?: boolean;
}

export interface CollisionAudioEvent {
  partId: string;
  partType: PartType;
  materialA: MaterialId;
  materialB: MaterialId;
  worldPos: Vec3;
  normalImpulse: number;
  tangentSpeed: number;
  scaleDegree: number;
  octaveOffset: number;
  gainDb: number;
  timestampMs: number;
  panOverride?: number;
  /** World-space contact normal used by visual effects. */
  normal?: Vec3;
  /** Pool index of the sphere that caused the contact. */
  sphereIndex?: number;
  /** Set when a spring trampoline has already applied its boost. */
  boosted?: boolean;
}

export interface SculptureDocument {
  version: 1;
  name: string;
  bpm: number;
  rootMidi: number;
  scale: MusicalScaleId;
  gravityY: number;
  timeScale: number;
  reverbMix: number;
  reverbDecaySec: number;
  delayMix: number;
  delaySubdivision: DelaySubdivision;
  parts: SculpturePart[];
}

export interface EngineTelemetry {
  activeSpheres: number;
  maxSpheres: number;
  collisionsPerSec: number;
  activeVoices: number;
  peakImpulseNs: number;
  peakDbfs: number;
  physicsStepMs: number;
  fps: number;
  simTimeSec: number;
  isPlaying: boolean;
  isRecording: boolean;
}

export interface PresetDefinition {
  id: string;
  number: string;
  name: string;
  subtitle: string;
  description: string;
  key: string;
  build: () => SculptureDocument;
}

export interface CameraBasis {
  rightX: number;
  rightZ: number;
  camX: number;
  camZ: number;
  camY: number;
}

export interface PartCatalogEntry {
  type: PartType;
  label: string;
  code: string;
  description: string;
  group: 'LAUNCH' | 'RESONATOR' | 'KINETIC' | 'FIELD';
}

export interface NoteInfo {
  midi: number;
  name: string;
  frequency: number;
  degreeLabel: string;
}
