import * as THREE from 'three';
import { ACCENT, clamp, MATERIALS } from '../core/Constants';
import type { CollisionAudioEvent } from '../core/types';

const RING_POOL = 128;
const SPARK_POOL = 256;
const TRAIL_COUNT = 4;
const TRAIL_POINTS = 24;

interface RingDatum {
  active: boolean;
  age: number;
  life: number;
  position: THREE.Vector3;
  quaternion: THREE.Quaternion;
  color: THREE.Color;
  maxRadius: number;
  strength: number;
}

interface SparkDatum {
  active: boolean;
  age: number;
  life: number;
  position: THREE.Vector3;
  velocity: THREE.Vector3;
  color: THREE.Color;
  size: number;
}

interface TrailDatum {
  index: number;
  initialized: boolean;
  color: THREE.Color;
  points: THREE.Vector3[];
  geometry: THREE.BufferGeometry;
  mesh: THREE.Mesh;
  width: number;
}

export interface TrailTarget {
  index: number;
  color: string;
}

const _dummy = new THREE.Object3D();
const _normal = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);
const _tangent = new THREE.Vector3();
const _side = new THREE.Vector3();
const _p = new THREE.Vector3();
const _ringColor = new THREE.Color();

/**
 * All visual impulse feedback: material resonance flashes are emitted through
 * PartMeshFactory; this class owns instanced contact rings, ballistic sparks
 * and lead-sphere ribbon trails.
 */
export class ImpulseFX {
  readonly group = new THREE.Group();
  private rings: THREE.InstancedMesh;
  private sparks: THREE.InstancedMesh;
  private ringData: RingDatum[] = [];
  private sparkData: SparkDatum[] = [];
  private trails: TrailDatum[] = [];
  private ringHead = 0;
  private sparkHead = 0;

  constructor(scene: THREE.Scene) {
    this.group.name = 'impulse-fx';
    scene.add(this.group);

    const ringGeometry = new THREE.RingGeometry(0.77, 1.0, 44);
    const ringMaterial = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    this.rings = new THREE.InstancedMesh(ringGeometry, ringMaterial, RING_POOL);
    this.rings.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.rings.frustumCulled = false;
    this.rings.renderOrder = 4;
    this.group.add(this.rings);

    const sparkGeometry = new THREE.OctahedronGeometry(0.036, 0);
    const sparkMaterial = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    this.sparks = new THREE.InstancedMesh(sparkGeometry, sparkMaterial, SPARK_POOL);
    this.sparks.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.sparks.frustumCulled = false;
    this.sparks.renderOrder = 5;
    this.group.add(this.sparks);

    _dummy.position.set(0, -200, 0);
    _dummy.quaternion.identity();
    _dummy.scale.set(0.0001, 0.0001, 0.0001);
    _dummy.updateMatrix();

    for (let i = 0; i < RING_POOL; i += 1) {
      this.ringData.push({
        active: false,
        age: 0,
        life: 0.45,
        position: new THREE.Vector3(),
        quaternion: new THREE.Quaternion(),
        color: new THREE.Color(ACCENT),
        maxRadius: 0.4,
        strength: 1,
      });
      this.rings.setMatrixAt(i, _dummy.matrix);
      this.rings.setColorAt(i, _ringColor.setRGB(0, 0, 0));
    }
    for (let i = 0; i < SPARK_POOL; i += 1) {
      this.sparkData.push({
        active: false,
        age: 0,
        life: 0.5,
        position: new THREE.Vector3(),
        velocity: new THREE.Vector3(),
        color: new THREE.Color('#fff0cf'),
        size: 1,
      });
      this.sparks.setMatrixAt(i, _dummy.matrix);
      this.sparks.setColorAt(i, _ringColor.setRGB(0, 0, 0));
    }
    this.rings.instanceMatrix.needsUpdate = true;
    this.sparks.instanceMatrix.needsUpdate = true;
    if (this.rings.instanceColor) this.rings.instanceColor.needsUpdate = true;
    if (this.sparks.instanceColor) this.sparks.instanceColor.needsUpdate = true;

    // Lead-sphere ribbon trails.
    const trailMaterial = new THREE.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.72,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    for (let t = 0; t < TRAIL_COUNT; t += 1) {
      const geometry = new THREE.BufferGeometry();
      const positions = new Float32Array(TRAIL_POINTS * 2 * 3);
      const colors = new Float32Array(TRAIL_POINTS * 2 * 3);
      const indices: number[] = [];
      for (let j = 0; j < TRAIL_POINTS - 1; j += 1) {
        const a = j * 2;
        indices.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
      }
      geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3).setUsage(THREE.DynamicDrawUsage));
      geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3).setUsage(THREE.DynamicDrawUsage));
      geometry.setIndex(indices);
      const mesh = new THREE.Mesh(geometry, trailMaterial);
      mesh.frustumCulled = false;
      mesh.renderOrder = 3;
      this.group.add(mesh);
      this.trails.push({
        index: -1,
        initialized: false,
        color: new THREE.Color('#EAE6DF'),
        points: Array.from({ length: TRAIL_POINTS }, () => new THREE.Vector3()),
        geometry,
        mesh,
        width: t === 0 ? 0.055 : 0.036,
      });
    }
  }

  private spawnRing(position: THREE.Vector3, normal: THREE.Vector3, color: THREE.Color, maxRadius: number, life: number, strength: number): void {
    const datum = this.ringData[this.ringHead];
    if (!datum) return;
    this.ringHead = (this.ringHead + 1) % RING_POOL;
    datum.active = true;
    datum.age = 0;
    datum.life = life;
    datum.position.copy(position);
    datum.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), normal);
    datum.color.copy(color);
    datum.maxRadius = maxRadius;
    datum.strength = clamp(strength, 0.3, 1.25);
  }

  private spawnSpark(position: THREE.Vector3, normal: THREE.Vector3, color: THREE.Color, strength: number): void {
    const datum = this.sparkData[this.sparkHead];
    if (!datum) return;
    this.sparkHead = (this.sparkHead + 1) % SPARK_POOL;
    datum.active = true;
    datum.age = 0;
    datum.life = 0.32 + Math.random() * 0.34;
    datum.position.copy(position).addScaledVector(normal, 0.03);
    const rx = Math.random() * 2 - 1;
    const ry = Math.random() * 2 - 1;
    const rz = Math.random() * 2 - 1;
    datum.velocity
      .set(rx, ry + 0.45, rz)
      .multiplyScalar(1.3 + Math.random() * 1.8)
      .addScaledVector(normal, 1.0 + Math.random() * 2.2);
    datum.velocity.y += 0.4 + Math.random() * 0.9;
    datum.color.copy(color);
    datum.size = (0.55 + Math.random() * 0.9) * strength;
  }

  /** One call per physics contact event. All visuals derive from that event. */
  spawnFromEvent(event: CollisionAudioEvent): void {
    const impulse = Math.max(0, event.normalImpulse);
    if (impulse < 0.035) return;
    const normal = _normal
      .set(event.normal?.x ?? 0, event.normal?.y ?? 1, event.normal?.z ?? 0);
    if (normal.lengthSq() < 1e-6) normal.set(0, 1, 0);
    normal.normalize();
    const peak = impulse > 2.2;
    const signal = peak ? ACCENT : MATERIALS[event.materialB].signalColor;
    _ringColor.set(signal);
    const position = _p.set(event.worldPos.x, event.worldPos.y, event.worldPos.z);
    const radius = 0.2 + Math.min(0.62, Math.sqrt(impulse) * 0.13);
    const life = 0.4 + Math.min(0.24, impulse * 0.035);
    const strength = 0.55 + Math.min(0.6, Math.sqrt(impulse) * 0.16);
    this.spawnRing(position, normal, _ringColor, radius, life, strength);

    const metalA = event.materialA === 'brass' || event.materialA === 'steel';
    const metalB = event.materialB === 'brass' || event.materialB === 'steel';
    if (impulse > 1.6 && (metalA || metalB)) {
      const count = 6 + Math.floor(Math.random() * 9);
      const sparkColor = peak ? new THREE.Color('#FF8A5B') : new THREE.Color('#FFD9A0');
      for (let i = 0; i < count; i += 1) {
        this.spawnSpark(position, normal, sparkColor, clamp(impulse * 0.22, 0.6, 1.35));
      }
    }
  }

  update(dt: number, timeScale: number): void {
    const vdt = clamp(dt * clamp(timeScale, 0.25, 2), 0, 0.08);
    for (let i = 0; i < RING_POOL; i += 1) {
      const datum = this.ringData[i];
      if (!datum) continue;
      if (!datum.active) continue;
      datum.age += vdt;
      const t = datum.age / datum.life;
      if (t >= 1) {
        datum.active = false;
        _dummy.position.set(0, -200, 0);
        _dummy.quaternion.identity();
        _dummy.scale.set(0.0001, 0.0001, 0.0001);
        _dummy.updateMatrix();
        this.rings.setMatrixAt(i, _dummy.matrix);
        this.rings.setColorAt(i, _ringColor.setRGB(0, 0, 0));
        continue;
      }
      const eased = 1 - Math.pow(1 - t, 3);
      const radius = 0.12 + (datum.maxRadius - 0.12) * eased;
      _dummy.position.copy(datum.position);
      _dummy.quaternion.copy(datum.quaternion);
      _dummy.scale.set(radius, radius, radius);
      _dummy.updateMatrix();
      this.rings.setMatrixAt(i, _dummy.matrix);
      const fade = Math.pow(1 - t, 1.7) * datum.strength;
      _ringColor.copy(datum.color).multiplyScalar(fade);
      this.rings.setColorAt(i, _ringColor);
    }
    for (let i = 0; i < SPARK_POOL; i += 1) {
      const datum = this.sparkData[i];
      if (!datum || !datum.active) continue;
      datum.age += vdt;
      const t = datum.age / datum.life;
      if (t >= 1) {
        datum.active = false;
        _dummy.position.set(0, -200, 0);
        _dummy.scale.set(0.0001, 0.0001, 0.0001);
        _dummy.updateMatrix();
        this.sparks.setMatrixAt(i, _dummy.matrix);
        this.sparks.setColorAt(i, _ringColor.setRGB(0, 0, 0));
        continue;
      }
      datum.velocity.y -= 7.2 * vdt;
      datum.velocity.multiplyScalar(1 - 0.9 * vdt);
      datum.position.addScaledVector(datum.velocity, vdt);
      const fade = Math.pow(1 - t, 1.35);
      _dummy.position.copy(datum.position);
      _dummy.quaternion.setFromEuler(new THREE.Euler(t * 9 + i, t * 7 + i * 0.3, 0));
      const size = datum.size * (0.35 + 0.65 * fade);
      _dummy.scale.set(size, size * 0.62, size);
      _dummy.updateMatrix();
      this.sparks.setMatrixAt(i, _dummy.matrix);
      _ringColor.copy(datum.color).multiplyScalar(fade);
      this.sparks.setColorAt(i, _ringColor);
    }
    this.rings.instanceMatrix.needsUpdate = true;
    if (this.rings.instanceColor) this.rings.instanceColor.needsUpdate = true;
    this.sparks.instanceMatrix.needsUpdate = true;
    if (this.sparks.instanceColor) this.sparks.instanceColor.needsUpdate = true;
  }

  updateTrails(
    positions: Float32Array,
    active: Uint8Array,
    targets: Array<TrailTarget | null>,
  ): void {
    for (let t = 0; t < TRAIL_COUNT; t += 1) {
      const trail = this.trails[t];
      if (!trail) continue;
      const target = targets[t] ?? null;
      const positionAttr = trail.geometry.getAttribute('position') as THREE.BufferAttribute;
      const colorAttr = trail.geometry.getAttribute('color') as THREE.BufferAttribute;
      const posArray = positionAttr.array as Float32Array;
      const colArray = colorAttr.array as Float32Array;

      if (!target || !active[target.index]) {
        if (trail.initialized) {
          posArray.fill(0);
          colArray.fill(0);
          positionAttr.needsUpdate = true;
          colorAttr.needsUpdate = true;
          trail.initialized = false;
          trail.index = -1;
        }
        continue;
      }

      const px = positions[target.index * 3] ?? 0;
      const py = positions[target.index * 3 + 1] ?? -200;
      const pz = positions[target.index * 3 + 2] ?? 0;
      if (!trail.initialized || trail.index !== target.index) {
        trail.index = target.index;
        trail.initialized = true;
        trail.color.set(target.color);
        for (let j = 0; j < TRAIL_POINTS; j += 1) trail.points[j]?.set(px, py, pz);
      } else {
        for (let j = 0; j < TRAIL_POINTS - 1; j += 1) {
          const a = trail.points[j];
          const b = trail.points[j + 1];
          if (a && b) a.copy(b);
        }
        trail.points[TRAIL_POINTS - 1]?.set(px, py, pz);
      }

      for (let j = 0; j < TRAIL_POINTS; j += 1) {
        const point = trail.points[j];
        const prev = trail.points[Math.max(0, j - 1)];
        const next = trail.points[Math.min(TRAIL_POINTS - 1, j + 1)];
        if (!point || !prev || !next) continue;
        _tangent.subVectors(next, prev);
        if (_tangent.lengthSq() < 1e-8) _tangent.set(0, -1, 0);
        _tangent.normalize();
        _side.crossVectors(_tangent, _up);
        if (_side.lengthSq() < 1e-5) _side.set(1, 0, 0);
        _side.normalize();
        const f = j / (TRAIL_POINTS - 1);
        const halfWidth = trail.width * Math.pow(f, 0.7) * 0.5;
        const idx = j * 2 * 3;
        posArray[idx] = point.x - _side.x * halfWidth;
        posArray[idx + 1] = point.y - _side.y * halfWidth;
        posArray[idx + 2] = point.z - _side.z * halfWidth;
        posArray[idx + 3] = point.x + _side.x * halfWidth;
        posArray[idx + 4] = point.y + _side.y * halfWidth;
        posArray[idx + 5] = point.z + _side.z * halfWidth;
        const shade = Math.pow(f, 1.25) * 0.9;
        colArray[idx] = trail.color.r * shade;
        colArray[idx + 1] = trail.color.g * shade;
        colArray[idx + 2] = trail.color.b * shade;
        colArray[idx + 3] = trail.color.r * shade;
        colArray[idx + 4] = trail.color.g * shade;
        colArray[idx + 5] = trail.color.b * shade;
      }
      positionAttr.needsUpdate = true;
      colorAttr.needsUpdate = true;
    }
  }

  clear(): void {
    for (let i = 0; i < RING_POOL; i += 1) {
      const datum = this.ringData[i];
      if (datum) datum.active = false;
      _dummy.position.set(0, -200, 0);
      _dummy.scale.set(0.0001, 0.0001, 0.0001);
      _dummy.updateMatrix();
      this.rings.setMatrixAt(i, _dummy.matrix);
      this.rings.setColorAt(i, _ringColor.setRGB(0, 0, 0));
    }
    for (let i = 0; i < SPARK_POOL; i += 1) {
      const datum = this.sparkData[i];
      if (datum) datum.active = false;
      this.sparks.setMatrixAt(i, _dummy.matrix);
      this.sparks.setColorAt(i, _ringColor.setRGB(0, 0, 0));
    }
    for (const trail of this.trails) {
      trail.initialized = false;
      trail.index = -1;
      (trail.geometry.getAttribute('color') as THREE.BufferAttribute).array.fill(0);
      (trail.geometry.getAttribute('position') as THREE.BufferAttribute).array.fill(0);
    }
    this.rings.instanceMatrix.needsUpdate = true;
    this.sparks.instanceMatrix.needsUpdate = true;
    if (this.rings.instanceColor) this.rings.instanceColor.needsUpdate = true;
    if (this.sparks.instanceColor) this.sparks.instanceColor.needsUpdate = true;
  }

  dispose(): void {
    this.group.traverse((child) => {
      if (child instanceof THREE.Mesh) {
        child.geometry.dispose();
        const materials = Array.isArray(child.material) ? child.material : [child.material];
        materials.forEach((material) => material.dispose());
      }
    });
    this.group.removeFromParent();
    this.group.clear();
  }
}
