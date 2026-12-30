import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { ACCENT, MATERIALS } from '../core/Constants';
import { pitchLengthFactor } from '../core/MusicTheory';
import type { MaterialId, MusicalScaleId, SculptureDocument, SculpturePart } from '../core/types';
import type { MaterialLibrary } from './MaterialLibrary';

export interface TrimeshData {
  vertices: Float32Array;
  indices: Uint32Array;
}

type ReactiveMaterial = THREE.MeshStandardMaterial | THREE.MeshPhysicalMaterial;

interface PartVisual {
  group: THREE.Group;
  reactive: ReactiveMaterial[];
  flash: number;
  flashColor: THREE.Color;
}

export const PENDULUM_REST_ANGLE = 0.36;
const TRACK_SEGMENTS = 30;
const HELIX_SEGMENTS_PER_TURN = 32;
const FUNNEL_SEGMENTS = 44;
const FUNNEL_RINGS = 9;

export function chimeLength(part: SculpturePart, rootMidi: number, scaleId: MusicalScaleId): number {
  return 1.8 * pitchLengthFactor(rootMidi, scaleId, part.scaleDegree, part.octaveOffset) * part.scale.z;
}

export function pendulumEffective(part: SculpturePart): { length: number; bobRadius: number } {
  return {
    length: Math.max(0.3, (part.pendulumLength ?? 2.4) * part.scale.y),
    bobRadius: 0.24 * ((part.scale.x + part.scale.z) / 2),
  };
}

export function pinwheelEffective(part: SculpturePart): { radial: number; thickness: number } {
  return {
    radial: (part.scale.x + part.scale.y) / 2,
    thickness: part.scale.z,
  };
}

export function quaternionFromPart(part: SculpturePart): THREE.Quaternion {
  return new THREE.Quaternion().setFromEuler(new THREE.Euler(part.rotation.x, part.rotation.y, part.rotation.z, 'XYZ'));
}

/** Initial pose of the pendulum bob in world space. Shared by the mesh factory and physics world. */
export function pendulumInitialPose(part: SculpturePart): { position: THREE.Vector3; quaternion: THREE.Quaternion } {
  const { length } = pendulumEffective(part);
  const pivot = new THREE.Vector3(part.position.x, part.position.y, part.position.z);
  const pivotQ = quaternionFromPart(part);
  const swing = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), PENDULUM_REST_ANGLE);
  const localOffset = new THREE.Vector3(0, -length, 0).applyQuaternion(swing);
  const position = pivot.clone().add(localOffset.applyQuaternion(pivotQ));
  const quaternion = pivotQ.clone().multiply(swing);
  return { position, quaternion };
}

function addQuad(indices: number[], a: number, b: number, c: number, d: number): void {
  // a -> b is lateral, a -> c is along the path.
  indices.push(a, c, b, b, c, d);
}

/** Dual-rail track. The same arrays are used by Three.js and the Rapier trimesh. */
export function buildRailTrimeshData(part: SculpturePart): TrimeshData {
  const sx = part.scale.x;
  const sy = part.scale.y;
  const sz = part.scale.z;
  const angle = part.railArcAngle ?? 0.55;
  const radiusBase = part.railArcRadius ?? 5.8;
  const curved = Math.abs(angle) >= 0.08;
  const radius = radiusBase * ((sx + sz) / 2);
  const arcLength = curved ? radius * Math.abs(angle) : 3.2 * sz;
  const drop = curved
    ? Math.min(1.3, Math.max(0.32, 0.24 * arcLength)) * sy
    : 0.76 * sy;
  const curl = curved ? Math.cos(angle / 2) : 0;
  const halfGap = 0.17 * sx;
  const railHalf = 0.046 * sx;
  const railHeight = 0.032 * sy;

  const path = (u: number): { x: number; y: number; z: number } => {
    if (!curved) {
      return { x: 0, y: drop / 2 - u * drop, z: -arcLength / 2 + u * arcLength };
    }
    const theta = (u - 0.5) * angle;
    return {
      x: radius * (Math.cos(theta) - curl),
      y: drop / 2 - u * drop,
      z: radius * Math.sin(theta),
    };
  };

  const vertices: number[] = [];
  const indices: number[] = [];
  const c: Array<[number, number]> = [
    [-railHalf, railHeight],
    [railHalf, railHeight],
    [railHalf, -railHeight],
    [-railHalf, -railHeight],
  ];

  for (const side of [-1, 1]) {
    const startVertex = vertices.length / 3;
    for (let i = 0; i <= TRACK_SEGMENTS; i += 1) {
      const u = i / TRACK_SEGMENTS;
      const p = path(u);
      for (const [dx, dy] of c) {
        vertices.push(p.x + side * halfGap + dx, p.y + dy, p.z);
      }
    }
    for (let i = 0; i < TRACK_SEGMENTS; i += 1) {
      const a = startVertex + i * 4;
      const n = a + 4;
      addQuad(indices, a + 0, a + 1, n + 0, n + 1); // top
      addQuad(indices, a + 2, a + 3, n + 2, n + 3); // bottom
      addQuad(indices, a + 1, a + 2, n + 1, n + 2); // outer side
      addQuad(indices, a + 3, a + 0, n + 3, n + 0); // inner side
    }
    // End caps
    const last = startVertex + TRACK_SEGMENTS * 4;
    indices.push(startVertex + 0, startVertex + 1, startVertex + 2, startVertex + 0, startVertex + 2, startVertex + 3);
    indices.push(last + 0, last + 2, last + 1, last + 0, last + 3, last + 2);
  }

  return { vertices: new Float32Array(vertices), indices: new Uint32Array(indices) };
}

/** Ribbon chute following a parametric helix, with low guide lips along both edges. */
export function buildHelixTrimeshData(part: SculpturePart): TrimeshData {
  const turns = Math.max(0.5, Math.min(3, part.helixTurns ?? 1.5));
  const avgXZ = (part.scale.x + part.scale.z) / 2;
  const radius = 1.35 * avgXZ;
  const halfWidth = 0.34 * avgXZ;
  const halfThickness = 0.036 * part.scale.y;
  const lipHeight = 0.2 * Math.max(0.65, part.scale.y);
  const lipThickness = 0.045 * avgXZ;
  const drop = 3.0 * part.scale.y;
  const segments = Math.max(36, Math.ceil(turns * HELIX_SEGMENTS_PER_TURN));

  // Closed U-channel profile in the (radial, vertical) plane. The winding gives
  // outward normals for the top deck, inner guide lips, lip tops and underside.
  const profile: Array<[number, number]> = [
    [-halfWidth, halfThickness],
    [halfWidth, halfThickness],
    [halfWidth, halfThickness + lipHeight],
    [halfWidth + lipThickness, halfThickness + lipHeight],
    [halfWidth + lipThickness, -halfThickness],
    [-halfWidth - lipThickness, -halfThickness],
    [-halfWidth - lipThickness, halfThickness + lipHeight],
    [-halfWidth, halfThickness + lipHeight],
  ];
  const stride = profile.length;
  const vertices: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= segments; i += 1) {
    const u = i / segments;
    const theta = u * turns * Math.PI * 2;
    const cos = Math.cos(theta);
    const sin = Math.sin(theta);
    const cx = radius * cos;
    const cz = radius * sin;
    const cy = drop / 2 - u * drop;
    for (const [lateral, dy] of profile) {
      vertices.push(cx + cos * lateral, cy + dy, cz + sin * lateral);
    }
  }
  for (let i = 0; i < segments; i += 1) {
    const a = i * stride;
    const n = a + stride;
    for (let k = 0; k < stride; k += 1) {
      const k1 = (k + 1) % stride;
      addQuad(indices, a + k, a + k1, n + k, n + k1);
    }
  }

  return { vertices: new Float32Array(vertices), indices: new Uint32Array(indices) };
}

/** Concave conical funnel with an open central drop hole. */
export function buildFunnelTrimeshData(part: SculpturePart): TrimeshData {
  const avgXZ = (part.scale.x + part.scale.z) / 2;
  const innerRadius = 0.28 * avgXZ;
  const outerRadius = 1.65 * avgXZ;
  const depth = 0.95 * part.scale.y;
  const vertices: number[] = [];
  const indices: number[] = [];

  for (let j = 0; j <= FUNNEL_RINGS; j += 1) {
    const s = j / FUNNEL_RINGS;
    const r = innerRadius + (outerRadius - innerRadius) * s;
    const y = -depth / 2 + depth * Math.pow(s, 1.75);
    for (let i = 0; i <= FUNNEL_SEGMENTS; i += 1) {
      const theta = (i / FUNNEL_SEGMENTS) * Math.PI * 2;
      vertices.push(Math.cos(theta) * r, y, Math.sin(theta) * r);
    }
  }
  const stride = FUNNEL_SEGMENTS + 1;
  for (let j = 0; j < FUNNEL_RINGS; j += 1) {
    for (let i = 0; i < FUNNEL_SEGMENTS; i += 1) {
      const a = j * stride + i;
      const b = a + 1;
      const c = a + stride;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }
  return { vertices: new Float32Array(vertices), indices: new Uint32Array(indices) };
}

export function funnelDimensions(part: SculpturePart): { innerRadius: number; outerRadius: number; depth: number } {
  const avgXZ = (part.scale.x + part.scale.z) / 2;
  return { innerRadius: 0.28 * avgXZ, outerRadius: 1.65 * avgXZ, depth: 0.95 * part.scale.y };
}

/** Builds procedural meshes and keeps their emissive flash materials. */
export class PartMeshFactory {
  private visuals = new Map<string, PartVisual>();
  private indicatorMaterials = new Map<string, THREE.MeshBasicMaterial[]>();

  constructor(private readonly library: MaterialLibrary) {}

  private reactive(id: MaterialId, bucket: ReactiveMaterial[]): ReactiveMaterial {
    const material = this.library.create(id);
    bucket.push(material);
    return material;
  }

  private mesh(
    group: THREE.Group,
    part: SculpturePart,
    geometry: THREE.BufferGeometry,
    material: THREE.Material,
    castShadow = true,
  ): THREE.Mesh {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.castShadow = castShadow;
    mesh.receiveShadow = true;
    mesh.userData.partId = part.id;
    group.add(mesh);
    return mesh;
  }

  create(part: SculpturePart, doc: SculptureDocument): THREE.Group {
    const group = new THREE.Group();
    group.name = part.id;
    group.userData.partId = part.id;
    const reactive: ReactiveMaterial[] = [];
    const accent = (id: MaterialId, tweak?: (material: ReactiveMaterial) => void): ReactiveMaterial => {
      const material = this.library.create(id);
      if (tweak) tweak(material);
      return material;
    };

    switch (part.type) {
      case 'emitter': {
        group.position.set(part.position.x, part.position.y, part.position.z);
        group.rotation.set(part.rotation.x, part.rotation.y, part.rotation.z);
        group.scale.set(part.scale.x, part.scale.y, part.scale.z);
        const body = this.reactive(part.material, reactive);
        const housing = new THREE.CylinderGeometry(0.205, 0.235, 0.54, 36);
        housing.rotateX(Math.PI / 2);
        this.mesh(group, part, housing, body).position.z = -0.1;
        const rear = new THREE.CylinderGeometry(0.245, 0.245, 0.08, 36);
        rear.rotateX(Math.PI / 2);
        const rearMat = accent('steel', (m) => {
          m.color.set('#2c3036');
          m.roughness = 0.4;
        });
        this.mesh(group, part, rear, rearMat).position.z = -0.4;
        const nozzle = new THREE.TorusGeometry(0.2, 0.036, 12, 40);
        this.mesh(group, part, nozzle, accent('brass')).position.z = 0.2;
        const bore = new THREE.CylinderGeometry(0.145, 0.145, 0.16, 28, 1, true);
        bore.rotateX(Math.PI / 2);
        const boreMat = accent('steel', (m) => {
          m.color.set('#0d0e10');
          m.roughness = 0.8;
        });
        this.mesh(group, part, bore, boreMat, false).position.z = 0.145;
        const bracket = new RoundedBoxGeometry(0.46, 0.1, 0.34, 2, 0.025);
        this.mesh(group, part, bracket, rearMat).position.set(0, -0.255, -0.08);
        // Vermilion signal accent: active emitter ring and status lamp. A small
        // HDR lift lets only these rings cross the bloom threshold.
        const signal = new THREE.MeshBasicMaterial({
          color: new THREE.Color(ACCENT).multiplyScalar(1.45),
          toneMapped: false,
        });
        const halo = new THREE.TorusGeometry(0.214, 0.013, 8, 40);
        this.mesh(group, part, halo, signal, false).position.z = 0.255;
        const lamp = new THREE.BoxGeometry(0.15, 0.018, 0.055);
        this.mesh(group, part, lamp, signal, false).position.set(0, 0.228, -0.04);
        this.indicatorMaterials.set(part.id, [signal]);
        break;
      }
      case 'chime_bar': {
        group.position.set(part.position.x, part.position.y, part.position.z);
        group.rotation.set(part.rotation.x, part.rotation.y, part.rotation.z);
        group.scale.set(part.scale.x, part.scale.y, part.scale.z);
        const baseLength = 1.8 * pitchLengthFactor(doc.rootMidi, doc.scale, part.scaleDegree, part.octaveOffset);
        const geometry = new RoundedBoxGeometry(0.34, 0.09, baseLength, 3, 0.022);
        this.mesh(group, part, geometry, this.reactive(part.material, reactive));
        // Nodal suspension studs at 22.4% of the bar length.
        const studGeometry = new THREE.CylinderGeometry(0.036, 0.036, 0.035, 16);
        const studMat = accent('brass', (m) => {
          if (part.material === 'brass') m.color.set('#8a6d3a');
        });
        for (const z of [-baseLength * 0.276, baseLength * 0.276]) {
          this.mesh(group, part, studGeometry, studMat, false).position.set(0, -0.055, z);
        }
        break;
      }
      case 'glass_plate': {
        group.position.set(part.position.x, part.position.y, part.position.z);
        group.rotation.set(part.rotation.x, part.rotation.y, part.rotation.z);
        group.scale.set(part.scale.x, part.scale.y, part.scale.z);
        const slab = new RoundedBoxGeometry(2.4, 0.08, 1.7, 4, 0.034);
        this.mesh(group, part, slab, this.reactive('glass', reactive));
        const screwGeometry = new THREE.CylinderGeometry(0.03, 0.03, 0.018, 18);
        const screwMat = accent('brass');
        for (const x of [-1.02, 1.02]) {
          for (const z of [-0.7, 0.7]) {
            this.mesh(group, part, screwGeometry, screwMat, false).position.set(x, 0.045, z);
          }
        }
        break;
      }
      case 'bumper_drum': {
        const avg = (part.scale.x + part.scale.z) / 2;
        group.position.set(part.position.x, part.position.y, part.position.z);
        group.rotation.set(part.rotation.x, part.rotation.y, part.rotation.z);
        group.scale.set(avg, part.scale.y, avg);
        const shell = new THREE.CylinderGeometry(0.64, 0.7, 0.34, 48, 1, false);
        const shellMat = this.reactive(part.material, reactive);
        this.mesh(group, part, shell, shellMat).position.y = -0.01;
        const head = new THREE.CylinderGeometry(0.59, 0.62, 0.04, 48);
        const headMat = this.reactive(part.material, reactive);
        this.mesh(group, part, head, headMat).position.y = 0.172;
        const hoop = new THREE.TorusGeometry(0.615, 0.035, 12, 64);
        hoop.rotateX(Math.PI / 2);
        const hoopMat = accent('brass');
        this.mesh(group, part, hoop, hoopMat).position.y = 0.176;
        const bottomHoop = new THREE.TorusGeometry(0.67, 0.03, 10, 64);
        bottomHoop.rotateX(Math.PI / 2);
        this.mesh(group, part, bottomHoop, hoopMat).position.y = -0.165;
        const lug = new THREE.CylinderGeometry(0.022, 0.022, 0.24, 10);
        const lugMat = accent('steel');
        for (let i = 0; i < 8; i += 1) {
          const a = (i / 8) * Math.PI * 2;
          this.mesh(group, part, lug, lugMat, false).position.set(Math.cos(a) * 0.66, -0.01, Math.sin(a) * 0.66);
        }
        break;
      }
      case 'spring_trampoline': {
        group.position.set(part.position.x, part.position.y, part.position.z);
        group.rotation.set(part.rotation.x, part.rotation.y, part.rotation.z);
        group.scale.set(part.scale.x, part.scale.y, part.scale.z);
        const frame = new RoundedBoxGeometry(1.5, 0.11, 1.1, 2, 0.038);
        const frameMat = accent('steel', (m) => {
          m.color.set('#363b42');
        });
        this.mesh(group, part, frame, frameMat).position.y = -0.024;
        const mat = new RoundedBoxGeometry(1.34, 0.07, 0.94, 4, 0.03);
        this.mesh(group, part, mat, this.reactive(part.material, reactive)).position.y = 0.064;
        const springGeometry = new THREE.TorusGeometry(0.07, 0.018, 8, 20);
        const springMat = accent('brass');
        for (const x of [-0.6, 0.6]) {
          for (const z of [-0.43, 0.43]) {
            const spring = this.mesh(group, part, springGeometry, springMat, false);
            spring.position.set(x, 0.04, z);
            spring.rotation.x = Math.PI / 2;
          }
        }
        break;
      }
      case 'brass_rail': {
        group.position.set(part.position.x, part.position.y, part.position.z);
        group.rotation.set(part.rotation.x, part.rotation.y, part.rotation.z);
        const data = buildRailTrimeshData(part);
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', new THREE.BufferAttribute(data.vertices, 3));
        geometry.setIndex(new THREE.BufferAttribute(data.indices, 1));
        geometry.computeVertexNormals();
        const material = this.reactive(part.material, reactive);
        material.side = THREE.DoubleSide;
        this.mesh(group, part, geometry, material);
        break;
      }
      case 'helical_ramp': {
        group.position.set(part.position.x, part.position.y, part.position.z);
        group.rotation.set(part.rotation.x, part.rotation.y, part.rotation.z);
        const data = buildHelixTrimeshData(part);
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', new THREE.BufferAttribute(data.vertices, 3));
        geometry.setIndex(new THREE.BufferAttribute(data.indices, 1));
        geometry.computeVertexNormals();
        const material = this.reactive(part.material, reactive);
        material.side = THREE.DoubleSide;
        this.mesh(group, part, geometry, material);
        break;
      }
      case 'funnel_vortex': {
        group.position.set(part.position.x, part.position.y, part.position.z);
        group.rotation.set(part.rotation.x, part.rotation.y, part.rotation.z);
        const data = buildFunnelTrimeshData(part);
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', new THREE.BufferAttribute(data.vertices, 3));
        geometry.setIndex(new THREE.BufferAttribute(data.indices, 1));
        geometry.computeVertexNormals();
        const material = this.reactive(part.material, reactive);
        material.side = THREE.DoubleSide;
        this.mesh(group, part, geometry, material);
        const dims = funnelDimensions(part);
        const ringMat = accent('brass', (m) => {
          if (part.material === 'brass') m.color.set('#b8904c');
        });
        const rim = new THREE.TorusGeometry(dims.outerRadius, 0.045 * ((part.scale.x + part.scale.z) / 2), 12, 72);
        rim.rotateX(Math.PI / 2);
        this.mesh(group, part, rim, ringMat).position.y = dims.depth / 2;
        const lip = new THREE.TorusGeometry(dims.innerRadius, 0.028 * ((part.scale.x + part.scale.z) / 2), 10, 48);
        lip.rotateX(Math.PI / 2);
        this.mesh(group, part, lip, ringMat).position.y = -dims.depth / 2;
        break;
      }
      case 'pendulum_mallet': {
        const { length, bobRadius } = pendulumEffective(part);
        const pose = pendulumInitialPose(part);
        group.position.copy(pose.position);
        group.quaternion.copy(pose.quaternion);
        const bobMaterial = this.reactive(part.material, reactive);
        this.mesh(group, part, new THREE.SphereGeometry(bobRadius, 36, 24), bobMaterial);
        const rodMat = accent('steel');
        const rod = new THREE.CylinderGeometry(0.042, 0.042, length, 14);
        this.mesh(group, part, rod, rodMat).position.y = length / 2;
        const collar = new THREE.CylinderGeometry(0.17, 0.17, 0.36, 28);
        collar.rotateX(Math.PI / 2);
        this.mesh(group, part, collar, accent('brass')).position.y = length;
        const cap = new THREE.SphereGeometry(0.075, 18, 12);
        this.mesh(group, part, cap, accent('brass')).position.y = length + 0.06;
        break;
      }
      case 'pinwheel_gate': {
        const { radial, thickness } = pinwheelEffective(part);
        group.position.set(part.position.x, part.position.y, part.position.z);
        group.rotation.set(part.rotation.x, part.rotation.y, part.rotation.z);
        group.scale.set(radial, radial, thickness);
        const bladeMat = this.reactive(part.material, reactive);
        const bladeGeometry = new RoundedBoxGeometry(0.86, 0.2, 0.065, 3, 0.024);
        for (let k = 0; k < 4; k += 1) {
          const angle = (k * Math.PI) / 2;
          const blade = this.mesh(group, part, bladeGeometry, bladeMat);
          blade.position.set(Math.cos(angle) * 0.56, Math.sin(angle) * 0.56, 0);
          blade.rotation.z = angle;
        }
        const hub = new THREE.CylinderGeometry(0.18, 0.18, 0.3, 30);
        hub.rotateX(Math.PI / 2);
        const hubMat = accent('steel', (m) => {
          m.color.set('#333840');
        });
        this.mesh(group, part, hub, hubMat);
        const pin = new THREE.CylinderGeometry(0.052, 0.052, 0.4, 18);
        pin.rotateX(Math.PI / 2);
        this.mesh(group, part, pin, accent('brass'));
        for (const z of [-0.17, 0.17]) {
          const bearing = new THREE.TorusGeometry(0.125, 0.024, 8, 30);
          this.mesh(group, part, bearing, accent('brass'), false).position.z = z;
        }
        break;
      }
      case 'magnetic_well': {
        group.position.set(part.position.x, part.position.y, part.position.z);
        group.rotation.set(part.rotation.x, part.rotation.y, part.rotation.z);
        group.scale.set(part.scale.x, part.scale.y, part.scale.z);
        const ringMat = this.reactive(part.material, reactive);
        const ringA = new THREE.TorusGeometry(0.62, 0.055, 12, 64);
        ringA.rotateX(Math.PI / 2);
        this.mesh(group, part, ringA, ringMat);
        const ringB = new THREE.TorusGeometry(0.62, 0.032, 10, 64);
        ringB.rotateY(Math.PI / 2);
        this.mesh(group, part, ringB, ringMat);
        const ringC = new THREE.TorusGeometry(0.62, 0.022, 8, 64);
        this.mesh(group, part, ringC, ringMat);
        const coreMat = this.reactive(part.material, reactive);
        this.mesh(group, part, new THREE.SphereGeometry(0.15, 28, 18), coreMat);
        const hubRing = new THREE.TorusGeometry(0.25, 0.025, 8, 36);
        hubRing.rotateX(Math.PI / 2);
        this.mesh(group, part, hubRing, accent('brass'), false);
        break;
      }
      case 'absorber_sink': {
        group.position.set(part.position.x, part.position.y, part.position.z);
        group.rotation.set(part.rotation.x, part.rotation.y, part.rotation.z);
        group.scale.set(part.scale.x, part.scale.y, part.scale.z);
        const trayMat = accent('steel', (m) => {
          m.color.set('#2a2e34');
          m.roughness = 0.5;
          m.metalness = 0.7;
        });
        const base = new RoundedBoxGeometry(2.0, 0.12, 0.9, 2, 0.03);
        this.mesh(group, part, base, trayMat);
        const linerMat = accent(part.material, (m) => {
          m.color.set('#0d0f12');
          m.roughness = 0.92;
          m.metalness = 0.05;
        });
        const liner = new RoundedBoxGeometry(1.82, 0.05, 0.72, 2, 0.02);
        this.mesh(group, part, liner, linerMat).position.y = 0.075;
        const wallLong = new THREE.BoxGeometry(2.0, 0.34, 0.07);
        const wallShort = new THREE.BoxGeometry(0.07, 0.34, 0.84);
        this.mesh(group, part, wallLong, trayMat).position.set(0, 0.14, -0.44);
        this.mesh(group, part, wallShort, trayMat).position.set(-0.975, 0.14, 0);
        this.mesh(group, part, wallShort, trayMat).position.set(0.975, 0.14, 0);
        this.mesh(group, part, wallLong, trayMat).position.set(0, 0.02, 0.44);
        const hinge = new RoundedBoxGeometry(0.16, 0.12, 0.94, 2, 0.025);
        this.mesh(group, part, hinge, accent('brass')).position.set(-1.02, 0.05, 0);
        break;
      }
    }

    this.visuals.set(part.id, {
      group,
      reactive,
      flash: 0,
      flashColor: new THREE.Color('#fff3d6'),
    });
    return group;
  }

  pulsePart(partId: string, color: THREE.ColorRepresentation, energy: number): void {
    const visual = this.visuals.get(partId);
    if (!visual) return;
    visual.flash = Math.min(3.5, Math.max(visual.flash, energy));
    visual.flashColor.set(color);
  }

  setEmitterActive(partId: string, active: boolean): void {
    this.indicatorMaterials.get(partId)?.forEach((material) => {
      material.color.set(active ? ACCENT : '#3a3d42');
      if (active) material.color.multiplyScalar(1.45);
    });
  }

  updateFlash(dt: number): void {
    const decay = Math.exp(-dt / 0.16);
    for (const visual of this.visuals.values()) {
      if (visual.flash > 0.004) {
        visual.flash *= decay;
        for (const material of visual.reactive) {
          material.emissive.copy(visual.flashColor);
          material.emissiveIntensity = visual.flash;
        }
      } else if (visual.flash !== 0) {
        visual.flash = 0;
        for (const material of visual.reactive) {
          material.emissiveIntensity = 0;
        }
      }
    }
  }

  getGroup(partId: string): THREE.Group | undefined {
    return this.visuals.get(partId)?.group;
  }

  disposePart(partId: string): void {
    const visual = this.visuals.get(partId);
    if (visual) {
      visual.group.traverse((child) => {
        if (child instanceof THREE.Mesh) {
          child.geometry.dispose();
          const materials = Array.isArray(child.material) ? child.material : [child.material];
          materials.forEach((material) => material.dispose());
        }
      });
      visual.group.removeFromParent();
      this.visuals.delete(partId);
    }
    this.indicatorMaterials.delete(partId);
  }

  dispose(): void {
    for (const id of Array.from(this.visuals.keys())) this.disposePart(id);
    this.indicatorMaterials.clear();
  }
}

export function materialSignalColor(id: MaterialId): string {
  return MATERIALS[id].signalColor;
}
