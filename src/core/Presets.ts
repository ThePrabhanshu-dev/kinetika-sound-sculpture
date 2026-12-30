import type { MusicalScaleId, PresetDefinition, SculptureDocument, SculpturePart } from './types';
import { degreeToNote, rootName } from './MusicTheory';
import { makePart, uniformScale, vec3 } from './PartDefaults';

const PI = Math.PI;
const rad = (deg: number) => (deg * PI) / 180;

function makeDocument(
  name: string,
  rootMidi: number,
  scale: MusicalScaleId,
  parts: SculpturePart[],
  overrides: Partial<SculptureDocument> = {},
): SculptureDocument {
  return {
    version: 1,
    name,
    bpm: 100,
    rootMidi,
    scale,
    gravityY: -9.81,
    timeScale: 1,
    reverbMix: 0.3,
    reverbDecaySec: 3.2,
    delayMix: 0.2,
    delaySubdivision: '1/8d',
    parts,
    ...overrides,
  };
}

function chime(
  id: string,
  label: string,
  position: [number, number, number],
  rotation: [number, number, number],
  material: SculpturePart['material'],
  degree: number,
  overrides: Partial<SculpturePart> = {},
): SculpturePart {
  return makePart('chime_bar', {
    id,
    label,
    position: vec3(...position),
    rotation: { x: rotation[0], y: rotation[1], z: rotation[2] },
    material,
    scaleDegree: degree,
    ...overrides,
  });
}

function buildEquilibrium(): SculptureDocument {
  const root = 60;
  const scale: MusicalScaleId = 'pentatonic_major';
  const parts: SculpturePart[] = [];

  parts.push(
    makePart('helical_ramp', {
      id: 'eq-helix',
      label: 'Central helix · 1.5 turns',
      position: vec3(0, 5.6, 0),
      rotation: vec3(0, PI, 0),
      material: 'brass',
      helixTurns: 1.5,
      scaleDegree: 4,
      gainDb: -7,
    }),
    makePart('emitter', {
      id: 'eq-emitter-a',
      label: 'Steel launcher A',
      position: vec3(-1.35, 7.56, 0.72),
      rotation: vec3(-0.12, PI, 0),
      material: 'brass',
      emitterBpm: 88,
      emitterSubdivision: 1,
      emitterSpeed: 0.95,
      emitterSpread: 0.01,
      emitterSphereRadius: 0.14,
      emitterSphereMat: 'steel',
      gainDb: -5,
    }),
    makePart('emitter', {
      id: 'eq-emitter-b',
      label: 'Brass launcher B',
      position: vec3(-1.35, 7.84, 0.98),
      rotation: vec3(-0.12, PI, 0),
      material: 'brass',
      emitterBpm: 88,
      emitterSubdivision: 1,
      emitterSpeed: 1.12,
      emitterSpread: 0.01,
      emitterSphereRadius: 0.14,
      emitterSphereMat: 'brass',
      gainDb: -5,
    }),
    makePart('glass_plate', {
      id: 'eq-glass',
      label: 'Resonant wing · glass',
      position: vec3(2.95, 3.1, 2.3),
      rotation: vec3(0.12, -0.4, 0.2),
      scale: vec3(0.7, 1, 0.95),
      material: 'glass',
      scaleDegree: 2,
      gainDb: -3,
    }),
  );

  // Nine-bar tuned ladder begins directly beneath the helix exit. Higher bars
  // sit at the top and are visibly shorter; wide bar tops catch the stream.
  for (let i = 0; i < 9; i += 1) {
    const degree = 8 - i;
    const note = degreeToNote(root, scale, degree, 0);
    const material: SculpturePart['material'] = i === 8 ? 'ceramic' : i % 3 === 1 ? 'glass' : 'brass';
    parts.push(
      chime(
        `eq-bar-${i}`,
        `Bar ${String(i + 1).padStart(2, '0')} · ${note.name}`,
        [1.35, 3.62 - i * 0.3, 0.85 + i * 0.6],
        [0.32, 0, 0],
        material,
        degree,
        {
          scale: vec3(1.7, 1, 1),
          gainDb: i === 8 ? -1.5 : -2.5,
          label: `Bar ${String(i + 1).padStart(2, '0')} · ${note.name}`,
        },
      ),
    );
  }

  parts.push(
    makePart('bumper_drum', {
      id: 'eq-drum-main',
      label: 'Membrane drum · low E',
      position: vec3(1.35, 0.18, 7.2),
      scale: vec3(0.95, 1, 0.95),
      material: 'rubber',
      scaleDegree: 2,
      gainDb: -1.5,
    }),
    makePart('bumper_drum', {
      id: 'eq-drum-left',
      label: 'Membrane drum · low C',
      position: vec3(0.15, 0.17, 7.5),
      scale: vec3(0.86, 0.94, 0.86),
      material: 'rubber',
      scaleDegree: 0,
      gainDb: -2.5,
    }),
    makePart('bumper_drum', {
      id: 'eq-drum-right',
      label: 'Membrane drum · octave',
      position: vec3(2.55, 0.16, 7.5),
      scale: vec3(0.8, 0.88, 0.8),
      material: 'rubber',
      scaleDegree: 4,
      octaveOffset: 1,
      gainDb: -2.5,
    }),
    makePart('magnetic_well', {
      id: 'eq-well',
      label: 'Return field',
      position: vec3(1.35, 1.0, 8.05),
      rotation: vec3(PI / 2, 0, 0),
      scale: uniformScale(0.68),
      material: 'steel',
      wellStrength: 1.3,
      wellRadius: 2.6,
      gainDb: 0,
    }),
    makePart('absorber_sink', {
      id: 'eq-sink',
      label: 'Silent collector',
      position: vec3(1.35, 0.34, 8.75),
      scale: vec3(2.0, 1, 1.5),
      material: 'steel',
    }),
  );

  return makeDocument('Equilibrium No. 01 — Brass Harmonic Cascade', root, scale, parts, {
    bpm: 88,
    reverbMix: 0.34,
    reverbDecaySec: 3.4,
    delayMix: 0.22,
    delaySubdivision: '1/8d',
  });
}

function buildPendulumPolyrhythm(): SculptureDocument {
  const root = 60;
  const scale: MusicalScaleId = 'lydian';
  const parts: SculpturePart[] = [];
  const pivots = [-4.3, 0, 4.3];
  const lengths = [2.65, 3.15, 3.75];
  const degrees = [
    [-2, 1, 4],
    [0, 3, 6],
    [2, 4, 7],
  ];
  const amp = 0.36;

  pivots.forEach((px, pIndex) => {
    const length = lengths[pIndex] ?? 3;
    const pivotY = 9.15;
    parts.push(
      makePart('pendulum_mallet', {
        id: `pp-pendulum-${pIndex}`,
        label: ['Low compound pendulum', 'Mid compound pendulum', 'High compound pendulum'][pIndex] ?? 'Pendulum',
        position: vec3(px, pivotY, 0),
        rotation: vec3(0, 0, 0),
        material: pIndex === 1 ? 'steel' : 'brass',
        pendulumLength: length,
        gainDb: -3,
      }),
    );

    const ampX = length * Math.sin(amp);
    const bottomY = pivotY - length * Math.cos(amp);
    const centerY = pivotY - length;
    const offsets = [-ampX, 0, ampX];
    offsets.forEach((dx, sideIndex) => {
      const degree = degrees[pIndex]?.[sideIndex] ?? 0;
      const note = degreeToNote(root, scale, degree, 0);
      const y = (sideIndex === 1 ? centerY : bottomY) - 0.24 - 0.055;
      const barScale = vec3(0.82, 0.95, 0.84);
      parts.push(
        chime(
          `pp-chime-${pIndex}-${sideIndex}`,
          `${note.name} · ceramic chime`,
          [px + dx, y, 0],
          [0, PI / 2, 0],
          pIndex === 2 ? 'glass' : 'ceramic',
          degree,
          { scale: barScale, gainDb: -1.5, octaveOffset: sideIndex === 2 ? 0 : 0 },
        ),
      );
    });
  });

  // Low wood tone blocks catch energy that falls away from the pendulum arcs.
  parts.push(
    chime('pp-tone-a', 'Rosewood tone block · root', [-1.9, 2.65, 0.2], [0.2, PI / 2, 0], 'wood', -5, {
      scale: vec3(1.2, 1.2, 1.3),
      gainDb: 0,
    }),
    chime('pp-tone-b', 'Rosewood tone block · fifth', [1.9, 2.65, 0.2], [0.2, PI / 2, 0], 'wood', -2, {
      scale: vec3(1.2, 1.2, 1.3),
      gainDb: 0,
    }),
    makePart('absorber_sink', {
      id: 'pp-sink',
      label: 'Silent floor collector',
      position: vec3(0, 0.34, 2.4),
      scale: vec3(4.2, 1, 1),
      material: 'steel',
    }),
  );

  return makeDocument('Pendulum Polyrhythm — Lydian Phasing', root, scale, parts, {
    bpm: 84,
    reverbMix: 0.38,
    reverbDecaySec: 3.8,
    delayMix: 0.26,
    delaySubdivision: '1/4',
  });
}

function buildGlassGarden(): SculptureDocument {
  const root = 62;
  const scale: MusicalScaleId = 'hirajoshi';
  const plates: Array<{
    id: string;
    label: string;
    pos: [number, number, number];
    rot: [number, number, number];
    scale: [number, number, number];
    degree: number;
    gain: number;
  }> = [
    { id: 'gg-plate-0', label: 'Crown slab', pos: [0, 6.9, -0.2], rot: [0.13, 0.1, 0.09], scale: [1.25, 1, 1.05], degree: 5, gain: -2 },
    { id: 'gg-plate-1', label: 'West slab', pos: [-2.5, 5.4, 1.1], rot: [0.2, -0.25, -0.16], scale: [1.05, 1, 1], degree: 4, gain: -3 },
    { id: 'gg-plate-2', label: 'East slab', pos: [2.55, 5.0, 0.7], rot: [0.18, 0.3, 0.17], scale: [1.15, 1, 1.1], degree: 2, gain: -3 },
    { id: 'gg-plate-3', label: 'Middle slab', pos: [-0.8, 3.35, 2.2], rot: [0.25, 0.5, 0.12], scale: [1.1, 1, 1.05], degree: 1, gain: -3 },
    { id: 'gg-plate-4', label: 'Low slab', pos: [1.3, 1.8, 2.7], rot: [0.16, -0.4, -0.1], scale: [1.3, 1, 1.15], degree: 0, gain: -2 },
  ];
  const parts: SculpturePart[] = plates.map((p) =>
    makePart('glass_plate', {
      id: p.id,
      label: p.label,
      position: vec3(...p.pos),
      rotation: vec3(...p.rot),
      scale: vec3(...p.scale),
      material: 'glass',
      scaleDegree: p.degree,
      gainDb: p.gain,
      octaveOffset: 0,
    }),
  );

  parts.push(
    makePart('emitter', {
      id: 'gg-emitter-a',
      label: 'West glass dropper',
      position: vec3(-5.1, 8.9, -0.1),
      rotation: vec3(rad(18), rad(58), 0),
      material: 'steel',
      emitterBpm: 76,
      emitterSubdivision: 1,
      emitterSpeed: 2.0,
      emitterSpread: 0.03,
      emitterSphereRadius: 0.17,
      emitterSphereMat: 'glass',
      gainDb: -4,
    }),
    makePart('emitter', {
      id: 'gg-emitter-b',
      label: 'East steel dropper',
      position: vec3(5.0, 8.8, 0.4),
      rotation: vec3(rad(20), rad(-66), 0),
      material: 'brass',
      emitterBpm: 76,
      emitterSubdivision: 2,
      emitterSpeed: 1.9,
      emitterSpread: 0.035,
      emitterSphereRadius: 0.15,
      emitterSphereMat: 'steel',
      gainDb: -4,
    }),
    makePart('emitter', {
      id: 'gg-emitter-c',
      label: 'High crown dropper',
      position: vec3(-0.4, 9.4, -1.2),
      rotation: vec3(rad(10), rad(-4), 0),
      material: 'brass',
      emitterBpm: 76,
      emitterSubdivision: 2,
      emitterSpeed: 1.5,
      emitterSpread: 0.03,
      emitterSphereRadius: 0.14,
      emitterSphereMat: 'glass',
      gainDb: -4,
    }),
    makePart('magnetic_well', {
      id: 'gg-well-a',
      label: 'Lift field · west',
      position: vec3(-2.2, 4.1, 0.7),
      rotation: vec3(PI / 2, 0, 0),
      scale: uniformScale(0.8),
      material: 'steel',
      wellStrength: 0.9,
      wellRadius: 3.8,
      gainDb: 0,
    }),
    makePart('magnetic_well', {
      id: 'gg-well-b',
      label: 'Lift field · east',
      position: vec3(2.2, 3.7, 0.8),
      rotation: vec3(PI / 2, 0, 0),
      scale: uniformScale(0.8),
      material: 'steel',
      wellStrength: -0.7,
      wellRadius: 3.4,
      gainDb: 0,
    }),
    makePart('bumper_drum', {
      id: 'gg-drum',
      label: 'Low membrane · root',
      position: vec3(0.3, 0.18, 3.9),
      scale: uniformScale(1.05),
      material: 'rubber',
      scaleDegree: 0,
      octaveOffset: -1,
      gainDb: -1,
    }),
    makePart('absorber_sink', {
      id: 'gg-sink',
      label: 'Silent collector',
      position: vec3(0.2, 0.33, 4.9),
      scale: vec3(2.4, 1, 0.8),
      material: 'steel',
    }),
  );

  return makeDocument('Borosilicate Glass Garden — Hirajoshi', root, scale, parts, {
    bpm: 76,
    timeScale: 0.65,
    gravityY: -7.2,
    reverbMix: 0.56,
    reverbDecaySec: 6.4,
    delayMix: 0.38,
    delaySubdivision: '1/4',
  });
}

function buildClockwork(): SculptureDocument {
  const root = 62;
  const scale: MusicalScaleId = 'dorian';
  const parts: SculpturePart[] = [
    makePart('emitter', {
      id: 'cw-emitter',
      label: 'Tower drop · sixteenths',
      position: vec3(0, 10.05, 0),
      rotation: vec3(PI / 2, 0, 0),
      material: 'steel',
      emitterBpm: 108,
      emitterSubdivision: 4,
      emitterSpeed: 0.9,
      emitterSpread: 0.015,
      emitterSphereRadius: 0.13,
      emitterSphereMat: 'steel',
      gainDb: -5,
    }),
    makePart('pinwheel_gate', {
      id: 'cw-gate-1',
      label: 'Escapement · steel upper',
      position: vec3(-0.42, 7.9, 0),
      material: 'steel',
      scale: vec3(1.02, 1.02, 1),
      scaleDegree: 4,
      gainDb: -2,
    }),
    makePart('funnel_vortex', {
      id: 'cw-funnel-1',
      label: 'Return funnel · upper',
      position: vec3(-0.42, 5.7, 0),
      scale: vec3(0.92, 0.8, 0.92),
      material: 'brass',
      scaleDegree: 7,
      gainDb: -9,
    }),
    makePart('pinwheel_gate', {
      id: 'cw-gate-2',
      label: 'Escapement · rosewood middle',
      position: vec3(0.08, 4.42, 0),
      material: 'wood',
      scale: vec3(0.93, 0.93, 1),
      scaleDegree: 1,
      gainDb: -1,
    }),
    makePart('funnel_vortex', {
      id: 'cw-funnel-2',
      label: 'Return funnel · middle',
      position: vec3(0.08, 3.05, 0),
      scale: vec3(0.84, 0.7, 0.84),
      material: 'brass',
      scaleDegree: 5,
      gainDb: -9,
    }),
    makePart('pinwheel_gate', {
      id: 'cw-gate-3',
      label: 'Escapement · steel lower',
      position: vec3(-0.3, 2.03, 0),
      material: 'steel',
      scale: vec3(0.82, 0.82, 1),
      scaleDegree: 3,
      gainDb: -2,
    }),
    makePart('funnel_vortex', {
      id: 'cw-funnel-3',
      label: 'Return funnel · lower',
      position: vec3(-0.3, 0.92, 0),
      scale: vec3(0.72, 0.62, 0.72),
      material: 'brass',
      scaleDegree: 2,
      gainDb: -9,
    }),
    makePart('bumper_drum', {
      id: 'cw-drum',
      label: 'Final membrane drum',
      position: vec3(-0.3, 0.16, 0),
      scale: vec3(0.7, 0.88, 0.7),
      material: 'rubber',
      scaleDegree: 0,
      gainDb: -1,
    }),
  ];

  // Interlocking woodblock rows just below the upper gates.
  const rowA = [0, 2, 3, 5];
  rowA.forEach((degree, i) => {
    const note = degreeToNote(root, scale, degree, 1);
    parts.push(
      chime(
        `cw-block-a-${i}`,
        `Woodblock ${note.name}`,
        [-1.95 + i * 0.7, 6.62, 0.55],
        [0.06, PI / 2, 0],
        'wood',
        degree,
        { scale: vec3(0.72, 1.2, 0.7), octaveOffset: 1, gainDb: -1 },
      ),
    );
  });

  const rowB = [4, 3, 1, 0];
  rowB.forEach((degree, i) => {
    const note = degreeToNote(root, scale, degree, 1);
    parts.push(
      chime(
        `cw-chime-b-${i}`,
        `Steel chime ${note.name}`,
        [-1.6 + i * 0.68, 3.95, -0.65],
        [0.06, PI / 2, 0],
        'steel',
        degree,
        { scale: vec3(0.62, 0.9, 0.62), octaveOffset: 1, gainDb: -2 },
      ),
    );
  });

  const rowC = [0, 1, 2, 4];
  rowC.forEach((degree, i) => {
    const note = degreeToNote(root, scale, degree, 1);
    parts.push(
      chime(
        `cw-chime-c-${i}`,
        `Steel chime ${note.name}`,
        [-1.45 + i * 0.64, 1.52, 0.65],
        [0.06, PI / 2, 0],
        i % 2 === 0 ? 'steel' : 'ceramic',
        degree,
        { scale: vec3(0.58, 0.85, 0.58), octaveOffset: 1, gainDb: -2 },
      ),
    );
  });

  parts.push(
    makePart('absorber_sink', {
      id: 'cw-sink',
      label: 'Silent collector',
      position: vec3(-0.3, 0.24, 1.65),
      scale: vec3(1.9, 0.7, 0.8),
      material: 'steel',
    }),
  );

  return makeDocument('Clockwork Escapement — Dorian', root, scale, parts, {
    bpm: 108,
    gravityY: -10.2,
    reverbMix: 0.24,
    reverbDecaySec: 2.4,
    delayMix: 0.2,
    delaySubdivision: '1/8d',
  });
}

function buildOrbitingFunnel(): SculptureDocument {
  const root = 64;
  const scale: MusicalScaleId = 'pentatonic_minor';
  const parts: SculpturePart[] = [
    makePart('funnel_vortex', {
      id: 'of-funnel-left',
      label: 'Orbit funnel · west',
      position: vec3(-2.9, 6.35, 0),
      scale: vec3(1.28, 1.05, 1.28),
      material: 'brass',
      scaleDegree: 0,
      gainDb: -8,
    }),
    makePart('funnel_vortex', {
      id: 'of-funnel-right',
      label: 'Orbit funnel · east',
      position: vec3(2.9, 6.35, 0),
      scale: vec3(1.28, 1.05, 1.28),
      material: 'steel',
      scaleDegree: 4,
      gainDb: -8,
    }),
    makePart('emitter', {
      id: 'of-emitter-left',
      label: 'West funnel feed',
      position: vec3(-3.75, 8.72, 0.05),
      rotation: vec3(rad(24), rad(33), 0),
      material: 'brass',
      emitterBpm: 92,
      emitterSubdivision: 2,
      emitterSpeed: 1.45,
      emitterSpread: 0.04,
      emitterSphereRadius: 0.14,
      emitterSphereMat: 'steel',
      gainDb: -4,
    }),
    makePart('emitter', {
      id: 'of-emitter-right',
      label: 'East funnel feed',
      position: vec3(3.75, 8.66, 0.05),
      rotation: vec3(rad(24), rad(-33), 0),
      material: 'brass',
      emitterBpm: 92,
      emitterSubdivision: 2,
      emitterSpeed: 1.4,
      emitterSpread: 0.04,
      emitterSphereRadius: 0.14,
      emitterSphereMat: 'steel',
      gainDb: -4,
    }),
    makePart('spring_trampoline', {
      id: 'of-tramp-left',
      label: 'Inbound trampoline · west',
      position: vec3(-2.75, 1.95, 0),
      rotation: vec3(0, 0, -0.52),
      scale: vec3(1.05, 1, 1.05),
      material: 'rubber',
      trampolineForce: 8.8,
      scaleDegree: 1,
      gainDb: -2,
    }),
    makePart('spring_trampoline', {
      id: 'of-tramp-right',
      label: 'Inbound trampoline · east',
      position: vec3(2.75, 1.95, 0),
      rotation: vec3(0, 0, 0.52),
      scale: vec3(1.05, 1, 1.05),
      material: 'rubber',
      trampolineForce: 8.8,
      scaleDegree: 1,
      gainDb: -2,
    }),
    makePart('magnetic_well', {
      id: 'of-well',
      label: 'Centre lens field',
      position: vec3(0, 4.15, 0),
      rotation: vec3(PI / 2, 0, 0),
      scale: uniformScale(0.9),
      material: 'brass',
      wellStrength: 2.4,
      wellRadius: 4.2,
      gainDb: 0,
    }),
    makePart('absorber_sink', {
      id: 'of-sink-left',
      label: 'Silent return · west',
      position: vec3(-2.9, 0.34, 2.1),
      scale: vec3(1.75, 0.8, 1),
      material: 'steel',
    }),
    makePart('absorber_sink', {
      id: 'of-sink-right',
      label: 'Silent return · east',
      position: vec3(2.9, 0.34, 2.1),
      scale: vec3(1.75, 0.8, 1),
      material: 'steel',
    }),
  ];

  // High-register tuned ladder arranged across the centre, one octave above root.
  for (let i = 0; i < 9; i += 1) {
    const degree = i;
    const note = degreeToNote(root, scale, degree, 1);
    parts.push(
      chime(
        `of-chime-${i}`,
        `High chime ${note.name}`,
        [-2.45 + i * 0.61, 5.0 + (i % 2 === 0 ? 0.4 : 0.0), -0.95 + Math.abs(4 - i) * 0.14],
        [0.08, 0, i % 2 === 0 ? 0.08 : -0.08],
        i % 3 === 0 ? 'glass' : i % 3 === 1 ? 'steel' : 'ceramic',
        degree,
        { octaveOffset: 1, gainDb: -2, scale: vec3(0.72, 0.82, 0.72) },
      ),
    );
  }

  return makeDocument('Orbiting Funnel — Pentatonic Minor', root, scale, parts, {
    bpm: 92,
    gravityY: -9.4,
    reverbMix: 0.4,
    reverbDecaySec: 4.1,
    delayMix: 0.3,
    delaySubdivision: '1/8',
  });
}

function buildBlankStudio(): SculptureDocument {
  const root = 60;
  const scale: MusicalScaleId = 'pentatonic_major';
  const note = degreeToNote(root, scale, 0, 0);
  return makeDocument(
    'Blank Studio Stage',
    root,
    scale,
    [
      makePart('emitter', {
        id: 'blank-emitter',
        label: 'Starter emitter',
        position: vec3(0, 7.3, 0.1),
        rotation: vec3(1.05, 0, 0),
        material: 'brass',
        emitterBpm: 100,
        emitterSubdivision: 2,
        emitterSpeed: 2.8,
        emitterSpread: 0.015,
        emitterSphereRadius: 0.14,
        emitterSphereMat: 'steel',
        gainDb: -4,
      }),
      chime('blank-chime', `Starter bar · ${note.name}`, [0, 2.2, 1.42], [0.18, 0, 0], 'brass', 0),
    ],
    {
      bpm: 100,
      reverbMix: 0.25,
      reverbDecaySec: 2.8,
      delayMix: 0.16,
      delaySubdivision: '1/8d',
    },
  );
}

export const PRESETS: PresetDefinition[] = [
  {
    id: 'equilibrium',
    number: '01',
    name: 'Equilibrium No. 01',
    subtitle: 'Brass Harmonic Cascade',
    description: 'Twin phased launchers, one brass helix and a nine-bar Pentatonic Major ladder falling into rubber membranes.',
    key: 'C · PENTATONIC MAJOR',
    build: buildEquilibrium,
  },
  {
    id: 'pendulum',
    number: '02',
    name: 'Pendulum Polyrhythm',
    subtitle: 'Lydian Phasing',
    description: 'Three compound pendulums of unequal length phase against suspended ceramic and glass chimes.',
    key: 'C · LYDIAN',
    build: buildPendulumPolyrhythm,
  },
  {
    id: 'glass',
    number: '03',
    name: 'Borosilicate Glass Garden',
    subtitle: 'Hirajoshi Slow Field',
    description: 'A floating array of frosted slabs, lift fields and a low membrane under 0.65× gravity-time.',
    key: 'D · HIRAJOSHI',
    build: buildGlassGarden,
  },
  {
    id: 'clockwork',
    number: '04',
    name: 'Clockwork Escapement',
    subtitle: 'Dorian Tower',
    description: 'Three free-spinning pinwheel gates divide a sixteenth-note sphere stream into woodblock and steel figures.',
    key: 'D · DORIAN',
    build: buildClockwork,
  },
  {
    id: 'orbiting',
    number: '05',
    name: 'Orbiting Funnel',
    subtitle: 'Pentatonic Minor',
    description: 'Twin conical funnels orbit steel spheres before two angled trampolines fire them across a high chime ladder.',
    key: 'E · PENTATONIC MINOR',
    build: buildOrbitingFunnel,
  },
  {
    id: 'blank',
    number: '06',
    name: 'Blank Studio Stage',
    subtitle: 'Empty Gallery',
    description: 'One emitter, one tuned bar, a clear floor grid and the full builder at your disposal.',
    key: 'C · PENTATONIC MAJOR',
    build: buildBlankStudio,
  },
];

export const DEFAULT_PRESET_ID = 'equilibrium';

export function getPreset(id: string): PresetDefinition {
  return PRESETS.find((preset) => preset.id === id) ?? PRESETS[0]!;
}

export function presetKeyLabel(rootMidi: number, scale: MusicalScaleId): string {
  const key = rootName(rootMidi);
  const label = scale.replace(/_/g, ' ').toUpperCase();
  return `${key} · ${label}`;
}

export const DEFAULT_DOCUMENT: SculptureDocument = PRESETS[0]!.build();
