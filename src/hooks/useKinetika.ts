import { useEffect, type RefObject } from 'react';
import { create } from 'zustand';
import { clamp } from '../core/Constants';
import { createPartId, makePart } from '../core/PartDefaults';
import { getPreset, PRESETS } from '../core/Presets';
import { PART_LABEL } from '../core/Constants';
import { graph } from '../core/SceneGraph';
import {
  buildShareUrl,
  downloadText,
  parseSeedFromHash,
  readDocumentFile,
  serializeDocument,
  slugifyName,
} from '../core/SeedCodec';
import type {
  CameraMode,
  EngineTelemetry,
  GizmoMode,
  PartType,
  SculptureDocument,
  SculpturePart,
} from '../core/types';
import { StudioScene, type StudioCallbacks } from '../three/StudioScene';
import type { PhysicsMode } from '../core/PhysicsWorld';

export type EngineStatus = 'booting' | 'ready' | 'error';

export interface KinetikaState {
  doc: SculptureDocument;
  selectedPartId: string | null;
  gizmoMode: GizmoMode;
  cameraMode: CameraMode;
  snapEnabled: boolean;
  isPlaying: boolean;
  audioEnabled: boolean;
  inspectorOpen: boolean;
  presetDrawerOpen: boolean;
  placementType: PartType | null;
  activePresetId: string | null;
  engineStatus: EngineStatus;
  engineMode: PhysicsMode | null;
  engineReason: string;
  contextLost: boolean;
  telemetry: EngineTelemetry;
  isRecording: boolean;
  recordStartedAt: number | null;
  masterVolume: number;
  maxSpheres: number;
  shakeEnabled: boolean;
  toast: string | null;
}

export interface KinetikaActions {
  init: (canvas: HTMLCanvasElement, container: HTMLElement) => Promise<void>;
  dispose: () => void;
  selectPart: (partId: string | null) => void;
  handlePlaced: (partId: string) => void;
  togglePlay: () => void;
  resetSimulation: () => void;
  dropBurst: () => void;
  setCameraMode: (mode: CameraMode) => void;
  setGizmoMode: (mode: GizmoMode) => void;
  setSnap: (enabled: boolean) => void;
  setShakeEnabled: (enabled: boolean) => void;
  toggleAudio: () => Promise<void>;
  toggleRecord: () => Promise<void>;
  togglePresetDrawer: (open?: boolean) => void;
  setInspectorOpen: (open: boolean) => void;
  selectPreset: (id: string) => void;
  updatePart: (id: string, patch: Partial<SculpturePart>) => void;
  updateDocument: (patch: Partial<Omit<SculptureDocument, 'version' | 'parts'>>) => void;
  duplicateSelected: () => void;
  deleteSelected: () => void;
  undo: () => void;
  redo: () => void;
  share: () => Promise<void>;
  exportJSON: () => void;
  importJSON: (file: File) => Promise<void>;
  beginPlacement: (type: PartType) => void;
  cancelPlacement: () => void;
  setMaxSpheres: (value: number) => void;
  setMasterVolume: (value: number) => void;
  notify: (message: string) => void;
}

let scene: StudioScene | null = null;
let graphUnsubscribe: (() => void) | null = null;
let toastTimer = 0;

const isNarrowScreen = (): boolean => typeof window !== 'undefined' && window.innerWidth <= 960;

const seededDocument = typeof window !== 'undefined' ? parseSeedFromHash(window.location.hash) : null;
if (seededDocument) graph.resetToDocument(seededDocument);

const initialDocument = graph.getDocument();
const initialTelemetry: EngineTelemetry = {
  activeSpheres: 0,
  maxSpheres: 120,
  collisionsPerSec: 0,
  activeVoices: 0,
  peakImpulseNs: 0,
  peakDbfs: -90,
  physicsStepMs: 0,
  fps: 60,
  simTimeSec: 0,
  isPlaying: true,
  isRecording: false,
};

async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* fall through to legacy copy */
  }
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', 'readonly');
    area.style.position = 'fixed';
    area.style.left = '-9999px';
    area.style.top = '0';
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand('copy');
    area.remove();
    return ok;
  } catch {
    return false;
  }
}

export const useKinetikaStore = create<KinetikaState & KinetikaActions>()((set, get) => ({
  doc: initialDocument,
  selectedPartId: null,
  gizmoMode: 'translate',
  cameraMode: 'orbit',
  snapEnabled: true,
  isPlaying: true,
  audioEnabled: false,
  inspectorOpen: !isNarrowScreen(),
  presetDrawerOpen: false,
  placementType: null,
  activePresetId: seededDocument ? null : PRESETS[0]?.id ?? null,
  engineStatus: 'booting',
  engineMode: null,
  engineReason: '',
  contextLost: false,
  telemetry: initialTelemetry,
  isRecording: false,
  recordStartedAt: null,
  masterVolume: 0.78,
  maxSpheres: 120,
  shakeEnabled: true,
  toast: null,

  init: async (canvas, container) => {
    if (scene) return;
    const callbacks: StudioCallbacks = {
      onReady: (mode, reason) => {
        set({ engineStatus: 'ready', engineMode: mode, engineReason: reason });
        if (scene) {
          scene.setGizmoMode(get().gizmoMode);
          scene.setSnap(get().snapEnabled);
          scene.setCameraMode(get().cameraMode);
          scene.setMaxSpheres(get().maxSpheres);
          scene.setMasterVolume(get().masterVolume);
          scene.setShakeEnabled(get().shakeEnabled);
          scene.setInspectorOpen(get().inspectorOpen);
          scene.setPlaying(get().isPlaying);
        }
        if (mode === 'fallback') {
          window.setTimeout(() => {
            get().notify('WASM unavailable · analytic fallback solver active');
          }, 450);
        }
      },
      onTelemetry: (telemetry) => set({ telemetry }),
      onSelectRequest: (partId) => get().selectPart(partId),
      onPlaced: (partId) => get().handlePlaced(partId),
      onRecordingState: (recording, startedAt) => set({ isRecording: recording, recordStartedAt: startedAt }),
      onAudioAutoEnabled: () => set({ audioEnabled: true }),
      onToast: (message) => get().notify(message),
      onContextLost: () => set({ contextLost: true, isPlaying: false }),
    };
    try {
      const instance = new StudioScene(canvas, container, graph.getDocument(), callbacks);
      scene = instance;
      graphUnsubscribe?.();
      graphUnsubscribe = graph.subscribe((next) => {
        const selected = get().selectedPartId;
        set({
          doc: next,
          selectedPartId: selected && next.parts.some((part) => part.id === selected) ? selected : null,
        });
      });
      await instance.init();
    } catch (error) {
      try {
        scene?.dispose();
      } catch {
        /* ignore dispose errors during failed boot */
      }
      scene = null;
      set({
        engineStatus: 'error',
        engineReason: error instanceof Error ? error.message : 'The studio could not start WebGL.',
      });
    }
  },

  dispose: () => {
    graphUnsubscribe?.();
    graphUnsubscribe = null;
    window.clearTimeout(toastTimer);
    try {
      scene?.dispose();
    } catch {
      /* noop */
    }
    scene = null;
  },

  selectPart: (partId) => {
    const inspector = partId && isNarrowScreen() ? true : get().inspectorOpen;
    set({ selectedPartId: partId, inspectorOpen: inspector });
    scene?.selectPart(partId);
    scene?.setInspectorOpen(inspector);
  },

  handlePlaced: (partId) => {
    const inspector = isNarrowScreen() ? true : get().inspectorOpen;
    set({
      selectedPartId: partId,
      placementType: null,
      inspectorOpen: inspector,
    });
    scene?.selectPart(partId);
    scene?.setInspectorOpen(inspector);
  },

  togglePlay: () => {
    const next = !get().isPlaying;
    scene?.setPlaying(next);
    set({ isPlaying: next });
  },

  resetSimulation: () => {
    scene?.resetSimulation();
    get().notify('Simulation reset');
  },

  dropBurst: () => {
    if (!get().isPlaying) {
      scene?.setPlaying(true);
      set({ isPlaying: true });
    }
    scene?.dropBurst();
  },

  setCameraMode: (mode) => {
    scene?.setCameraMode(mode);
    set({ cameraMode: mode });
  },

  setGizmoMode: (mode) => {
    scene?.setGizmoMode(mode);
    set({ gizmoMode: mode });
  },

  setSnap: (enabled) => {
    scene?.setSnap(enabled);
    set({ snapEnabled: enabled });
  },

  setShakeEnabled: (enabled) => {
    scene?.setShakeEnabled(enabled);
    set({ shakeEnabled: enabled });
  },

  toggleAudio: async () => {
    const next = !get().audioEnabled;
    if (!scene) return;
    try {
      await scene.setAudioEnabled(next);
      set({ audioEnabled: next, inspectorOpen: get().inspectorOpen });
      if (next) get().notify('Audio armed · collisions now drive the modal bank');
    } catch {
      set({ audioEnabled: false });
      get().notify('Audio could not start in this browser');
    }
  },

  toggleRecord: async () => {
    if (get().isRecording) {
      scene?.stopRecordingAndSave();
      return;
    }
    if (!get().isPlaying) {
      scene?.setPlaying(true);
      set({ isPlaying: true });
    }
    if (!scene) return;
    await scene.startRecording();
  },

  togglePresetDrawer: (open) => {
    set({ presetDrawerOpen: open ?? !get().presetDrawerOpen });
  },

  setInspectorOpen: (open) => {
    scene?.setInspectorOpen(open);
    set({ inspectorOpen: open });
  },

  selectPreset: (id) => {
    const preset = getPreset(id);
    const doc = preset.build();
    scene?.cancelPlacement();
    scene?.selectPart(null);
    if (scene) scene.loadDocument(doc);
    else graph.loadDocument(doc, true);
    scene?.setPlaying(true);
    set({
      activePresetId: preset.id,
      selectedPartId: null,
      placementType: null,
      isPlaying: true,
      presetDrawerOpen: false,
      telemetry: { ...get().telemetry, simTimeSec: 0, peakImpulseNs: 0 },
    });
    get().notify(`Loaded ${preset.number} · ${preset.name}`);
    window.setTimeout(() => {
      if (scene) scene.setPlaying(true);
    }, 0);
  },

  updatePart: (id, patch) => {
    graph.updatePart(id, patch, true);
  },

  updateDocument: (patch) => {
    graph.updateDocument(patch, true);
  },

  duplicateSelected: () => {
    const id = get().selectedPartId;
    if (!id) return;
    const source = graph.getDocument().parts.find((part) => part.id === id);
    if (!source) return;
    const newId = createPartId(source.type);
    graph.duplicatePart(id, newId, true);
    set({ selectedPartId: newId });
    scene?.selectPart(newId);
    get().notify(`Duplicated ${PART_LABEL[source.type]}`);
  },

  deleteSelected: () => {
    const id = get().selectedPartId;
    if (!id) return;
    const source = graph.getDocument().parts.find((part) => part.id === id);
    if (!source) return;
    graph.removePart(id, true);
    set({ selectedPartId: null });
    scene?.selectPart(null);
    get().notify(`Removed ${PART_LABEL[source.type]}`);
  },

  undo: () => {
    if (!graph.undo()) return;
    const selected = get().selectedPartId;
    if (selected) {
      const stillThere = graph.getDocument().parts.some((part) => part.id === selected);
      if (!stillThere) {
        set({ selectedPartId: null });
        scene?.selectPart(null);
      } else {
        scene?.selectPart(selected);
      }
    }
  },

  redo: () => {
    if (!graph.redo()) return;
    const selected = get().selectedPartId;
    if (selected) {
      const stillThere = graph.getDocument().parts.some((part) => part.id === selected);
      if (!stillThere) {
        set({ selectedPartId: null });
        scene?.selectPart(null);
      } else {
        scene?.selectPart(selected);
      }
    }
  },

  share: async () => {
    const doc = graph.getDocument();
    const url = buildShareUrl(doc);
    try {
      window.history.replaceState(null, '', url);
    } catch {
      /* the link is still valid even if history replacement is blocked */
    }
    const copied = await copyText(url);
    get().notify(copied ? 'Link copied · sculpture seed is in the URL' : 'Seed link is now in the address bar');
  },

  exportJSON: () => {
    const doc = graph.getDocument();
    const filename = `kinetika-${slugifyName(doc.name)}.json`;
    downloadText(filename, serializeDocument(doc));
    get().notify(`Exported ${filename}`);
  },

  importJSON: async (file) => {
    const doc = await readDocumentFile(file);
    if (!doc) {
      get().notify('Could not read that sculpture JSON file');
      return;
    }
    scene?.cancelPlacement();
    scene?.selectPart(null);
    if (scene) scene.loadDocument(doc);
    else graph.loadDocument(doc, true);
    scene?.setPlaying(true);
    set({
      activePresetId: null,
      selectedPartId: null,
      placementType: null,
      isPlaying: true,
      presetDrawerOpen: false,
    });
    get().notify(`Loaded ${doc.name}`);
  },

  beginPlacement: (type) => {
    if (get().placementType === type) {
      get().cancelPlacement();
      return;
    }
    scene?.selectPart(null);
    set({ selectedPartId: null, placementType: type });
    scene?.beginPlacement(type);
  },

  cancelPlacement: () => {
    scene?.cancelPlacement();
    set({ placementType: null });
  },

  setMaxSpheres: (value) => {
    const next = Math.round(clamp(value, 30, 240));
    scene?.setMaxSpheres(next);
    set({ maxSpheres: next });
  },

  setMasterVolume: (value) => {
    const next = clamp(value, 0, 1);
    scene?.setMasterVolume(next);
    set({ masterVolume: next });
  },

  notify: (message) => {
    window.clearTimeout(toastTimer);
    set({ toast: message });
    toastTimer = window.setTimeout(() => set({ toast: null }), 3000);
  },
}));

export function getAudioAnalyser(): AnalyserNode | null {
  return scene?.getAudioAnalyser() ?? null;
}

export function useKinetika(
  canvasRef: RefObject<HTMLCanvasElement | null>,
  stageRef: RefObject<HTMLDivElement | null>,
): void {
  useEffect(() => {
    const canvas = canvasRef.current;
    const stage = stageRef.current;
    if (!canvas || !stage) return;
    const store = useKinetikaStore.getState();
    void store.init(canvas, stage);
    return () => {
      useKinetikaStore.getState().dispose();
    };
  }, [canvasRef, stageRef]);
}

export function createPlacedPart(type: PartType): SculpturePart {
  return makePart(type);
}
