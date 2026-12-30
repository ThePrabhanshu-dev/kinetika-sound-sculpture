import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { clamp } from '../core/Constants';
import type { CameraBasis, CameraMode } from '../core/types';

export interface LeadInput {
  valid: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
}

interface OrbitTransition {
  fromPosition: THREE.Vector3;
  toPosition: THREE.Vector3;
  fromTarget: THREE.Vector3;
  toTarget: THREE.Vector3;
  elapsed: number;
  duration: number;
}

/**
 * Four camera behaviours with damped interpolation: free inertial orbit,
 * lead-sphere follow, museum dolly orbit and steep plan view.
 */
export class CameraDirector {
  readonly camera: THREE.PerspectiveCamera;
  private readonly controls: OrbitControls;
  private mode: CameraMode = 'orbit';
  private center = new THREE.Vector3(0, 4.5, 2);
  private radius = 8;
  private readonly homeDirection = new THREE.Vector3(0.5, 0.4, 1.0).normalize();
  private readonly controlsTarget = new THREE.Vector3(0, 4.5, 2);
  private transition: OrbitTransition | null = null;
  private orbitLocked = false;
  private time = 0;
  private autoAngle = 0.45;
  private readonly followCamera = new THREE.Vector3(8, 8, 16);
  private readonly followTarget = new THREE.Vector3(0, 4.5, 2);
  private readonly followHeading = new THREE.Vector3(0.25, 0, -1).normalize();
  private followInitialized = false;
  private nudgePeak = 0;
  private viewportW = 1;
  private viewportH = 1;
  private insets = { left: 0, right: 0, top: 0, bottom: 0 };
  private readonly lastShake = new THREE.Vector3();
  private readonly desired = new THREE.Vector3();
  private readonly lookTarget = new THREE.Vector3();

  constructor(camera: THREE.PerspectiveCamera, domElement: HTMLElement) {
    this.camera = camera;
    this.controls = new OrbitControls(camera, domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.075;
    this.controls.rotateSpeed = 0.62;
    this.controls.zoomSpeed = 0.8;
    this.controls.panSpeed = 0.68;
    this.controls.screenSpacePanning = true;
    this.controls.minDistance = 3.2;
    this.controls.maxDistance = 48;
    this.controls.minPolarAngle = 0.08;
    this.controls.maxPolarAngle = 1.54;
    this.controls.target.copy(this.controlsTarget);
  }

  setMode(mode: CameraMode): void {
    if (mode === this.mode) return;
    this.mode = mode;
    this.transition = null;
    if (mode === 'orbit') {
      this.controls.target.copy(this.center);
      this.controlsTarget.copy(this.center);
      this.controls.enabled = !this.orbitLocked;
    } else {
      this.controls.enabled = false;
      if (mode === 'director_orbit') {
        this.autoAngle = Math.atan2(this.camera.position.x - this.center.x, this.camera.position.z - this.center.z);
      }
      if (mode === 'director_follow') {
        this.followInitialized = false;
        this.followCamera.copy(this.camera.position);
        this.followTarget.copy(this.center);
      }
    }
  }

  getMode(): CameraMode {
    return this.mode;
  }

  setOrbitLocked(locked: boolean): void {
    this.orbitLocked = locked;
    if (this.mode === 'orbit' && !this.transition) this.controls.enabled = !locked;
  }

  /** Track the render viewport so the projection can be shifted clear of UI rails. */
  setViewport(width: number, height: number): void {
    this.viewportW = Math.max(1, width);
    this.viewportH = Math.max(1, height);
    this.applyViewOffset();
  }

  /**
   * Shift the optical centre to the middle of the unobstructed stage rectangle
   * (palette on the left, inspector on the right, top bar and telemetry).
   */
  setViewInsets(left: number, right: number, top: number, bottom: number): void {
    this.insets = { left, right, top, bottom };
    this.applyViewOffset();
  }

  private applyViewOffset(): void {
    const w = this.viewportW;
    const h = this.viewportH;
    const dx = (this.insets.left - this.insets.right) / 2;
    const dy = (this.insets.top - this.insets.bottom) / 2;
    if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) {
      this.camera.clearViewOffset();
      return;
    }
    // A sub-window offset shifts the rendered scene by the negative amount.
    this.camera.setViewOffset(w, h, -dx, -dy, w, h);
  }

  /** Fit the camera rig to a new sculpture bounding sphere. */
  frameBounds(center: THREE.Vector3, radius: number, immediate = false): void {
    this.center.copy(center);
    this.radius = clamp(radius, 2.5, 20);
    if (this.mode !== 'orbit') return;
    const distance = clamp(this.radius * 2.55, 11, 42);
    const home = center.clone().addScaledVector(this.homeDirection, distance);
    if (immediate) {
      this.camera.position.copy(home);
      this.controls.target.copy(center);
      this.controlsTarget.copy(center);
      this.controls.update();
      this.transition = null;
      this.controls.enabled = !this.orbitLocked;
      return;
    }
    this.transition = {
      fromPosition: this.camera.position.clone(),
      toPosition: home,
      fromTarget: this.controls.target.clone(),
      toTarget: center.clone(),
      elapsed: 0,
      duration: 0.85,
    };
    this.controls.enabled = false;
  }

  /** Tactile micro-offset on massive collisions, capped at 0.03 units. */
  addImpulseNudge(impulse: number): void {
    if (impulse <= 3.0) return;
    const amplitude = Math.min(0.03, (impulse - 3.0) * 0.006);
    this.nudgePeak = Math.min(0.03, Math.max(this.nudgePeak, amplitude));
  }

  update(dt: number, lead: LeadInput, reducedMotion: boolean, shakeEnabled: boolean): void {
    const step = clamp(dt, 0.001, 0.05);
    this.time += step;

    // Remove the previous nudge so camera modes always compute from a clean base.
    this.camera.position.sub(this.lastShake);
    this.lastShake.set(0, 0, 0);

    if (this.mode === 'orbit') {
      if (this.transition) {
        const tr = this.transition;
        tr.elapsed += step;
        const k = clamp(tr.elapsed / tr.duration, 0, 1);
        const eased = k * k * (3 - 2 * k);
        this.camera.position.lerpVectors(tr.fromPosition, tr.toPosition, eased);
        this.controls.target.lerpVectors(tr.fromTarget, tr.toTarget, eased);
        this.camera.lookAt(this.controls.target);
        if (k >= 1) {
          this.controlsTarget.copy(tr.toTarget);
          this.transition = null;
          this.controls.enabled = !this.orbitLocked;
        }
      } else if (!this.orbitLocked) {
        this.controls.enabled = true;
        this.controls.update();
      }
    } else if (this.mode === 'director_follow') {
      const speed = Math.hypot(lead.vx, lead.vz);
      if (lead.valid) {
        if (speed > 0.35) {
          const hx = lead.vx / speed;
          const hz = lead.vz / speed;
          this.followHeading.x += (hx - this.followHeading.x) * (1 - Math.exp(-step * 3.0));
          this.followHeading.z += (hz - this.followHeading.z) * (1 - Math.exp(-step * 3.0));
          if (this.followHeading.lengthSq() > 1e-5) this.followHeading.normalize();
        }
        const distance = clamp(this.radius * 0.66, 4.6, 9.0);
        const height = clamp(this.radius * 0.34, 2.6, 5.0);
        this.desired
          .set(lead.x, lead.y, lead.z)
          .addScaledVector(this.followHeading, -distance);
        this.desired.y = Math.max(lead.y + height * 0.5, lead.y + height - 1.0);
        this.desired.y = Math.max(this.desired.y, 1.4);
        if (!this.followInitialized) {
          this.followInitialized = true;
          this.followCamera.copy(this.camera.position);
          this.followTarget.set(lead.x, lead.y, lead.z);
        }
        const camAlpha = 1 - Math.exp(-step * 2.15);
        this.followCamera.lerp(this.desired, camAlpha);
        this.lookTarget.set(lead.x, lead.y + 0.15, lead.z);
        this.followTarget.lerp(this.lookTarget, 1 - Math.exp(-step * 4.2));
        this.camera.position.copy(this.followCamera);
        this.camera.lookAt(this.followTarget);
      } else {
        // No energetic sphere: drift back to the museum three-quarter view.
        const distance = clamp(this.radius * 1.65, 8.5, 32);
        this.desired.copy(this.center).addScaledVector(this.homeDirection, distance);
        this.followCamera.lerp(this.desired, 1 - Math.exp(-step * 1.8));
        this.followTarget.lerp(this.center, 1 - Math.exp(-step * 3.0));
        this.camera.position.copy(this.followCamera);
        this.camera.lookAt(this.followTarget);
        this.followInitialized = false;
      }
    } else if (this.mode === 'director_orbit') {
      this.autoAngle += step * (reducedMotion ? 0.033 : 0.115);
      const orbitRadius = clamp(this.radius * 1.9, 9, 31);
      const breathing = reducedMotion ? 0 : Math.sin(this.time * 0.23) * this.radius * 0.075;
      this.desired.set(
        this.center.x + Math.sin(this.autoAngle) * orbitRadius,
        this.center.y + this.radius * 0.34 + breathing,
        this.center.z + Math.cos(this.autoAngle) * orbitRadius,
      );
      this.desired.y = Math.max(1.6, this.desired.y);
      this.camera.position.lerp(this.desired, 1 - Math.exp(-step * 1.65));
      this.lookTarget.copy(this.center);
      this.lookTarget.y += 0.15;
      this.camera.lookAt(this.lookTarget);
    } else {
      // top_down: steep architectural plan view.
      this.desired.set(
        this.center.x,
        this.center.y + clamp(this.radius * 2.15 + 3.0, 14, 36),
        this.center.z + clamp(this.radius * 0.44, 2.4, 7),
      );
      this.camera.position.lerp(this.desired, 1 - Math.exp(-step * 2.4));
      this.lookTarget.copy(this.center);
      this.camera.lookAt(this.lookTarget);
    }

    // Decay and apply the micro camera impulse nudge.
    this.nudgePeak *= Math.exp(-step * 8.5);
    if (this.nudgePeak < 0.0002) this.nudgePeak = 0;
    if (shakeEnabled && !reducedMotion && this.nudgePeak > 0) {
      this.lastShake.set(
        Math.sin(this.time * 67.0) * this.nudgePeak,
        Math.cos(this.time * 79.0) * this.nudgePeak * 0.72,
        Math.sin(this.time * 53.0 + 1.3) * this.nudgePeak * 0.48,
      );
      this.camera.position.add(this.lastShake);
    }
    this.camera.updateMatrixWorld();
  }

  getBasis(): CameraBasis {
    const e = this.camera.matrixWorld.elements;
    return {
      rightX: e[0] ?? 1,
      rightZ: e[2] ?? 0,
      camX: this.camera.position.x,
      camY: this.camera.position.y,
      camZ: this.camera.position.z,
    };
  }

  dispose(): void {
    this.controls.dispose();
  }
}
