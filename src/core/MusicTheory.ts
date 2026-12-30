import { clamp } from './Constants';
import type { MusicalScaleId, NoteInfo } from './types';

export interface ScaleDefinition {
  id: MusicalScaleId;
  label: string;
  short: string;
  intervals: number[];
  character: string;
}

export const SCALES: Record<MusicalScaleId, ScaleDefinition> = {
  pentatonic_major: {
    id: 'pentatonic_major',
    label: 'Pentatonic Major',
    short: 'PENT MAJ',
    intervals: [0, 2, 4, 7, 9],
    character: 'Open, bell-like, no semitone friction.',
  },
  pentatonic_minor: {
    id: 'pentatonic_minor',
    label: 'Pentatonic Minor',
    short: 'PENT MIN',
    intervals: [0, 3, 5, 7, 10],
    character: 'Hollow and architectural.',
  },
  lydian: {
    id: 'lydian',
    label: 'Lydian',
    short: 'LYDIAN',
    intervals: [0, 2, 4, 6, 7, 9, 11],
    character: 'Luminous raised fourth.',
  },
  dorian: {
    id: 'dorian',
    label: 'Dorian',
    short: 'DORIAN',
    intervals: [0, 2, 3, 5, 7, 9, 10],
    character: 'Clockwork minor with a natural sixth.',
  },
  phrygian_dominant: {
    id: 'phrygian_dominant',
    label: 'Phrygian Dominant',
    short: 'PHRYG DOM',
    intervals: [0, 1, 4, 5, 7, 8, 10],
    character: 'Taut, metallic, Spanish-tinged.',
  },
  hirajoshi: {
    id: 'hirajoshi',
    label: 'Hirajoshi',
    short: 'HIRAJOSHI',
    intervals: [0, 2, 3, 7, 8],
    character: 'Restrained koto colour for glass.',
  },
  whole_tone: {
    id: 'whole_tone',
    label: 'Whole Tone',
    short: 'WHOLE',
    intervals: [0, 2, 4, 6, 8, 10],
    character: 'Symmetric, floating, unresolved.',
  },
  chromatic: {
    id: 'chromatic',
    label: 'Chromatic',
    short: 'CHROM',
    intervals: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
    character: 'All twelve semitones, unrestricted.',
  },
};

export const SCALE_IDS = Object.keys(SCALES) as MusicalScaleId[];

const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

export function midiToFrequency(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

export function midiToName(midi: number): string {
  const rounded = Math.round(midi);
  const octave = Math.floor(rounded / 12) - 1;
  return `${NOTE_NAMES[((rounded % 12) + 12) % 12] ?? 'C'}${octave}`;
}

export function rootName(rootMidi: number): string {
  return midiToName(rootMidi).replace(/-?\d+$/, '');
}

/** Map a quantised degree index into the active scale. Degree 0 is the root at the base octave. */
export function degreeToMidi(rootMidi: number, scaleId: MusicalScaleId, degree: number, octaveOffset = 0): number {
  const scale = SCALES[scaleId];
  const len = scale.intervals.length;
  const idx = Math.round(degree);
  const octave = Math.floor(idx / len) + Math.round(octaveOffset);
  const step = ((idx % len) + len) % len;
  return rootMidi + 12 * octave + (scale.intervals[step] ?? 0);
}

export function degreeToNote(
  rootMidi: number,
  scaleId: MusicalScaleId,
  degree: number,
  octaveOffset = 0,
): NoteInfo {
  const midi = degreeToMidi(rootMidi, scaleId, degree, octaveOffset);
  return {
    midi,
    name: midiToName(midi),
    frequency: midiToFrequency(midi),
    degreeLabel: degree > 0 ? `+${degree}` : `${degree}`,
  };
}

/**
 * Physical pitch-to-length coupling. A bar tuned one octave up is 1/sqrt(2)
 * of the length; this mirrors a free-free bar's fundamental frequency.
 */
export function pitchLengthFactor(rootMidi: number, scaleId: MusicalScaleId, degree: number, octaveOffset = 0): number {
  const base = degreeToMidi(rootMidi, scaleId, 0, 0);
  const target = degreeToMidi(rootMidi, scaleId, degree, octaveOffset);
  return clamp(1 / Math.sqrt(Math.pow(2, (target - base) / 12)), 0.28, 2.4);
}

export function allScaleNotes(rootMidi: number, scaleId: MusicalScaleId, from = -7, to = 14): NoteInfo[] {
  const notes: NoteInfo[] = [];
  for (let d = from; d <= to; d += 1) {
    notes.push(degreeToNote(rootMidi, scaleId, d, 0));
  }
  return notes;
}

/** Tempo-synced delay time in seconds. */
export function delaySeconds(bpm: number, subdivision: '1/4' | '1/8d' | '1/8' | '1/16'): number {
  const beat = 60 / clamp(bpm, 20, 240);
  switch (subdivision) {
    case '1/4':
      return beat;
    case '1/8d':
      return beat * 0.75;
    case '1/8':
      return beat * 0.5;
    case '1/16':
      return beat * 0.25;
  }
}

/** Selects a scale degree from a normalised collision position for non-tuned kinetic parts. */
export function positionToDegree(normalised: number, min = -3, max = 12): number {
  return Math.round(clamp(normalised, 0, 1) * (max - min) + min);
}
