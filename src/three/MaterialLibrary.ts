import * as THREE from 'three';
import { MATERIALS } from '../core/Constants';
import type { MaterialId } from '../core/types';

const SIZE = 512;

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash2(ix: number, iy: number): number {
  const n = Math.sin(ix * 127.1 + iy * 311.7) * 43758.5453;
  return n - Math.floor(n);
}

function smooth(t: number): number {
  return t * t * (3 - 2 * t);
}

function valueNoise(x: number, y: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = smooth(x - ix);
  const fy = smooth(y - iy);
  const a = hash2(ix, iy);
  const b = hash2(ix + 1, iy);
  const c = hash2(ix, iy + 1);
  const d = hash2(ix + 1, iy + 1);
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}

function fbm(x: number, y: number, octaves = 4): number {
  let value = 0;
  let amp = 0.5;
  let freq = 1;
  for (let i = 0; i < octaves; i += 1) {
    value += amp * valueNoise(x * freq, y * freq);
    freq *= 2.03;
    amp *= 0.5;
  }
  return value;
}

function makeCanvas(): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = SIZE;
  canvas.height = SIZE;
  return canvas;
}

function canvasTexture(canvas: HTMLCanvasElement, colorSpace = false): THREE.CanvasTexture {
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = 8;
  texture.colorSpace = colorSpace ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  texture.needsUpdate = true;
  return texture;
}

function streaks(map: ImageData, seed: number, base: number, amp: number, vertical = false): void {
  const rand = mulberry32(seed);
  const { data } = map;
  for (let i = 0; i < SIZE * SIZE; i += 1) {
    const value = base + (rand() - 0.5) * 10;
    data[i * 4] = value;
    data[i * 4 + 1] = value;
    data[i * 4 + 2] = value;
    data[i * 4 + 3] = 255;
  }
  for (let line = 0; line < 340; line += 1) {
    const pos = Math.floor(rand() * SIZE);
    const start = Math.floor(rand() * SIZE);
    const length = 90 + Math.floor(rand() * 380);
    const delta = (rand() - 0.5) * amp * 2;
    for (let step = 0; step < length; step += 1) {
      const u = (start + step) % SIZE;
      const v = pos;
      const x = vertical ? v : u;
      const y = vertical ? u : v;
      const index = (y * SIZE + x) * 4;
      const value = Math.max(0, Math.min(255, data[index]! + delta));
      data[index] = value;
      data[index + 1] = value;
      data[index + 2] = value;
    }
  }
}

function speckle(map: ImageData, seed: number, base: number, amount: number, pits = false): void {
  const rand = mulberry32(seed);
  const { data } = map;
  for (let i = 0; i < SIZE * SIZE; i += 1) {
    const variation = (rand() - 0.5) * 14;
    const value = Math.max(0, Math.min(255, base + variation));
    data[i * 4] = value;
    data[i * 4 + 1] = value;
    data[i * 4 + 2] = value;
    data[i * 4 + 3] = 255;
  }
  for (let n = 0; n < amount; n += 1) {
    const x = Math.floor(rand() * SIZE);
    const y = Math.floor(rand() * SIZE);
    const radius = 1 + Math.floor(rand() * 2);
    const tone = pits ? 110 + rand() * 50 : 245 + rand() * 10;
    for (let dy = -radius; dy <= radius; dy += 1) {
      for (let dx = -radius; dx <= radius; dx += 1) {
        if (dx * dx + dy * dy > radius * radius) continue;
        const px = (x + dx + SIZE) % SIZE;
        const py = (y + dy + SIZE) % SIZE;
        const index = (py * SIZE + px) * 4;
        data[index] = tone;
        data[index + 1] = tone;
        data[index + 2] = tone;
      }
    }
  }
}

function woodMaps(): { color: HTMLCanvasElement; roughness: HTMLCanvasElement; bump: HTMLCanvasElement } {
  const colorCanvas = makeCanvas();
  const colorCtx = colorCanvas.getContext('2d');
  const roughCanvas = makeCanvas();
  const roughCtx = roughCanvas.getContext('2d');
  const bumpCanvas = makeCanvas();
  const bumpCtx = bumpCanvas.getContext('2d');
  if (!colorCtx || !roughCtx || !bumpCtx) return { color: colorCanvas, roughness: roughCanvas, bump: bumpCanvas };
  const color = colorCtx.createImageData(SIZE, SIZE);
  const rough = roughCtx.createImageData(SIZE, SIZE);
  const bump = bumpCtx.createImageData(SIZE, SIZE);
  const dark = [54, 33, 24];
  const mid = [99, 63, 45];
  const light = [142, 94, 64];
  for (let y = 0; y < SIZE; y += 1) {
    for (let x = 0; x < SIZE; x += 1) {
      const warp = fbm(x * 0.008, y * 0.018, 4) * 8.5;
      const longGrain = fbm(x * 0.03 + warp, y * 0.004, 3);
      const ring = Math.sin((y * 0.045 + longGrain * 9 + fbm(x * 0.012, y * 0.012, 2) * 3.5)) * 0.5 + 0.5;
      const fine = fbm(x * 0.25, y * 0.035, 2);
      const t = Math.max(0, Math.min(1, ring * 0.62 + fine * 0.38));
      const a = t < 0.55 ? dark : mid;
      const b = t < 0.55 ? mid : light;
      const k = t < 0.55 ? t / 0.55 : (t - 0.55) / 0.45;
      const r = a[0]! + (b[0]! - a[0]!) * k;
      const g = a[1]! + (b[1]! - a[1]!) * k;
      const bl = a[2]! + (b[2]! - a[2]!) * k;
      const index = (y * SIZE + x) * 4;
      color.data[index] = r;
      color.data[index + 1] = g;
      color.data[index + 2] = bl;
      color.data[index + 3] = 255;
      const roughness = 214 + fine * 34;
      rough.data[index] = roughness;
      rough.data[index + 1] = roughness;
      rough.data[index + 2] = roughness;
      rough.data[index + 3] = 255;
      const bumpValue = 96 + ring * 91 + fine * 50;
      bump.data[index] = bumpValue;
      bump.data[index + 1] = bumpValue;
      bump.data[index + 2] = bumpValue;
      bump.data[index + 3] = 255;
    }
  }
  colorCtx.putImageData(color, 0, 0);
  roughCtx.putImageData(rough, 0, 0);
  bumpCtx.putImageData(bump, 0, 0);
  return { color: colorCanvas, roughness: roughCanvas, bump: bumpCanvas };
}

interface TextureSet {
  roughness: THREE.CanvasTexture;
  bump: THREE.CanvasTexture;
  color?: THREE.CanvasTexture;
}

/** Procedural PBR maps and per-part materials. No external textures are downloaded. */
export class MaterialLibrary {
  private textures = new Map<string, TextureSet>();
  private materials = new Set<THREE.Material>();
  private ownedTextures: THREE.Texture[] = [];

  constructor() {
    this.buildTextures();
  }

  private buildTextures(): void {
    const metalRough = makeCanvas();
    const metalRoughCtx = metalRough.getContext('2d');
    const metalBump = makeCanvas();
    const metalBumpCtx = metalBump.getContext('2d');
    if (metalRoughCtx && metalBumpCtx) {
      const roughMap = metalRoughCtx.createImageData(SIZE, SIZE);
      const bumpMap = metalBumpCtx.createImageData(SIZE, SIZE);
      streaks(roughMap, 11, 236, 26);
      streaks(bumpMap, 29, 128, 34);
      // Subtle long brushed highlights on the bump channel.
      const rand = mulberry32(42);
      for (let line = 0; line < 42; line += 1) {
        const y = Math.floor(rand() * SIZE);
        const tone = 148 + Math.floor(rand() * 36);
        for (let x = 0; x < SIZE; x += 1) {
          const index = (y * SIZE + x) * 4;
          bumpMap.data[index] = tone;
          bumpMap.data[index + 1] = tone;
          bumpMap.data[index + 2] = tone;
        }
      }
      metalRoughCtx.putImageData(roughMap, 0, 0);
      metalBumpCtx.putImageData(bumpMap, 0, 0);
    }
    const brassRough = canvasTexture(metalRough);
    const brassBump = canvasTexture(metalBump);
    this.ownedTextures.push(brassRough, brassBump);
    this.textures.set('brass', { roughness: brassRough, bump: brassBump });

    const steelRoughCanvas = makeCanvas();
    const steelRoughCtx = steelRoughCanvas.getContext('2d');
    if (steelRoughCtx) {
      const map = steelRoughCtx.createImageData(SIZE, SIZE);
      speckle(map, 73, 238, 750);
      // Concentric lathe-like arcs across the surface.
      for (let c = 0; c < 5; c += 1) {
        const cx = (c % 2) * SIZE;
        const cy = Math.floor(c / 2) * (SIZE / 2);
        for (let r = 18; r < 260; r += 7) {
          for (let a = 0; a < 220; a += 1) {
            const x = Math.round(cx + Math.cos(a * 0.03) * r);
            const y = Math.round(cy + Math.sin(a * 0.03) * r * 0.55);
            if (x < 0 || x >= SIZE || y < 0 || y >= SIZE) continue;
            const index = (y * SIZE + x) * 4;
            const value = 228 + ((r * 13 + c * 7) % 19);
            map.data[index] = value;
            map.data[index + 1] = value;
            map.data[index + 2] = value;
          }
        }
      }
      steelRoughCtx.putImageData(map, 0, 0);
    }
    const steelRough = canvasTexture(steelRoughCanvas);
    this.ownedTextures.push(steelRough);
    this.textures.set('steel', { roughness: steelRough, bump: steelRough });

    const glassRoughCanvas = makeCanvas();
    const glassRoughCtx = glassRoughCanvas.getContext('2d');
    const glassBumpCanvas = makeCanvas();
    const glassBumpCtx = glassBumpCanvas.getContext('2d');
    if (glassRoughCtx && glassBumpCtx) {
      const rough = glassRoughCtx.createImageData(SIZE, SIZE);
      const bump = glassBumpCtx.createImageData(SIZE, SIZE);
      const rand = mulberry32(101);
      for (let i = 0; i < SIZE * SIZE; i += 1) {
        const grain = 242 + rand() * 13;
        rough.data[i * 4] = grain;
        rough.data[i * 4 + 1] = grain;
        rough.data[i * 4 + 2] = grain;
        rough.data[i * 4 + 3] = 255;
        const b = 122 + rand() * 12;
        bump.data[i * 4] = b;
        bump.data[i * 4 + 1] = b;
        bump.data[i * 4 + 2] = b;
        bump.data[i * 4 + 3] = 255;
      }
      glassRoughCtx.putImageData(rough, 0, 0);
      glassBumpCtx.putImageData(bump, 0, 0);
    }
    const glassRough = canvasTexture(glassRoughCanvas);
    const glassBump = canvasTexture(glassBumpCanvas);
    this.ownedTextures.push(glassRough, glassBump);
    this.textures.set('glass', { roughness: glassRough, bump: glassBump });

    const ceramicRoughCanvas = makeCanvas();
    const ceramicRoughCtx = ceramicRoughCanvas.getContext('2d');
    const ceramicBumpCanvas = makeCanvas();
    const ceramicBumpCtx = ceramicBumpCanvas.getContext('2d');
    if (ceramicRoughCtx && ceramicBumpCtx) {
      const rough = ceramicRoughCtx.createImageData(SIZE, SIZE);
      const bump = ceramicBumpCtx.createImageData(SIZE, SIZE);
      speckle(rough, 151, 240, 900);
      speckle(bump, 157, 128, 600, true);
      ceramicRoughCtx.putImageData(rough, 0, 0);
      ceramicBumpCtx.putImageData(bump, 0, 0);
    }
    const ceramicRough = canvasTexture(ceramicRoughCanvas);
    const ceramicBump = canvasTexture(ceramicBumpCanvas);
    this.ownedTextures.push(ceramicRough, ceramicBump);
    this.textures.set('ceramic', { roughness: ceramicRough, bump: ceramicBump });

    const rubberRoughCanvas = makeCanvas();
    const rubberRoughCtx = rubberRoughCanvas.getContext('2d');
    const rubberBumpCanvas = makeCanvas();
    const rubberBumpCtx = rubberBumpCanvas.getContext('2d');
    if (rubberRoughCtx && rubberBumpCtx) {
      const rough = rubberRoughCtx.createImageData(SIZE, SIZE);
      const bump = rubberBumpCtx.createImageData(SIZE, SIZE);
      const rand = mulberry32(211);
      for (let i = 0; i < SIZE * SIZE; i += 1) {
        const r = 232 + rand() * 21;
        rough.data[i * 4] = r;
        rough.data[i * 4 + 1] = r;
        rough.data[i * 4 + 2] = r;
        rough.data[i * 4 + 3] = 255;
        const b = 100 + rand() * 42;
        bump.data[i * 4] = b;
        bump.data[i * 4 + 1] = b;
        bump.data[i * 4 + 2] = b;
        bump.data[i * 4 + 3] = 255;
      }
      rubberRoughCtx.putImageData(rough, 0, 0);
      rubberBumpCtx.putImageData(bump, 0, 0);
    }
    const rubberRough = canvasTexture(rubberRoughCanvas);
    const rubberBump = canvasTexture(rubberBumpCanvas);
    this.ownedTextures.push(rubberRough, rubberBump);
    this.textures.set('rubber', { roughness: rubberRough, bump: rubberBump });

    const wood = woodMaps();
    const woodColor = canvasTexture(wood.color, true);
    const woodRough = canvasTexture(wood.roughness);
    const woodBump = canvasTexture(wood.bump);
    this.ownedTextures.push(woodColor, woodRough, woodBump);
    this.textures.set('wood', { roughness: woodRough, bump: woodBump, color: woodColor });
  }

  /** Creates a fresh material instance so per-part emissive flashes stay isolated. */
  create(id: MaterialId): THREE.MeshStandardMaterial | THREE.MeshPhysicalMaterial {
    const spec = MATERIALS[id];
    const maps = this.textures.get(id);
    const bumpScale = id === 'rubber' ? 0.035 : id === 'glass' ? 0.006 : id === 'wood' ? 0.025 : 0.018;
    if (id === 'glass') {
      const material = new THREE.MeshPhysicalMaterial({
        color: new THREE.Color(spec.pbrColor),
        metalness: spec.metalness,
        roughness: spec.roughness,
        transmission: spec.transmission ?? 0.84,
        thickness: 0.3,
        ior: 1.5,
        attenuationColor: new THREE.Color('#d2f0f8'),
        attenuationDistance: 1.5,
        clearcoat: 0.8,
        clearcoatRoughness: 0.07,
        specularIntensity: 0.9,
        envMapIntensity: 1.5,
        roughnessMap: maps?.roughness ?? null,
        bumpMap: maps?.bump ?? null,
        bumpScale,
        emissive: new THREE.Color('#000000'),
        emissiveIntensity: 0,
      });
      this.materials.add(material);
      return material;
    }
    const material = new THREE.MeshStandardMaterial({
      color: new THREE.Color(spec.pbrColor),
      metalness: spec.metalness,
      roughness: spec.roughness,
      roughnessMap: maps?.roughness ?? null,
      bumpMap: maps?.bump ?? null,
      bumpScale,
      map: maps?.color ?? null,
      envMapIntensity: id === 'brass' || id === 'steel' ? 0.95 : 0.85,
      emissive: new THREE.Color('#000000'),
      emissiveIntensity: 0,
    });
    this.materials.add(material);
    return material;
  }

  dispose(): void {
    this.materials.forEach((material) => material.dispose());
    this.materials.clear();
    this.ownedTextures.forEach((texture) => texture.dispose());
    this.ownedTextures = [];
    this.textures.clear();
  }
}
