import { clamp, MATERIAL_IDS } from './Constants';
import { makePart } from './PartDefaults';
import { SCALE_IDS } from './MusicTheory';
import type {
  DelaySubdivision,
  MaterialId,
  MusicalScaleId,
  PartType,
  SculptureDocument,
  SculpturePart,
  Vec3,
} from './types';

const PART_TYPES: PartType[] = [
  'emitter',
  'chime_bar',
  'glass_plate',
  'brass_rail',
  'helical_ramp',
  'pendulum_mallet',
  'bumper_drum',
  'pinwheel_gate',
  'funnel_vortex',
  'magnetic_well',
  'spring_trampoline',
  'absorber_sink',
];
const PART_TYPE_SET = new Set<string>(PART_TYPES);
const MATERIAL_SET = new Set<string>(MATERIAL_IDS);
const SCALE_SET = new Set<string>(SCALE_IDS);
const DELAY_SUBDIVISIONS: DelaySubdivision[] = ['1/4', '1/8d', '1/8', '1/16'];

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function num(value: unknown, fallback: number, min: number, max: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? clamp(value, min, max) : fallback;
}

function str(value: unknown, fallback: string, maxLength = 48): string {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim().slice(0, maxLength) : fallback;
}

function vec(value: unknown, fallback: Vec3): Vec3 {
  if (!isRecord(value)) return { ...fallback };
  return {
    x: num(value.x, fallback.x, -48, 48),
    y: num(value.y, fallback.y, -48, 48),
    z: num(value.z, fallback.z, -48, 48),
  };
}

function materialOf(value: unknown, fallback: MaterialId): MaterialId {
  return typeof value === 'string' && MATERIAL_SET.has(value) ? (value as MaterialId) : fallback;
}

export function normalizePart(raw: unknown): SculpturePart | null {
  if (!isRecord(raw)) return null;
  const type = raw.type;
  if (typeof type !== 'string' || !PART_TYPE_SET.has(type)) return null;
  const partType = type as PartType;
  const base = makePart(partType);
  const id =
    typeof raw.id === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(raw.id) ? raw.id : base.id;
  const rotationRaw = isRecord(raw.rotation) ? raw.rotation : {};
  const rotation: Vec3 = {
    x: num(rotationRaw.x, base.rotation.x, -Math.PI * 4, Math.PI * 4),
    y: num(rotationRaw.y, base.rotation.y, -Math.PI * 4, Math.PI * 4),
    z: num(rotationRaw.z, base.rotation.z, -Math.PI * 4, Math.PI * 4),
  };
  const scale = vec(raw.scale, base.scale);
  const part: SculpturePart = {
    ...base,
    id,
    type: partType,
    label: str(raw.label, '', 48) || undefined,
    position: vec(raw.position, base.position),
    rotation,
    scale: {
      x: clamp(scale.x, 0.2, 5),
      y: clamp(scale.y, 0.2, 5),
      z: clamp(scale.z, 0.2, 5),
    },
    material: materialOf(raw.material, base.material),
    scaleDegree: Math.round(num(raw.scaleDegree, base.scaleDegree, -7, 14)),
    octaveOffset: Math.round(num(raw.octaveOffset, base.octaveOffset, -2, 2)),
    gainDb: num(raw.gainDb, base.gainDb, -24, 6),
  };
  if (typeof raw.panOverride === 'number' && Number.isFinite(raw.panOverride)) {
    part.panOverride = clamp(raw.panOverride, -1, 1);
  }
  if (typeof raw.locked === 'boolean') part.locked = raw.locked;

  if (partType === 'emitter') {
    part.emitterBpm = num(raw.emitterBpm, base.emitterBpm ?? 100, 20, 240);
    part.emitterSubdivision = ([1, 2, 4, 8] as const).includes(raw.emitterSubdivision as 1 | 2 | 4 | 8)
      ? (raw.emitterSubdivision as 1 | 2 | 4 | 8)
      : (base.emitterSubdivision ?? 2);
    part.emitterSpeed = num(raw.emitterSpeed, base.emitterSpeed ?? 2.4, 0.1, 9);
    part.emitterSpread = num(raw.emitterSpread, base.emitterSpread ?? 0.04, 0, 0.5);
    part.emitterSphereRadius = num(raw.emitterSphereRadius, base.emitterSphereRadius ?? 0.14, 0.1, 0.36);
    part.emitterSphereMat = materialOf(raw.emitterSphereMat, base.emitterSphereMat ?? 'steel');
    part.emitterActive = typeof raw.emitterActive === 'boolean' ? raw.emitterActive : true;
  }
  if (partType === 'brass_rail') {
    part.railArcAngle = num(raw.railArcAngle, base.railArcAngle ?? 0.55, -2.4, 2.4);
    part.railArcRadius = num(raw.railArcRadius, base.railArcRadius ?? 3.1, 1, 8);
  }
  if (partType === 'helical_ramp') {
    part.helixTurns = num(raw.helixTurns, base.helixTurns ?? 1.5, 0.5, 3);
  }
  if (partType === 'funnel_vortex') {
    part.helixTurns = num(raw.helixTurns, 1, 0.5, 3);
  }
  if (partType === 'magnetic_well') {
    part.wellStrength = num(raw.wellStrength, base.wellStrength ?? 2.2, -8, 8);
    part.wellRadius = num(raw.wellRadius, base.wellRadius ?? 3.4, 0.6, 10);
  }
  if (partType === 'spring_trampoline') {
    part.trampolineForce = num(raw.trampolineForce, base.trampolineForce ?? 8.2, 0, 20);
  }
  if (partType === 'pendulum_mallet') {
    part.pendulumLength = num(raw.pendulumLength, base.pendulumLength ?? 2.4, 0.5, 6);
  }
  return part;
}

export function normalizeDocument(raw: unknown): SculptureDocument | null {
  if (!isRecord(raw)) return null;
  const scale = typeof raw.scale === 'string' && SCALE_SET.has(raw.scale) ? (raw.scale as MusicalScaleId) : null;
  if (!scale) return null;
  const delaySubdivision = DELAY_SUBDIVISIONS.includes(raw.delaySubdivision as DelaySubdivision)
    ? (raw.delaySubdivision as DelaySubdivision)
    : '1/8d';
  const rawParts = Array.isArray(raw.parts) ? raw.parts.slice(0, 96) : [];
  const parts: SculpturePart[] = [];
  const seenIds = new Set<string>();
  for (const rawPart of rawParts) {
    const part = normalizePart(rawPart);
    if (!part) continue;
    if (seenIds.has(part.id)) part.id = `${part.id}-${parts.length}`;
    seenIds.add(part.id);
    parts.push(part);
  }
  return {
    version: 1,
    name: str(raw.name, 'Untitled Kinetic Sculpture', 72),
    bpm: num(raw.bpm, 100, 20, 240),
    rootMidi: Math.round(num(raw.rootMidi, 60, 36, 84)),
    scale,
    gravityY: num(raw.gravityY, -9.81, -20, -1.6),
    timeScale: num(raw.timeScale, 1, 0.1, 2),
    reverbMix: num(raw.reverbMix, 0.3, 0, 1),
    reverbDecaySec: num(raw.reverbDecaySec, 3.2, 0.5, 8),
    delayMix: num(raw.delayMix, 0.2, 0, 0.7),
    delaySubdivision,
    parts,
  };
}

function toBase64Url(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function fromBase64Url(encoded: string): string | null {
  try {
    const padded = encoded.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((encoded.length + 3) % 4);
    const binary = atob(padded);
    const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
    return new TextDecoder().decode(bytes);
  } catch {
    return null;
  }
}

/** Compact seed: URL-safe base64 of minified JSON. */
export function encodeSeed(doc: SculptureDocument): string {
  const compact: SculptureDocument = {
    ...doc,
    parts: doc.parts.map((part) => JSON.parse(JSON.stringify(part)) as SculpturePart),
  };
  return toBase64Url(JSON.stringify(compact));
}

export function decodeSeed(seed: string): SculptureDocument | null {
  const json = fromBase64Url(seed.trim());
  if (!json) return null;
  try {
    return normalizeDocument(JSON.parse(json) as unknown);
  } catch {
    return null;
  }
}

export function parseSeedFromHash(hash: string): SculptureDocument | null {
  const raw = hash.startsWith('#') ? hash.slice(1) : hash;
  const params = new URLSearchParams(raw);
  const seed = params.get('sculpture');
  return seed ? decodeSeed(seed) : null;
}

export function buildShareUrl(doc: SculptureDocument): string {
  const seed = encodeSeed(doc);
  const base = `${window.location.origin}${window.location.pathname}${window.location.search}`;
  return `${base}#sculpture=${seed}`;
}

export function serializeDocument(doc: SculptureDocument): string {
  return JSON.stringify(doc, null, 2);
}

export function downloadText(filename: string, text: string, mime = 'application/json'): void {
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export function slugifyName(name: string): string {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40) || 'sculpture'
  );
}

export function readDocumentFile(file: File): Promise<SculptureDocument | null> {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onerror = () => resolve(null);
    reader.onload = () => {
      try {
        resolve(normalizeDocument(JSON.parse(String(reader.result)) as unknown));
      } catch {
        resolve(null);
      }
    };
    reader.readAsText(file);
  });
}
