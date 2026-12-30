import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import {
  ACCENT,
  clamp,
  MATERIAL_IDS,
  MATERIALS,
  MAX_SPHERES,
  MIN_SPHERES,
  emitterPeriod,
} from '../core/Constants';
import { degreeToNote, positionToDegree } from '../core/MusicTheory';
import { makePart } from '../core/PartDefaults';
import { PhysicsWorld, partBuildSignature, type PhysicsMode } from '../core/PhysicsWorld';
import { AudioDSP } from '../core/AudioDSP';
import { Recorder } from '../core/Recorder';
import { graph } from '../core/SceneGraph';
import type {
  CameraMode,
  EngineTelemetry,
  GizmoMode,
  MaterialId,
  PartType,
  SculptureDocument,
  SculpturePart,
} from '../core/types';
import { MaterialLibrary } from './MaterialLibrary';
import { PartMeshFactory, quaternionFromPart } from './PartMeshFactory';
import { ImpulseFX, type TrailTarget } from './ImpulseFX';
import { CameraDirector, type LeadInput } from './CameraDirector';
import { GizmoController, type GizmoPatch } from './GizmoController';
import { StageEnvironment } from './StageEnvironment';

export interface StudioCallbacks {
  onReady: (mode: PhysicsMode, reason: string) => void;
  onTelemetry: (telemetry: EngineTelemetry) => void;
  onSelectRequest: (partId: string | null) => void;
  onPlaced: (partId: string) => void;
  onRecordingState: (recording: boolean, startedAt: number | null) => void;
  onAudioAutoEnabled: () => void;
  onToast: (message: string) => void;
  onContextLost: () => void;
}

interface PointerStart {
  x: number;
  y: number;
}

const PLACEMENT_Y: Record<PartType, number> = {
  emitter: 7.2,
  chime_bar: 3.0,
  glass_plate: 4.0,
  brass_rail: 4.7,
  helical_ramp: 5.2,
  pendulum_mallet: 8.4,
  bumper_drum: 0.19,
  pinwheel_gate: 4.2,
  funnel_vortex: 4.3,
  magnetic_well: 3.2,
  spring_trampoline: 1.2,
  absorber_sink: 0.38,
};

const PLACEMENT_ROT: Record<PartType, [number, number, number]> = {
  emitter: [0.2, 0, 0],
  chime_bar: [0.12, 0, 0],
  glass_plate: [0.12, 0, 0.06],
  brass_rail: [0, 0, 0],
  helical_ramp: [0, 0, 0],
  pendulum_mallet: [0, 0, 0],
  bumper_drum: [0, 0, 0],
  pinwheel_gate: [0, 0, 0],
  funnel_vortex: [0, 0, 0],
  magnetic_well: [Math.PI / 2, 0, 0],
  spring_trampoline: [0, 0, 0],
  absorber_sink: [0, 0, 0],
};

const PLACEMENT_SIZE: Record<PartType, [number, number, number]> = {
  emitter: [0.9, 0.9, 1.4],
  chime_bar: [0.52, 0.34, 1.9],
  glass_plate: [2.5, 0.34, 1.8],
  brass_rail: [1.5, 1.0, 3.4],
  helical_ramp: [3.0, 3.2, 3.0],
  pendulum_mallet: [1.3, 4.8, 1.2],
  bumper_drum: [1.5, 0.44, 1.5],
  pinwheel_gate: [2.1, 2.1, 0.42],
  funnel_vortex: [3.4, 1.05, 3.4],
  magnetic_well: [1.5, 1.5, 1.5],
  spring_trampoline: [1.6, 0.34, 1.2],
  absorber_sink: [2.2, 0.86, 1.05],
};

/**
 * Imperative studio controller. The React layer never participates in the
 * animation loop; it sends discrete commands and receives 10 Hz telemetry.
 */
export class StudioScene {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera: THREE.PerspectiveCamera;
  private readonly composer: EffectComposer;
  private readonly bloomPass: UnrealBloomPass;
  private readonly cameraDirector: CameraDirector;
  private readonly stage: StageEnvironment;
  private readonly materials: MaterialLibrary;
  private readonly factory: PartMeshFactory;
  private readonly partsGroup = new THREE.Group();
  private readonly partGroups = new Map<string, THREE.Group>();
  private readonly impulseFX: ImpulseFX;
  private readonly physics = new PhysicsWorld();
  private readonly audio = new AudioDSP();
  private readonly recorder: Recorder;
  private readonly gizmo: GizmoController;

  private readonly sphereGeometry: THREE.SphereGeometry;
  private readonly sphereMeshes = new Map<MaterialId, THREE.InstancedMesh>();
  private readonly tmpPos = new THREE.Vector3();
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly tmpScale = new THREE.Vector3();
  private readonly tmpMat = new THREE.Matrix4();

  private readonly selectionHelper: THREE.Box3Helper;
  private readonly selectionBox = new THREE.Box3();
  private readonly placementGhost = new THREE.Group();
  private readonly raycaster = new THREE.Raycaster();
  private readonly pointerNdc = new THREE.Vector2();
  private readonly floorPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private readonly timeBuffer = new Float32Array(1024);

  // Lighting
  private readonly keyLight: THREE.DirectionalLight;
  private readonly fillLight: THREE.DirectionalLight;
  private readonly rimLight: THREE.DirectionalLight;
  private readonly hemiLight: THREE.HemisphereLight;
  private envRenderTarget: THREE.WebGLRenderTarget | null = null;

  // Document & bounds
  private doc: SculptureDocument;
  private readonly boundsCenter = new THREE.Vector3(0, 4.5, 2);
  private boundsRadius = 8;
  private hasFramed = false;
  private forceFullRebuild = false;

  // Transport / interaction
  private selectedId: string | null = null;
  private snapEnabled = true;
  private playing = true;
  private shakeEnabled = true;
  private reducedMotion = false;
  private placementType: PartType | null = null;
  private pointerStart: PointerStart | null = null;
  private gizmoClickGuard = 0;
  private isRecording = false;
  private inspectorOpen = false;
  private disposed = false;

  // Loop state
  private raf = 0;
  private lastFrame = 0;
  private fps = 60;
  private stepMsSmooth = 0;
  private lastTelemetry = 0;
  private windowPeakImpulse = 0;
  private unsubscribeGraph: (() => void) | null = null;
  private resizeObserver: ResizeObserver | null = null;
  private motionQuery: MediaQueryList | null = null;

  // Lead sphere / trails
  private leadIndex = -1;
  private leadStall = 0;
  private leadInput: LeadInput = { valid: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 };
  private leadSwitchTimer = 0;
  private trailTargets: Array<TrailTarget | null> = [null, null, null, null];
  private trailTimer = 0;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly container: HTMLElement,
    initialDoc: SculptureDocument,
    private readonly callbacks: StudioCallbacks,
  ) {
    this.doc = initialDoc;

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
      alpha: false,
      stencil: false,
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    this.scene.background = new THREE.Color('#0D0E10');
    this.scene.fog = new THREE.FogExp2('#0D0E10', 0.0075);

    this.camera = new THREE.PerspectiveCamera(40, 1, 0.1, 140);
    this.camera.position.set(8, 9, 16);
    this.cameraDirector = new CameraDirector(this.camera, canvas);

    this.buildStudioEnvironment();

    this.stage = new StageEnvironment();
    this.scene.add(this.stage.group);
    this.scene.add(this.partsGroup);

    this.keyLight = new THREE.DirectionalLight('#f4f6f9', 2.0);
    this.keyLight.castShadow = true;
    this.keyLight.shadow.mapSize.set(2048, 2048);
    this.keyLight.shadow.bias = -0.00035;
    this.keyLight.shadow.normalBias = 0.035;
    this.fillLight = new THREE.DirectionalLight('#a9bdd8', 0.38);
    this.rimLight = new THREE.DirectionalLight('#ffe8d6', 0.65);
    this.hemiLight = new THREE.HemisphereLight('#3a4452', '#0f1114', 0.26);
    this.scene.add(this.keyLight, this.keyLight.target);
    this.scene.add(this.fillLight, this.fillLight.target);
    this.scene.add(this.rimLight, this.rimLight.target);
    this.scene.add(this.hemiLight);

    this.materials = new MaterialLibrary();
    this.factory = new PartMeshFactory(this.materials);
    this.impulseFX = new ImpulseFX(this.scene);

    this.sphereGeometry = new THREE.SphereGeometry(1, 28, 20);
    this.buildSphereMeshes();

    this.selectionHelper = new THREE.Box3Helper(new THREE.Box3(), new THREE.Color(ACCENT));
    const selectionMaterial = this.selectionHelper.material as THREE.LineBasicMaterial;
    selectionMaterial.depthTest = false;
    selectionMaterial.transparent = true;
    selectionMaterial.opacity = 0.92;
    selectionMaterial.toneMapped = false;
    this.selectionHelper.renderOrder = 995;
    this.selectionHelper.visible = false;
    this.scene.add(this.selectionHelper);

    this.buildPlacementGhost();

    // Post: restrained bloom only on peak emissive sparks and emitters.
    this.composer = new EffectComposer(this.renderer);
    this.composer.renderTarget1.samples = 4;
    this.composer.renderTarget2.samples = 4;
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloomPass = new UnrealBloomPass(new THREE.Vector2(1280, 720), 0.24, 0.35, 0.88);
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(new OutputPass());

    this.recorder = new Recorder(canvas, () => this.audio.getRecordStream(), {
      onStateChange: (recording, startedAt) => {
        this.isRecording = recording;
        this.callbacks.onRecordingState(recording, startedAt);
      },
      onError: (message) => this.callbacks.onToast(message),
      onSaved: (filename) => this.callbacks.onToast(`Saved ${filename}`),
    });

    this.gizmo = new GizmoController(this.camera, canvas, this.scene, {
      onDragStart: (partId) => {
        if (this.doc.parts.some((part) => part.id === partId)) graph.captureHistory();
      },
      onTransform: (partId, patch) => this.applyGizmoPatch(partId, patch),
      onDragEnd: () => {
        this.gizmoClickGuard = performance.now() + 140;
      },
      onDraggingChange: (dragging) => {
        this.cameraDirector.setOrbitLocked(dragging);
      },
    });

    this.motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    this.reducedMotion = this.motionQuery.matches;
    this.motionQuery.addEventListener('change', this.onMotionPreference);

    canvas.addEventListener('pointerdown', this.onPointerDown);
    canvas.addEventListener('pointermove', this.onPointerMove);
    canvas.addEventListener('pointerup', this.onPointerUp);
    canvas.addEventListener('pointercancel', this.onPointerCancel);
    canvas.addEventListener('webglcontextlost', this.onContextLost);
    canvas.addEventListener('webglcontextrestored', this.onContextRestored);
    document.addEventListener('visibilitychange', this.onVisibilityChange);

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(container);
    this.resize();
  }

  async init(): Promise<void> {
    const mode = await this.physics.init();
    this.physics.setGlobals(this.doc);
    this.audio.setDocument(this.doc);
    this.buildAll(this.doc, true);
    this.unsubscribeGraph = graph.subscribe((next, previous) => this.handleDocumentChange(next, previous));
    this.callbacks.onReady(mode, this.physics.getFallbackReason());
    this.lastFrame = performance.now();
    this.raf = requestAnimationFrame(this.frame);
  }

  // ---------------------------------------------------------------------------
  // Public commands used by the React/Zustand bridge
  // ---------------------------------------------------------------------------

  loadDocument(doc: SculptureDocument): void {
    this.forceFullRebuild = true;
    graph.loadDocument(doc, true);
  }

  setPlaying(playing: boolean): void {
    this.playing = playing;
    this.lastFrame = performance.now();
    const ctx = this.audio.getContext();
    if (ctx) {
      if (playing) void ctx.resume().catch(() => undefined);
    }
  }

  resetSimulation(): void {
    this.physics.reset();
    this.impulseFX.clear();
    this.leadIndex = -1;
    this.leadStall = 0;
    this.trailTargets = [null, null, null, null];
    this.windowPeakImpulse = 0;
  }

  dropBurst(): void {
    this.physics.burst();
  }

  setMaxSpheres(value: number): void {
    this.physics.setMaxSpheres(value);
  }

  async setAudioEnabled(enabled: boolean): Promise<void> {
    this.audio.setDocument(this.doc);
    await this.audio.setEnabled(enabled);
  }

  getAudioAnalyser(): AnalyserNode | null {
    return this.audio.getAnalyser();
  }

  setMasterVolume(volume: number): void {
    this.audio.setVolume(volume);
  }

  async startRecording(): Promise<void> {
    if (!this.audio.isEnabled()) {
      await this.audio.setEnabled(true);
      this.callbacks.onAudioAutoEnabled();
    }
    this.recorder.start();
  }

  stopRecordingAndSave(): void {
    this.recorder.stopAndSave();
  }

  isCurrentlyRecording(): boolean {
    return this.recorder.isRecording();
  }

  setCameraMode(mode: CameraMode): void {
    this.cameraDirector.setMode(mode);
  }

  setGizmoMode(mode: GizmoMode): void {
    this.gizmo.setMode(mode);
  }

  setSnap(enabled: boolean): void {
    this.snapEnabled = enabled;
    this.gizmo.setSnap(enabled);
  }

  setShakeEnabled(enabled: boolean): void {
    this.shakeEnabled = enabled;
  }

  selectPart(partId: string | null): void {
    this.selectedId = partId;
    if (!partId) {
      this.gizmo.detach();
      this.selectionHelper.visible = false;
      return;
    }
    const part = this.doc.parts.find((entry) => entry.id === partId);
    const group = this.partGroups.get(partId);
    if (!part || !group) {
      this.gizmo.detach();
      this.selectionHelper.visible = false;
      return;
    }
    this.syncGizmoForPart(part);
  }

  beginPlacement(type: PartType): void {
    this.placementType = type;
    const [rx, ry, rz] = PLACEMENT_ROT[type];
    const [sx, sy, sz] = PLACEMENT_SIZE[type];
    this.placementGhost.position.set(
      Math.round(this.boundsCenter.x / 0.25) * 0.25,
      PLACEMENT_Y[type],
      Math.round((this.boundsCenter.z + 1) / 0.25) * 0.25,
    );
    this.placementGhost.rotation.set(rx, ry, rz);
    this.placementGhost.scale.set(sx, sy, sz);
    this.placementGhost.visible = true;
    this.canvas.style.cursor = 'crosshair';
  }

  cancelPlacement(): void {
    this.placementType = null;
    this.placementGhost.visible = false;
    this.canvas.style.cursor = '';
  }

  // ---------------------------------------------------------------------------
  // Environment, lights, spheres, ghost
  // ---------------------------------------------------------------------------

  private buildStudioEnvironment(): void {
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const envScene = new THREE.Scene();
    envScene.background = new THREE.Color('#090a0c');
    const disposables: Array<THREE.BufferGeometry | THREE.Material> = [];
    const panel = (
      width: number,
      height: number,
      color: string,
      intensity: number,
      position: [number, number, number],
      lookAt: [number, number, number] = [0, 2, 0],
    ): void => {
      const geometry = new THREE.PlaneGeometry(width, height);
      const material = new THREE.MeshBasicMaterial({
        color: new THREE.Color(color).multiplyScalar(intensity),
        side: THREE.DoubleSide,
        toneMapped: false,
      });
      const mesh = new THREE.Mesh(geometry, material);
      mesh.position.set(...position);
      mesh.lookAt(...lookAt);
      envScene.add(mesh);
      disposables.push(geometry, material);
    };
    // Angled warm softbox, cool overhead strip, cool right strip, warm back rim, dark bounce floor.
    panel(5.2, 2.6, '#fff8f0', 2.2, [-8, 8, 8], [0, 1.8, 0]);
    panel(9, 1.2, '#e1ebff', 2.0, [0.5, 10.5, 1.5], [0, 0, 0]);
    panel(1.3, 7.5, '#c6d5ea', 1.7, [9.5, 4, 2.5], [0, 2, 0]);
    panel(3.6, 2.2, '#ffead9', 1.8, [-2.5, 6, -9], [0, 2, 0]);
    panel(16, 16, '#141518', 0.14, [0, -3, 0], [0, 0, 0]);
    const target = pmrem.fromScene(envScene, 0.035);
    this.envRenderTarget = target;
    this.scene.environment = target.texture;
    this.scene.environmentIntensity = 0.82;
    disposables.forEach((item) => item.dispose());
    pmrem.dispose();
  }

  private buildSphereMeshes(): void {
    for (const id of MATERIAL_IDS) {
      const material = this.materials.create(id);
      material.envMapIntensity = id === 'glass' ? 1.45 : 1.1;
      const mesh = new THREE.InstancedMesh(this.sphereGeometry, material, 240);
      mesh.count = 0;
      mesh.castShadow = id !== 'glass';
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.sphereMeshes.set(id, mesh);
      this.scene.add(mesh);
    }
  }

  private buildPlacementGhost(): void {
    const box = new THREE.BoxGeometry(1, 1, 1);
    const fill = new THREE.MeshBasicMaterial({
      color: ACCENT,
      transparent: true,
      opacity: 0.09,
      depthWrite: false,
      toneMapped: false,
    });
    const edges = new THREE.LineBasicMaterial({
      color: ACCENT,
      transparent: true,
      opacity: 0.72,
      depthTest: false,
      toneMapped: false,
    });
    const mesh = new THREE.Mesh(box, fill);
    mesh.renderOrder = 990;
    const lines = new THREE.LineSegments(new THREE.EdgesGeometry(box), edges);
    lines.renderOrder = 991;
    this.placementGhost.add(mesh, lines);
    this.placementGhost.visible = false;
    this.scene.add(this.placementGhost);
  }

  private updateLightingForBounds(): void {
    const center = this.boundsCenter;
    const radius = this.boundsRadius;
    const dist = Math.max(11, radius * 2.15);
    this.keyLight.position.copy(center).addScaledVector(new THREE.Vector3(0.52, 0.86, 0.62).normalize(), dist);
    this.keyLight.target.position.copy(center);
    this.keyLight.target.updateMatrixWorld();
    const shadowExtent = Math.max(6, radius * 1.12);
    const cam = this.keyLight.shadow.camera;
    cam.left = -shadowExtent;
    cam.right = shadowExtent;
    cam.top = shadowExtent;
    cam.bottom = -shadowExtent;
    cam.near = 0.5;
    cam.far = Math.max(36, dist * 3.2);
    cam.updateProjectionMatrix();

    this.fillLight.position.copy(center).addScaledVector(new THREE.Vector3(-0.75, 0.35, 0.4).normalize(), dist);
    this.fillLight.target.position.copy(center);
    this.fillLight.target.updateMatrixWorld();
    this.rimLight.position.copy(center).addScaledVector(new THREE.Vector3(-0.38, 0.42, -1).normalize(), dist * 0.85);
    this.rimLight.target.position.copy(center);
    this.rimLight.target.updateMatrixWorld();
  }

  private recomputeBounds(): void {
    const box = new THREE.Box3();
    if (this.partGroups.size === 0) {
      box.set(new THREE.Vector3(-5, 0, -5), new THREE.Vector3(5, 7, 5));
    } else {
      for (const group of this.partGroups.values()) {
        group.updateMatrixWorld(true);
        box.expandByObject(group);
      }
      if (box.isEmpty()) box.set(new THREE.Vector3(-5, 0, -5), new THREE.Vector3(5, 7, 5));
      box.min.y = Math.max(0, box.min.y - 0.15);
      box.max.y += 0.15;
    }
    box.getCenter(this.boundsCenter);
    const sphere = new THREE.Sphere();
    box.getBoundingSphere(sphere);
    this.boundsRadius = clamp(sphere.radius, 2.6, 22);
    this.updateLightingForBounds();
  }

  private frameCamera(immediate: boolean): void {
    this.cameraDirector.frameBounds(this.boundsCenter, this.boundsRadius, immediate);
  }

  // ---------------------------------------------------------------------------
  // Part scene graph and document synchronisation
  // ---------------------------------------------------------------------------

  private addVisualPart(part: SculpturePart, doc: SculptureDocument): THREE.Group {
    const group = this.factory.create(part, doc);
    this.partGroups.set(part.id, group);
    this.partsGroup.add(group);
    if (part.type === 'emitter') this.factory.setEmitterActive(part.id, part.emitterActive !== false);
    return group;
  }

  private removeVisualPart(partId: string): void {
    const group = this.partGroups.get(partId);
    if (group) {
      this.partsGroup.remove(group);
      this.partGroups.delete(partId);
    }
    this.factory.disposePart(partId);
  }

  private buildAll(doc: SculptureDocument, immediateCamera: boolean): void {
    this.physics.removeAllParts();
    for (const id of Array.from(this.partGroups.keys())) this.removeVisualPart(id);
    this.gizmo.detach();
    this.selectedId = null;
    this.placementType = null;
    this.placementGhost.visible = false;
    this.canvas.style.cursor = '';
    this.impulseFX.clear();

    this.physics.setGlobals(doc);
    this.audio.setDocument(doc);
    for (const part of doc.parts) {
      this.addVisualPart(part, doc);
      this.physics.addPart(part, doc);
    }
    this.physics.reset();
    this.recomputeBounds();
    this.frameCamera(!this.hasFramed || immediateCamera);
    this.hasFramed = true;
    this.leadIndex = -1;
    this.leadStall = 0;
    this.trailTargets = [null, null, null, null];
  }

  private handleDocumentChange(next: SculptureDocument, previous: SculptureDocument): void {
    if (this.forceFullRebuild || next.name !== previous.name) {
      this.forceFullRebuild = false;
      const hadSelection = this.selectedId !== null;
      this.doc = next;
      this.buildAll(next, false);
      if (hadSelection) this.callbacks.onSelectRequest(null);
      return;
    }
    this.doc = next;
    this.physics.setGlobals(next);
    this.audio.setDocument(next);

    const prevMap = new Map(previous.parts.map((part) => [part.id, part]));
    const nextMap = new Map(next.parts.map((part) => [part.id, part]));
    let structureChanged = false;

    for (const oldPart of previous.parts) {
      if (!nextMap.has(oldPart.id)) {
        this.physics.removePart(oldPart.id);
        this.removeVisualPart(oldPart.id);
        structureChanged = true;
      }
    }
    for (const part of next.parts) {
      const previousPart = prevMap.get(part.id);
      if (!previousPart) {
        this.addVisualPart(part, next);
        this.physics.addPart(part, next);
        structureChanged = true;
        continue;
      }
      const changed =
        partBuildSignature(previousPart, previous) !== partBuildSignature(part, next);
      if (changed) {
        this.removeVisualPart(part.id);
        this.addVisualPart(part, next);
        this.physics.addPart(part, next);
      } else {
        this.physics.updatePartConfig(part, next);
        if (part.type === 'emitter') this.factory.setEmitterActive(part.id, part.emitterActive !== false);
      }
    }

    if (this.selectedId) {
      const selected = nextMap.get(this.selectedId);
      if (!selected) {
        this.selectedId = null;
        this.gizmo.detach();
        this.selectionHelper.visible = false;
        this.callbacks.onSelectRequest(null);
      } else {
        this.syncGizmoForPart(selected);
      }
    }
    if (structureChanged) this.recomputeBounds();
  }

  private applyGizmoPatch(partId: string, patch: GizmoPatch): void {
    const next: Partial<SculpturePart> = {};
    if (patch.position) next.position = patch.position;
    if (patch.rotation) next.rotation = patch.rotation;
    if (patch.scale) next.scale = patch.scale;
    graph.updatePart(partId, next, false);
  }

  private syncGizmoForPart(part: SculpturePart): void {
    const group = this.partGroups.get(part.id);
    if (!group) {
      this.gizmo.detach();
      return;
    }
    group.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(group);
    const size = box.getSize(new THREE.Vector3());
    this.gizmo.syncPart(part, size);
  }

  // ---------------------------------------------------------------------------
  // Pointer: selection and ghost placement
  // ---------------------------------------------------------------------------

  private updatePointerNdc(clientX: number, clientY: number): void {
    const rect = this.canvas.getBoundingClientRect();
    this.pointerNdc.x = ((clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
    this.pointerNdc.y = -((clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1;
  }

  private onPointerDown = (event: PointerEvent): void => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    this.pointerStart = { x: event.clientX, y: event.clientY };
  };

  private onPointerMove = (event: PointerEvent): void => {
    if (!this.placementType) return;
    this.updatePointerNdc(event.clientX, event.clientY);
    this.raycaster.setFromCamera(this.pointerNdc, this.camera);
    const hit = this.raycaster.ray.intersectPlane(this.floorPlane, this.tmpPos);
    if (!hit) return;
    const step = 0.25;
    this.placementGhost.position.x = this.snapEnabled ? Math.round(hit.x / step) * step : Math.round(hit.x * 100) / 100;
    this.placementGhost.position.z = this.snapEnabled ? Math.round(hit.z / step) * step : Math.round(hit.z * 100) / 100;
  };

  private onPointerUp = (event: PointerEvent): void => {
    const start = this.pointerStart;
    this.pointerStart = null;
    if (!start) return;
    if (Math.hypot(event.clientX - start.x, event.clientY - start.y) > 7) return;
    if (performance.now() < this.gizmoClickGuard) return;
    if (this.placementType) {
      this.placeGhostPart(this.placementType);
      return;
    }
    const hit = this.pickPart(event.clientX, event.clientY);
    this.callbacks.onSelectRequest(hit);
  };

  private onPointerCancel = (): void => {
    this.pointerStart = null;
  };

  private pickPart(clientX: number, clientY: number): string | null {
    this.updatePointerNdc(clientX, clientY);
    this.raycaster.setFromCamera(this.pointerNdc, this.camera);
    const hits = this.raycaster.intersectObjects(Array.from(this.partGroups.values()), true);
    for (const hit of hits) {
      let object: THREE.Object3D | null = hit.object;
      while (object) {
        const partId = object.userData.partId;
        if (typeof partId === 'string' && this.partGroups.has(partId)) return partId;
        object = object.parent;
      }
    }
    return null;
  }

  private placeGhostPart(type: PartType): void {
    const [rx, ry, rz] = PLACEMENT_ROT[type];
    const part = makePart(type, {
      position: {
        x: this.placementGhost.position.x,
        y: PLACEMENT_Y[type],
        z: this.placementGhost.position.z,
      },
      rotation: { x: rx, y: ry, z: rz },
    });
    this.placementType = null;
    this.placementGhost.visible = false;
    this.canvas.style.cursor = '';
    graph.addPart(part, true);
    this.callbacks.onPlaced(part.id);
  }

  // ---------------------------------------------------------------------------
  // Sync helpers
  // ---------------------------------------------------------------------------

  private syncSphereInstances(): void {
    const counts: Record<MaterialId, number> = { brass: 0, steel: 0, glass: 0, ceramic: 0, rubber: 0, wood: 0 };
    const positions = this.physics.spherePositions;
    const quats = this.physics.sphereQuats;
    const active = this.physics.sphereActive;
    const radii = this.physics.sphereRadii;
    const mats = this.physics.sphereMaterials;
    for (let i = 0; i < active.length; i += 1) {
      if (!active[i]) continue;
      const material = mats[i] ?? 'steel';
      const mesh = this.sphereMeshes.get(material);
      if (!mesh) continue;
      const slot = counts[material];
      if (slot >= 240) continue;
      counts[material] = slot + 1;
      this.tmpPos.set(positions[i * 3] ?? 0, positions[i * 3 + 1] ?? -200, positions[i * 3 + 2] ?? 0);
      this.tmpQuat.set(quats[i * 4] ?? 0, quats[i * 4 + 1] ?? 0, quats[i * 4 + 2] ?? 0, quats[i * 4 + 3] ?? 1);
      const r = radii[i] ?? 0.14;
      this.tmpScale.set(r, r, r);
      this.tmpMat.compose(this.tmpPos, this.tmpQuat, this.tmpScale);
      mesh.setMatrixAt(slot, this.tmpMat);
    }
    for (const id of MATERIAL_IDS) {
      const mesh = this.sphereMeshes.get(id);
      if (!mesh) continue;
      mesh.count = counts[id];
      mesh.instanceMatrix.needsUpdate = true;
    }
  }

  private syncDynamicParts(): void {
    for (const part of this.doc.parts) {
      if (part.type !== 'pendulum_mallet' && part.type !== 'pinwheel_gate') continue;
      const group = this.partGroups.get(part.id);
      if (!group) continue;
      const pose = this.physics.getDynamicPose(part.id);
      if (!pose) continue;
      group.position.set(pose.x, pose.y, pose.z);
      group.quaternion.set(pose.qx, pose.qy, pose.qz, pose.qw);
    }
  }

  private updateLead(dt: number): void {
    const active = this.physics.sphereActive;
    let best = -1;
    let bestEnergy = -1;
    let leadRunning = false;
    let leadEnergyNow = 0;
    for (let i = 0; i < active.length; i += 1) {
      if (!active[i]) continue;
      const p = i * 3;
      const x = this.physics.spherePositions[p] ?? 0;
      const y = this.physics.spherePositions[p + 1] ?? 0;
      const z = this.physics.spherePositions[p + 2] ?? 0;
      const v = this.physics.getSphereVelocity(i);
      const speedSq = v.x * v.x + v.y * v.y + v.z * v.z;
      const energy = speedSq + Math.max(0, y) * 2.6;
      if (energy > bestEnergy) {
        bestEnergy = energy;
        best = i;
      }
      if (i === this.leadIndex) {
        leadEnergyNow = energy;
        if (speedSq > 0.1 && y > 0.02 && Math.hypot(x, z) < 40) leadRunning = true;
      }
    }
    if (best < 0) {
      this.leadIndex = -1;
      this.leadInput.valid = false;
      return;
    }
    if (this.leadIndex < 0 || !active[this.leadIndex]) {
      this.leadIndex = best;
      this.leadStall = 0;
      this.leadSwitchTimer = 0;
    } else if (leadRunning) {
      this.leadStall = 0;
      if (best !== this.leadIndex && bestEnergy > leadEnergyNow * 2.6) {
        this.leadSwitchTimer += dt;
        if (this.leadSwitchTimer > 0.9) {
          this.leadIndex = best;
          this.leadSwitchTimer = 0;
        }
      } else {
        this.leadSwitchTimer = 0;
      }
    } else {
      this.leadStall += dt;
      if (this.leadStall > 0.45) {
        this.leadIndex = best;
        this.leadStall = 0;
      }
    }
    const idx = this.leadIndex;
    if (idx >= 0 && active[idx]) {
      const v = this.physics.getSphereVelocity(idx);
      const pos = idx * 3;
      this.leadInput = {
        valid: true,
        x: this.physics.spherePositions[pos] ?? 0,
        y: this.physics.spherePositions[pos + 1] ?? 0,
        z: this.physics.spherePositions[pos + 2] ?? 0,
        vx: v.x,
        vy: v.y,
        vz: v.z,
      };
    } else {
      this.leadInput.valid = false;
    }
  }

  private updateTrailTargets(): void {
    const targets: Array<TrailTarget | null> = [null, null, null, null];
    const active = this.physics.sphereActive;
    if (this.leadInput.valid && this.leadIndex >= 0 && active[this.leadIndex]) {
      targets[0] = { index: this.leadIndex, color: '#F2EDE3' };
    }
    const newest: number[] = [];
    for (let i = 0; i < active.length; i += 1) {
      if (!active[i] || i === this.leadIndex) continue;
      newest.push(i);
    }
    newest.sort((a, b) => this.physics.getSphereBornAt(b) - this.physics.getSphereBornAt(a));
    let slot = targets[0] ? 1 : 0;
    for (const index of newest) {
      if (slot >= 4) break;
      const material = this.physics.sphereMaterials[index] ?? 'steel';
      targets[slot] = { index, color: MATERIALS[material].signalColor };
      slot += 1;
    }
    this.trailTargets = targets;
  }

  private updateSelectionHelper(): void {
    if (!this.selectedId) {
      this.selectionHelper.visible = false;
      return;
    }
    const group = this.partGroups.get(this.selectedId);
    if (!group) {
      this.selectionHelper.visible = false;
      return;
    }
    group.updateMatrixWorld(true);
    this.selectionBox.setFromObject(group);
    this.selectionHelper.box.copy(this.selectionBox);
    this.selectionHelper.visible = true;
  }

  // ---------------------------------------------------------------------------
  // Main loop
  // ---------------------------------------------------------------------------

  private resize(): void {
    const width = Math.max(1, this.container.clientWidth || window.innerWidth);
    const height = Math.max(1, this.container.clientHeight || window.innerHeight);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(width, height, false);
    this.composer.setPixelRatio(dpr);
    this.composer.setSize(width, height);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.cameraDirector.setViewport(width, height);
    this.updateViewInsets();
  }

  /** Called when the inspector rail opens or closes so framing centres on the free stage. */
  setInspectorOpen(open: boolean): void {
    if (this.inspectorOpen === open) return;
    this.inspectorOpen = open;
    this.updateViewInsets();
  }

  private updateViewInsets(): void {
    const mobile = window.innerWidth <= 960;
    const left = mobile ? 0 : 212;
    const right = mobile ? 0 : this.inspectorOpen ? 300 : 0;
    const top = 52;
    const bottom = 30 + (mobile ? 54 : 0);
    this.cameraDirector.setViewInsets(left, right, top, bottom);
  }

  private frame = (nowMs: number): void => {
    if (this.disposed) return;
    this.raf = requestAnimationFrame(this.frame);
    const rawDt = Math.min(Math.max((nowMs - this.lastFrame) / 1000, 0.0005), 0.1);
    this.lastFrame = nowMs;
    const instantFps = 1 / Math.max(rawDt, 0.002);
    this.fps = this.fps * 0.9 + instantFps * 0.1;

    if (this.playing) {
      this.physics.step(rawDt * clamp(this.doc.timeScale, 0.1, 2));
      const events = this.physics.events;
      if (events.length > 0) {
        this.audio.handleEvents(events, nowMs);
        for (let i = 0; i < events.length; i += 1) {
          const event = events[i];
          if (!event) continue;
          this.impulseFX.spawnFromEvent(event);
          const peak = event.normalImpulse > 4.0;
          const color = peak ? ACCENT : MATERIALS[event.materialB].signalColor;
          // Keep the resonance glow subtle: busy chutes fire contacts every step,
          // so a saturated emissive would turn whole brass funnels vermilion.
          const flash = clamp(0.05 + Math.sqrt(Math.max(0, event.normalImpulse)) * 0.19, 0.04, 0.68);
          this.factory.pulsePart(event.partId, color, flash);
          if (event.normalImpulse > 3.0) this.cameraDirector.addImpulseNudge(event.normalImpulse);
          this.windowPeakImpulse = Math.max(this.windowPeakImpulse, event.normalImpulse);
        }
      }
      this.stepMsSmooth = this.stepMsSmooth * 0.88 + this.physics.stepMs * 0.12;
    }

    this.syncSphereInstances();
    this.syncDynamicParts();
    this.factory.updateFlash(rawDt);
    this.impulseFX.update(rawDt, this.doc.timeScale);

    this.updateLead(rawDt);
    this.trailTimer += rawDt;
    if (this.trailTimer > 0.1) {
      this.trailTimer = 0;
      this.updateTrailTargets();
    }
    this.impulseFX.updateTrails(this.physics.spherePositions, this.physics.sphereActive, this.trailTargets);

    this.cameraDirector.update(rawDt, this.leadInput, this.reducedMotion, this.shakeEnabled);
    this.audio.setCameraBasis(this.cameraDirector.getBasis());
    this.audio.update();
    this.updateSelectionHelper();

    this.composer.render();

    if (nowMs - this.lastTelemetry >= 100) {
      this.lastTelemetry = nowMs;
      this.callbacks.onTelemetry({
        activeSpheres: this.physics.activeCount,
        maxSpheres: this.physics.maxSpheres,
        collisionsPerSec: this.physics.collisionsPerSec,
        activeVoices: this.audio.getActiveVoices(),
        peakImpulseNs: this.windowPeakImpulse,
        peakDbfs: this.audio.measurePeakDbfs(this.timeBuffer),
        physicsStepMs: this.stepMsSmooth,
        fps: this.fps,
        simTimeSec: this.physics.simTimeSec,
        isPlaying: this.playing,
        isRecording: this.isRecording,
      });
      this.windowPeakImpulse = 0;
    }
  };

  // ---------------------------------------------------------------------------
  // Lifecycle events
  // ---------------------------------------------------------------------------

  private onVisibilityChange = (): void => {
    const ctx = this.audio.getContext();
    if (document.hidden) {
      if (ctx && ctx.state === 'running') void ctx.suspend().catch(() => undefined);
    } else {
      this.lastFrame = performance.now();
      if (ctx && this.audio.isEnabled() && ctx.state === 'suspended') {
        void ctx.resume().catch(() => undefined);
      }
    }
  };

  private onMotionPreference = (event: MediaQueryListEvent): void => {
    this.reducedMotion = event.matches;
  };

  private onContextLost = (event: Event): void => {
    event.preventDefault();
    this.playing = false;
    this.callbacks.onContextLost();
  };

  private onContextRestored = (): void => {
    this.lastFrame = performance.now();
  };

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.unsubscribeGraph?.();
    this.unsubscribeGraph = null;
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    this.motionQuery?.removeEventListener('change', this.onMotionPreference);
    this.canvas.removeEventListener('pointerdown', this.onPointerDown);
    this.canvas.removeEventListener('pointermove', this.onPointerMove);
    this.canvas.removeEventListener('pointerup', this.onPointerUp);
    this.canvas.removeEventListener('pointercancel', this.onPointerCancel);
    this.canvas.removeEventListener('webglcontextlost', this.onContextLost);
    this.canvas.removeEventListener('webglcontextrestored', this.onContextRestored);
    document.removeEventListener('visibilitychange', this.onVisibilityChange);
    this.recorder.dispose();
    this.gizmo.dispose();
    this.audio.dispose();
    this.physics.dispose();
    this.impulseFX.dispose();
    for (const id of Array.from(this.partGroups.keys())) this.removeVisualPart(id);
    this.factory.dispose();
    this.materials.dispose();
    this.stage.dispose();
    this.sphereGeometry.dispose();
    this.selectionHelper.geometry.dispose();
    (this.selectionHelper.material as THREE.Material).dispose();
    this.placementGhost.traverse((child) => {
      if (child instanceof THREE.Mesh || child instanceof THREE.LineSegments) {
        child.geometry.dispose();
        const mats = Array.isArray(child.material) ? child.material : [child.material];
        mats.forEach((mat) => mat.dispose());
      }
    });
    this.envRenderTarget?.dispose();
    this.scene.remove(this.partsGroup);
    this.bloomPass.dispose();
    this.composer.dispose();
    this.renderer.dispose();
  }
}

// Re-exported helpers for tests/tools that want to know which placement heights
// and material signals the studio uses without importing Three.js.
export function describePartForPlacement(type: PartType, rootMidi: number, scaleId: Parameters<typeof degreeToNote>[1]): string {
  return degreeToNote(rootMidi, scaleId, type === 'glass_plate' ? 2 : 0, 0).name;
}

export { emitterPeriod, positionToDegree, quaternionFromPart, MIN_SPHERES, MAX_SPHERES };
