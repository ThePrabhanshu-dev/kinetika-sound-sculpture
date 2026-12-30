import * as THREE from 'three';

/**
 * Matte studio cyclorama, acoustic baffle floor and a restrained contact grid.
 * The sweep is a lathed cove that rises from the floor into a dark gallery wall.
 */
export class StageEnvironment {
  readonly group = new THREE.Group();
  private geometries: THREE.BufferGeometry[] = [];
  private materials: THREE.Material[] = [];

  constructor() {
    this.group.name = 'stage-environment';

    // Generous cove radius keeps every camera director mode (up to 42 units
    // from the sculpture centre) comfortably inside the studio walls.
    const sweepProfile: THREE.Vector2[] = [
      new THREE.Vector2(72, -0.02),
      new THREE.Vector2(64, 0.5),
      new THREE.Vector2(58, 4.2),
      new THREE.Vector2(54, 12),
      new THREE.Vector2(52, 30),
      new THREE.Vector2(52, 74),
    ];
    const sweepGeometry = new THREE.LatheGeometry(sweepProfile, 96);
    const sweepMaterial = new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      depthWrite: true,
      uniforms: {
        uLow: { value: new THREE.Color('#0a0b0d') },
        uHigh: { value: new THREE.Color('#15171b') },
        uHorizon: { value: new THREE.Color('#0d0f12') },
      },
      vertexShader: `
        varying vec3 vWorld;
        varying float vHeight;
        void main() {
          vec4 world = modelMatrix * vec4(position, 1.0);
          vWorld = world.xyz;
          vHeight = position.y;
          gl_Position = projectionMatrix * viewMatrix * world;
        }
      `,
      fragmentShader: `
        uniform vec3 uLow;
        uniform vec3 uHigh;
        uniform vec3 uHorizon;
        varying vec3 vWorld;
        varying float vHeight;
        void main() {
          float h = smoothstep(-0.5, 18.0, vHeight);
          vec3 base = mix(uLow, uHigh, h);
          float horizon = exp(-pow((vHeight - 1.6) / 3.2, 2.0));
          base = mix(base, uHorizon, horizon * 0.45);
          float radial = clamp(length(vWorld.xz) / 34.0, 0.0, 1.0);
          base *= 0.82 + 0.18 * (1.0 - radial * radial);
          gl_FragColor = vec4(base, 1.0);
        }
      `,
    });
    const sweep = new THREE.Mesh(sweepGeometry, sweepMaterial);
    sweep.name = 'cyclorama-sweep';
    this.group.add(sweep);
    this.geometries.push(sweepGeometry);
    this.materials.push(sweepMaterial);

    const floorGeometry = new THREE.CircleGeometry(68, 96);
    floorGeometry.rotateX(-Math.PI / 2);
    const floorMaterial = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#070a0e'),
      roughness: 1,
      metalness: 0,
      envMapIntensity: 0.1,
    });
    const floor = new THREE.Mesh(floorGeometry, floorMaterial);
    floor.position.y = 0.002;
    floor.receiveShadow = true;
    floor.name = 'acoustic-floor';
    this.group.add(floor);
    this.geometries.push(floorGeometry);
    this.materials.push(floorMaterial);

    // Soft contact grid: neutral grey, low opacity, never emissive.
    const grid = new THREE.GridHelper(36, 72, 0x4a4e56, 0x2c3037);
    grid.position.y = 0.008;
    const gridMaterial = grid.material as THREE.Material;
    gridMaterial.transparent = true;
    gridMaterial.opacity = 0.22;
    gridMaterial.depthWrite = false;
    this.group.add(grid);
    this.geometries.push(grid.geometry);
    // GridHelper owns its material; track the array materials.
    this.materials.push(...(Array.isArray(grid.material) ? grid.material : [grid.material]));

    // Acoustic baffle inlay: matte dark-steel rings and hairline seams.
    const ringMaterial = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#20242a'),
      roughness: 0.66,
      metalness: 0.55,
      envMapIntensity: 0.55,
    });
    this.materials.push(ringMaterial);
    for (const radius of [8.4, 8.52, 12.0]) {
      const ringGeometry = new THREE.RingGeometry(radius, radius + 0.055, 128);
      ringGeometry.rotateX(-Math.PI / 2);
      const ring = new THREE.Mesh(ringGeometry, ringMaterial);
      ring.position.y = 0.012;
      ring.receiveShadow = false;
      this.group.add(ring);
      this.geometries.push(ringGeometry);
    }

    const seamMaterial = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#070809'),
      transparent: true,
      opacity: 0.6,
    });
    this.materials.push(seamMaterial);
    for (let i = 0; i < 24; i += 1) {
      const angle = (i / 24) * Math.PI * 2;
      const geometry = new THREE.PlaneGeometry(0.035, i % 2 === 0 ? 5.4 : 2.2);
      geometry.rotateX(-Math.PI / 2);
      const seam = new THREE.Mesh(geometry, seamMaterial);
      const radius = i % 2 === 0 ? 11.25 : 13.4;
      seam.position.set(Math.cos(angle) * radius, 0.011, Math.sin(angle) * radius);
      seam.rotation.y = -angle;
      this.group.add(seam);
      this.geometries.push(geometry);
    }

    // Subtle preset-independent brass datum marks on the floor edge.
    const datumMaterial = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#9e7f45'),
      roughness: 0.34,
      metalness: 0.9,
    });
    this.materials.push(datumMaterial);
    for (let i = 0; i < 4; i += 1) {
      const geometry = new THREE.BoxGeometry(0.22, 0.014, 0.035);
      const mark = new THREE.Mesh(geometry, datumMaterial);
      const angle = (i / 4) * Math.PI * 2 + Math.PI / 4;
      mark.position.set(Math.cos(angle) * 8.46, 0.02, Math.sin(angle) * 8.46);
      mark.rotation.y = -angle;
      this.group.add(mark);
      this.geometries.push(geometry);
    }
  }

  dispose(): void {
    this.geometries.forEach((geometry) => geometry.dispose());
    this.materials.forEach((material) => material.dispose());
    this.geometries = [];
    this.materials = [];
    this.group.clear();
  }
}
