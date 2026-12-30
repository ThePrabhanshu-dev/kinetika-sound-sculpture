import * as THREE from 'three';
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js';
import { ACCENT, clamp } from '../core/Constants';
import type { GizmoMode, SculpturePart } from '../core/types';

export interface GizmoPatch {
  position?: { x: number; y: number; z: number };
  rotation?: { x: number; y: number; z: number };
  scale?: { x: number; y: number; z: number };
}

export interface GizmoCallbacks {
  onDragStart: (partId: string) => void;
  onTransform: (partId: string, patch: GizmoPatch) => void;
  onDragEnd: (partId: string) => void;
  onDraggingChange: (dragging: boolean) => void;
}

/**
 * TransformControls wrapper. It moves a proxy object so live physics/mesh
 * rebuilds never interrupt a drag, and shows a collider-ghost wireframe plus
 * a 0.25 m snap grid while the user is moving a part.
 */
export class GizmoController {
  private readonly controls: TransformControls;
  private readonly helper: THREE.Object3D;
  private readonly proxy = new THREE.Object3D();
  private readonly ghost: THREE.LineSegments;
  private readonly ghostGeometry: THREE.EdgesGeometry;
  private readonly ghostMaterial: THREE.LineBasicMaterial;
  private readonly snapGrid: THREE.GridHelper;
  private currentId: string | null = null;
  private currentPart: SculpturePart | null = null;
  private mode: GizmoMode = 'translate';
  private snapEnabled = true;
  private dragging = false;
  private locked = false;
  private attached = false;

  constructor(
    camera: THREE.Camera,
    domElement: HTMLElement,
    scene: THREE.Scene,
    private readonly callbacks: GizmoCallbacks,
  ) {
    this.controls = new TransformControls(camera, domElement);
    this.controls.setSize(0.8);
    this.helper = this.controls.getHelper();
    this.helper.visible = false;
    scene.add(this.helper);
    this.proxy.name = 'kinetika-gizmo-proxy';
    scene.add(this.proxy);

    this.ghostGeometry = new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1));
    this.ghostMaterial = new THREE.LineBasicMaterial({
      color: ACCENT,
      transparent: true,
      opacity: 0.6,
      depthTest: false,
      toneMapped: false,
    });
    this.ghost = new THREE.LineSegments(this.ghostGeometry, this.ghostMaterial);
    this.ghost.visible = false;
    this.ghost.renderOrder = 996;
    this.proxy.add(this.ghost);

    this.snapGrid = new THREE.GridHelper(12, 48, 0x777b83, 0x454952);
    this.snapGrid.position.y = 0.022;
    this.snapGrid.visible = false;
    const gridMaterials = Array.isArray(this.snapGrid.material) ? this.snapGrid.material : [this.snapGrid.material];
    gridMaterials.forEach((material) => {
      material.transparent = true;
      material.opacity = 0.36;
      material.depthWrite = false;
    });
    scene.add(this.snapGrid);

    this.controls.addEventListener('dragging-changed', (event) => {
      const dragging = Boolean((event as unknown as { value?: boolean }).value);
      if (dragging === this.dragging) return;
      this.dragging = dragging;
      if (dragging && this.currentId) {
        this.callbacks.onDragStart(this.currentId);
        this.callbacks.onDraggingChange(true);
        this.ghost.visible = true;
        this.snapGrid.visible = this.snapEnabled;
        this.updateSnapGrid();
      } else {
        if (this.currentId) this.callbacks.onDragEnd(this.currentId);
        this.callbacks.onDraggingChange(false);
        this.ghost.visible = false;
        this.snapGrid.visible = false;
      }
    });

    this.controls.addEventListener('objectChange', () => {
      if (!this.currentId || !this.currentPart) return;
      const p = this.proxy.position;
      const r = this.proxy.rotation;
      const s = this.proxy.scale;
      const patch: GizmoPatch = {
        position: {
          x: clamp(p.x, -40, 40),
          y: clamp(p.y, -20, 40),
          z: clamp(p.z, -40, 40),
        },
        rotation: {
          x: clamp(r.x, -Math.PI * 4, Math.PI * 4),
          y: clamp(r.y, -Math.PI * 4, Math.PI * 4),
          z: clamp(r.z, -Math.PI * 4, Math.PI * 4),
        },
        scale: {
          x: clamp(Math.abs(s.x), 0.2, 5),
          y: clamp(Math.abs(s.y), 0.2, 5),
          z: clamp(Math.abs(s.z), 0.2, 5),
        },
      };
      if (this.dragging) this.updateSnapGrid();
      this.callbacks.onTransform(this.currentId, patch);
    });
  }

  private updateSnapGrid(): void {
    const step = 0.25;
    this.snapGrid.position.x = Math.round(this.proxy.position.x / step) * step;
    this.snapGrid.position.z = Math.round(this.proxy.position.z / step) * step;
  }

  private applySnap(): void {
    if (this.snapEnabled) {
      this.controls.setTranslationSnap(0.25);
      this.controls.setRotationSnap(THREE.MathUtils.degToRad(15));
      this.controls.setScaleSnap(0.25);
    } else {
      this.controls.setTranslationSnap(null);
      this.controls.setRotationSnap(null);
      this.controls.setScaleSnap(null);
    }
  }

  attach(part: SculpturePart, ghostSize?: THREE.Vector3): void {
    this.currentId = part.id;
    this.currentPart = part;
    this.proxy.position.set(part.position.x, part.position.y, part.position.z);
    this.proxy.rotation.set(part.rotation.x, part.rotation.y, part.rotation.z, 'XYZ');
    this.proxy.scale.set(part.scale.x, part.scale.y, part.scale.z);
    this.proxy.updateMatrixWorld(true);
    this.locked = part.locked === true;
    if (ghostSize) this.setGhostSize(ghostSize);
    this.controls.attach(this.proxy);
    this.attached = true;
    this.controls.setMode(this.mode);
    this.applySnap();
    this.controls.enabled = !this.locked;
    this.helper.visible = !this.locked;
    if (this.locked) {
      this.ghost.visible = false;
      this.snapGrid.visible = false;
    }
  }

  syncPart(part: SculpturePart, ghostSize?: THREE.Vector3): void {
    this.currentPart = part;
    if (part.id !== this.currentId) {
      this.attach(part, ghostSize);
      return;
    }
    this.locked = part.locked === true;
    if (!this.dragging) {
      this.proxy.position.set(part.position.x, part.position.y, part.position.z);
      this.proxy.rotation.set(part.rotation.x, part.rotation.y, part.rotation.z, 'XYZ');
      this.proxy.scale.set(part.scale.x, part.scale.y, part.scale.z);
    }
    if (ghostSize) this.setGhostSize(ghostSize);
    this.controls.enabled = !this.locked;
    this.helper.visible = !this.locked && this.attached;
  }

  setGhostSize(size: THREE.Vector3): void {
    this.ghost.scale.set(
      Math.max(0.1, size.x),
      Math.max(0.1, size.y),
      Math.max(0.1, size.z),
    );
  }

  setMode(mode: GizmoMode): void {
    this.mode = mode;
    if (this.attached && !this.locked) this.controls.setMode(mode);
  }

  setSnap(enabled: boolean): void {
    this.snapEnabled = enabled;
    this.applySnap();
    if (this.dragging) this.snapGrid.visible = enabled;
  }

  isDragging(): boolean {
    return this.dragging;
  }

  wasRecentlyDragging(): boolean {
    return this.dragging;
  }

  detach(): void {
    this.currentId = null;
    this.currentPart = null;
    this.attached = false;
    this.dragging = false;
    this.controls.detach();
    this.helper.visible = false;
    this.ghost.visible = false;
    this.snapGrid.visible = false;
  }

  dispose(): void {
    this.detach();
    this.controls.dispose();
    this.helper.removeFromParent();
    this.snapGrid.removeFromParent();
    this.snapGrid.geometry.dispose();
    const gridMaterials = Array.isArray(this.snapGrid.material) ? this.snapGrid.material : [this.snapGrid.material];
    gridMaterials.forEach((material) => material.dispose());
    this.ghostGeometry.dispose();
    this.ghostMaterial.dispose();
    this.proxy.remove(this.ghost);
    this.proxy.removeFromParent();
  }
}
