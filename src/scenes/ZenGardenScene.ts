import * as THREE from 'three';
import type { DriftWaypoint } from '../core/AmbientCameraDrift';
import type {
  InteractableTarget,
  LiminalScene,
  SpatialAnchors,
  SurfaceType,
  WalkableResult,
  WorldShiftState,
} from '../core/types';
import {
  createContactShadow,
  createGroundLightPool,
  createLightHalo,
} from '../rendering/AtmosphereProps';
import { applyPS1VertexSnap } from '../rendering/PS1Material';
import { createProceduralTextures, type TextureBundle } from '../rendering/ProceduralTextures';

const SKY_VERTEX = /* glsl */ `
varying vec3 vLocalPos;
void main() {
  vLocalPos = normalize(position);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const SKY_FRAGMENT = /* glsl */ `
precision highp float;
uniform vec3 uFogColor;
varying vec3 vLocalPos;

void main() {
  float h = clamp(vLocalPos.y, 0.0, 1.0);
  vec3 horizon = uFogColor * 1.32;
  vec3 zenith = vec3(0.003, 0.005, 0.011);
  vec3 sky = mix(horizon, zenith, pow(h, 0.55));

  // Soft silver moon halo above the cedar courtyard wall
  vec3 moonDir = normalize(vec3(-0.18, 0.34, -0.92));
  float moonDot = max(dot(normalize(vLocalPos), moonDir), 0.0);
  float halo = pow(moonDot, 14.0) * 0.055 + pow(moonDot, 140.0) * 0.14;
  sky += vec3(0.55, 0.65, 0.82) * halo;

  gl_FragColor = vec4(sky, 1.0);
}
`;

export interface ZenGardenCallbacks {
  onInteractVerandaSit: (seatPos: THREE.Vector3, facingYaw: number) => void;
  onInteractWindChime: () => void;
  onInteractBambooFountain: () => void;
  onInteractResetSand: () => void;
  onAutoBambooKnock: () => void;
  onReadSketchPad: (sketchIndex: number) => void;
  onLightStoneLantern: (side: 'west' | 'east') => void;
  onPatternSurfaced: (patternId: 'waves' | 'circle' | 'sweep') => void;
  onCollectBuriedKeepsake: (patternId: 'waves' | 'circle' | 'sweep') => void;
  onInspectCedarGate: (bothLanternsLit: boolean) => void;
}

interface StoneLanternRef {
  side: 'west' | 'east';
  light: THREE.PointLight;
  fireboxMat: THREE.MeshBasicMaterial;
  halo: THREE.Sprite;
  poolMat: THREE.MeshBasicMaterial;
  interactable: InteractableTarget;
  lit: boolean;
}

interface BuriedSpotRef {
  patternId: 'waves' | 'circle' | 'sweep';
  keepsakeId: string;
  mesh: THREE.Group;
  baseY: number;
  interactable: InteractableTarget;
  surfaced: boolean;
  collected: boolean;
}

interface BoulderCollider {
  x: number;
  z: number;
  radius: number;
}

/**
 * Scene 02: The Liminal Zen Garden
 * A moonlit, fog-shrouded stone & white-gravel courtyard behind weathered cedar walls.
 * Features a live interactive 256x256 heightfield sand bed you can rake with parallel grooves,
 * flickering carved stone Toro lanterns, mossy boulders, elevated wooden veranda (engawa),
 * swaying bamboo groves, a rocking shishi-odoshi bamboo water fountain, and optional rain.
 */
export class ZenGardenScene implements LiminalScene {
  public readonly id = 'zen-garden';
  public readonly title = '02 · THE ZEN GARDEN';
  public readonly scene: THREE.Scene;

  private readonly textures: TextureBundle;
  private readonly fog: THREE.FogExp2;

  // Interactive 256x256 sand gravel heightfield & live shaded canvas texture
  private readonly sandWidth = 13.0;
  private readonly sandDepth = 11.0;
  private readonly sandRes = 256;
  private readonly sandHeight: Float32Array;
  private readonly sandGrain: Float32Array;
  private readonly sandCanvas: HTMLCanvasElement;
  private readonly sandCtx: CanvasRenderingContext2D;
  private readonly sandImageData: ImageData;
  private readonly sandTexture: THREE.CanvasTexture;
  public readonly sandMesh: THREE.Mesh;

  // Dynamic atmospheric props & Zen story elements
  private readonly stoneLanterns: StoneLanternRef[] = [];
  private readonly buriedSpots: BuriedSpotRef[] = [];
  private readonly gatePaperMesh: THREE.Mesh;
  private readonly gatePaperMat: THREE.MeshBasicMaterial;
  private readonly bambooStalks: { mesh: THREE.Object3D; phase: number; amp: number }[] = [];
  private readonly autumnLeaves: { mesh: THREE.Mesh; x: number; y: number; z: number; vy: number; phase: number; spin: number }[] = [];
  private readonly incenseWisps: { mesh: THREE.Mesh; life: number; maxLife: number }[] = [];
  private readonly windChimeGroup: THREE.Group;
  private readonly shishiPivot: THREE.Group;
  private shishiCycle = 0;
  private shishiKnocked = false;
  private sketchIndex = 0;

  // Forgiving rake-pattern progress trackers
  private horizontalCenterMeters = 0;
  private circleSectorMask = 0;
  private quadrantMeters = [0, 0, 0, 0]; // NW, NE, SW, SE
  private totalFreshRakeMeters = 0;

  // Optional rain streaks
  private readonly rainLines: THREE.LineSegments;
  private readonly rainMaterial: THREE.LineBasicMaterial;
  private readonly rainPositions: Float32Array;
  private readonly rainDrops: { x: number; y: number; z: number; speed: number }[] = [];
  private rainTarget = 0;
  private rainCurrent = 0;

  private readonly boulders: BoulderCollider[] = [
    { x: -2.4, z: -1.2, radius: 1.25 },
    { x: 2.6, z: 0.7, radius: 1.15 },
    { x: 0.15, z: -3.2, radius: 1.05 },
  ];

  private readonly interactables: InteractableTarget[] = [];
  private readonly callbacks: ZenGardenCallbacks;

  private readonly spatialAnchors: SpatialAnchors = {
    lake: new THREE.Vector3(-5.2, 0.5, 2.5), // Bamboo water basin trickle
    cabin: new THREE.Vector3(0, 1.8, 6.2),   // Veranda overhang
    pines: new THREE.Vector3(6.5, 3.5, -4.5),// Swaying bamboo & courtyard pines
  };

  constructor(callbacks: ZenGardenCallbacks) {
    this.callbacks = callbacks;
    this.scene = new THREE.Scene();

    const fogColor = new THREE.Color(0x111a26);
    this.scene.background = fogColor;
    this.fog = new THREE.FogExp2(fogColor.getHex(), 0.042);
    this.scene.fog = this.fog;

    this.textures = createProceduralTextures();

    // 1. Moonlit nocturnal lighting
    const hemi = new THREE.HemisphereLight(0x6c88ab, 0x1e252e, 0.62);
    this.scene.add(hemi);

    const moonLight = new THREE.DirectionalLight(0xb2c9e6, 0.44);
    moonLight.position.set(-10, 22, -20);
    this.scene.add(moonLight);

    // 2. Moonlit hazy sky dome
    const skyMat = new THREE.ShaderMaterial({
      vertexShader: SKY_VERTEX,
      fragmentShader: SKY_FRAGMENT,
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        uFogColor: { value: fogColor.clone() },
      },
    });
    this.scene.add(new THREE.Mesh(new THREE.SphereGeometry(120, 18, 12), skyMat));

    // 3. Live Interactive Raked Sand Gravel Bed (256x256 heightfield)
    this.sandHeight = new Float32Array(this.sandRes * this.sandRes);
    this.sandGrain = new Float32Array(this.sandRes * this.sandRes);
    let seed = 777;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    for (let i = 0; i < this.sandGrain.length; i++) {
      this.sandGrain[i] = (rand() - 0.5) * 20;
    }

    this.sandCanvas = document.createElement('canvas');
    this.sandCanvas.width = this.sandRes;
    this.sandCanvas.height = this.sandRes;
    this.sandCtx = this.sandCanvas.getContext('2d')!;
    this.sandImageData = this.sandCtx.createImageData(this.sandRes, this.sandRes);

    this.sandTexture = new THREE.CanvasTexture(this.sandCanvas);
    this.sandTexture.magFilter = THREE.NearestFilter;
    this.sandTexture.minFilter = THREE.NearestFilter;
    this.sandTexture.generateMipmaps = false;
    this.sandTexture.colorSpace = THREE.SRGBColorSpace;

    const sandGeo = new THREE.PlaneGeometry(this.sandWidth, this.sandDepth, 24, 20);
    sandGeo.rotateX(-Math.PI / 2);
    // Keep crisp PS1 NearestFilter gravel pixels without vertex-snap depth wobble against the ground below
    const sandMat = new THREE.MeshLambertMaterial({
      map: this.sandTexture,
      color: 0xdbe2e8,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    this.sandMesh = new THREE.Mesh(sandGeo, sandMat);
    this.sandMesh.position.set(0, 0.03, 0);
    this.scene.add(this.sandMesh);

    // Seed peaceful initial zen wave + concentric boulder rings
    this.resetSandPattern();

    // Surrounding dark mossy earth apron positioned well below the courtyard sand bed (zero z-fighting!)
    const outerGround = new THREE.Mesh(
      new THREE.PlaneGeometry(110, 110, 12, 12),
      new THREE.MeshLambertMaterial({ map: this.textures.earthGround, color: 0x5c666a })
    );
    outerGround.rotation.x = -Math.PI / 2;
    outerGround.position.y = -0.35;
    this.scene.add(outerGround);

    // 4. Courtyard Architecture: Timber Edging, Elevated Veranda (Engawa), Walls, Sketch Pad & Gate
    const verandaRefs = this.buildVerandaAndWalls();
    this.windChimeGroup = verandaRefs.chimeGroup;
    this.gatePaperMesh = verandaRefs.gatePaperMesh;
    this.gatePaperMat = verandaRefs.gatePaperMat;

    // 5. Three Sculptural Mossy Boulder Clusters in the Sand
    this.buildBoulderIslands();

    // 6. Two Carved Stone Toro Lanterns (start unlit — lighting them warms the courtyard and echoes elsewhere!)
    this.buildStoneLantern('west', -4.7, -4.1);
    this.buildStoneLantern('east', 4.7, -3.7);

    // 6b. Three buried keepsake markers that surface out of the raked gravel when patterns are traced
    this.buildBuriedKeepsakeSpot('waves', 'garden-sketch-waves', 0.0, 1.45, 0xe8d9b8);
    this.buildBuriedKeepsakeSpot('circle', 'garden-maple-leaf', -2.35, 0.55, 0xb84a32);
    this.buildBuriedKeepsakeSpot('sweep', 'garden-wristband', 2.25, -1.6, 0xd8e0e8);

    // 7. Bamboo Water Basin (Shishi-odoshi) in the quiet west corner
    this.shishiPivot = this.buildBambooFountain(-5.55, 2.5);

    // 8. Swaying Bamboo Groves, Silhouetted Courtyard Pines & Drifting Autumn Leaves / Incense
    this.buildBambooAndPines();
    this.buildZenLivingAtmosphere();

    // 9. Optional Rain Streaks (stays outside the veranda eaves roof!)
    const rainCount = 460;
    this.rainPositions = new Float32Array(rainCount * 6);
    for (let i = 0; i < rainCount; i++) {
      const rx = (Math.random() - 0.5) * 24;
      const ry = Math.random() * 12;
      const rz = (Math.random() - 0.5) * 24;
      this.rainDrops.push({ x: rx, y: ry, z: rz, speed: 11.5 + Math.random() * 4.5 });
    }
    const rainGeo = new THREE.BufferGeometry();
    rainGeo.setAttribute('position', new THREE.BufferAttribute(this.rainPositions, 3));
    this.rainMaterial = new THREE.LineBasicMaterial({
      color: 0x90acc7,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    this.rainLines = new THREE.LineSegments(rainGeo, this.rainMaterial);
    this.rainLines.frustumCulled = false;
    this.scene.add(this.rainLines);

    // 10. Contextual Interactables
    const verandaSeatPos = new THREE.Vector3(0.0, 0.52, 6.25);
    this.interactables.push(
      {
        id: 'zen-veranda-sit',
        label: '[E] Sit on the cedar veranda',
        sublabel: 'Contemplate the raked gravel',
        position: new THREE.Vector3(0.0, 0.8, 6.2),
        radius: 2.0,
        onInteract: () => callbacks.onInteractVerandaSit(verandaSeatPos, 0),
      },
      {
        id: 'zen-wind-chime',
        label: '[E] Ring hanging wind chime',
        sublabel: 'Pale bronze furin beneath the eaves',
        position: new THREE.Vector3(2.15, 2.0, 5.55),
        radius: 2.3,
        onInteract: callbacks.onInteractWindChime,
      },
      {
        id: 'zen-bamboo-basin',
        label: '[E] Tip bamboo water fountain',
        sublabel: 'Shishi-odoshi stone basin',
        position: new THREE.Vector3(-5.55, 0.9, 2.5),
        radius: 2.3,
        onInteract: () => {
          this.shishiCycle = 0.88;
          this.shishiKnocked = false;
          callbacks.onInteractBambooFountain();
        },
      },
      {
        id: 'zen-smooth-stone',
        label: '[E] Smooth & reset garden sand',
        sublabel: 'Return the gravel to fresh calm waves',
        position: new THREE.Vector3(-3.3, 0.85, 5.35),
        radius: 2.1,
        onInteract: () => {
          this.resetSandPattern();
          callbacks.onInteractResetSand();
        },
      },
      {
        id: 'zen-sketch-pad',
        label: '[E] Read rake-pattern sketch',
        sublabel: 'Weathered sketchbook left on the veranda',
        position: new THREE.Vector3(2.05, 0.9, 5.45),
        radius: 2.2,
        onInteract: () => {
          callbacks.onReadSketchPad(this.sketchIndex);
          this.sketchIndex = (this.sketchIndex + 1) % 3;
        },
      },
      {
        id: 'zen-cedar-gate',
        label: '[E] Inspect folded paper at cedar gate',
        sublabel: 'Tucked beside the north courtyard latch',
        position: new THREE.Vector3(0, 1.35, -5.65),
        radius: 2.5,
        onInteract: () => {
          const bothLit = this.stoneLanterns.every((l) => l.lit);
          callbacks.onInspectCedarGate(bothLit);
        },
      }
    );
  }

  public getSpawnPoint(): { position: THREE.Vector3; yaw: number; pitch: number } {
    // Spawn on the elevated cedar veranda looking straight out across the moonlit raked courtyard
    return {
      position: new THREE.Vector3(0.0, 0.44, 6.35),
      yaw: 0.0,
      pitch: -0.14,
    };
  }

  public getWaterLevel(): number {
    return -10;
  }

  public isPointOverWater(_x: number, _z: number): boolean {
    return false;
  }

  public spawnWaterRipple(_x: number, _z: number, _strength?: number): void {
    // No lake water surface in the Zen Garden
  }

  public getSpatialAnchors(): SpatialAnchors {
    return this.spatialAnchors;
  }

  public getInteractables(): InteractableTarget[] {
    return this.interactables;
  }

  public setRainEnabled(enabled: boolean): void {
    this.rainTarget = enabled ? 1 : 0;
  }

  public applyWorldShift(_shift: WorldShiftState): void {
    // Handled via syncStoryState
  }

  /**
   * Synchronizes lit stone Toro lanterns and already-discovered buried keepsakes with persistent save state.
   */
  public syncStoryState(state: {
    westLanternLit: boolean;
    eastLanternLit: boolean;
    discoveredIds: ReadonlySet<string>;
  }): void {
    for (const lantern of this.stoneLanterns) {
      const shouldBeLit = lantern.side === 'west' ? state.westLanternLit : state.eastLanternLit;
      lantern.lit = shouldBeLit;
      lantern.fireboxMat.color.setHex(shouldBeLit ? 0xffcf7e : 0x2a313b);
      lantern.halo.visible = shouldBeLit;
      lantern.poolMat.opacity = shouldBeLit ? 0.24 : 0;
      if (!shouldBeLit) {
        lantern.light.intensity = 0;
      }
      lantern.interactable.label = shouldBeLit
        ? `[E] Warm hands by ${lantern.side} stone lantern`
        : `[E] Light ${lantern.side} stone lantern`;
    }

    const bothLit = state.westLanternLit && state.eastLanternLit;
    const hasGateMap = state.discoveredIds.has('garden-route-map');
    this.gatePaperMesh.visible = !hasGateMap;
    this.gatePaperMat.color.setHex(bothLit ? 0xffe4aa : 0x768290);

    for (const spot of this.buriedSpots) {
      const done = state.discoveredIds.has(spot.keepsakeId);
      spot.collected = done;
      if (done) {
        spot.surfaced = false;
        spot.mesh.visible = false;
        spot.interactable.radius = 0;
      }
    }
  }

  public getDriftWaypoints(): DriftWaypoint[] {
    return [
      { position: new THREE.Vector3(-4.2, 2.0, 6.2), lookAt: new THREE.Vector3(0.4, 0.4, -1.6) },
      { position: new THREE.Vector3(4.2, 1.95, 6.1), lookAt: new THREE.Vector3(-1.2, 0.4, -1.4) },
      { position: new THREE.Vector3(5.2, 1.65, -0.5), lookAt: new THREE.Vector3(-1.8, 0.5, -1.5) },
      { position: new THREE.Vector3(2.8, 1.9, -4.4), lookAt: new THREE.Vector3(-1.2, 0.4, 1.8) },
      { position: new THREE.Vector3(-4.4, 1.75, -3.5), lookAt: new THREE.Vector3(1.6, 0.5, 0.8) },
      { position: new THREE.Vector3(-4.8, 1.65, 2.2), lookAt: new THREE.Vector3(0.5, 0.3, -1.2) },
    ];
  }

  // -------------------- Interactive Live Sand Raking API --------------------

  /**
   * Carves 5 crisp parallel wooden rake grooves along a world-space drag segment (x0,z0 -> x1,z1),
   * or smoothly levels the gravel back flat when `smoothMode` is true!
   */
  public carveRakeStroke(
    x0: number,
    z0: number,
    x1: number,
    z1: number,
    smoothMode = false
  ): number {
    const dx = x1 - x0;
    const dz = z1 - z0;
    const dist = Math.hypot(dx, dz);
    if (dist < 0.004) return 0;

    // Perpendicular unit vector across the width of the wooden rake head
    const dirX = dx / dist;
    const dirZ = dz / dist;
    const perpX = -dirZ;
    const perpZ = dirX;

    const halfWidth = 0.44; // ~88cm wide wooden zen rake
    const stepLen = 0.05;
    const steps = Math.max(1, Math.ceil(dist / stepLen));

    let minPx = this.sandRes;
    let maxPx = 0;
    let minPy = this.sandRes;
    let maxPy = 0;

    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      const cx = x0 + dx * t;
      const cz = z0 + dz * t;

      // Sample across the rake head width
      const crossSteps = 18;
      for (let c = -crossSteps; c <= crossSteps; c++) {
        const u = c / crossSteps; // -1..+1 across rake tines
        const wx = cx + perpX * u * halfWidth;
        const wz = cz + perpZ * u * halfWidth;

        // Avoid carving inside mossy boulders
        let blocked = false;
        for (const b of this.boulders) {
          if (Math.hypot(wx - b.x, wz - b.z) < b.radius * 0.92) {
            blocked = true;
            break;
          }
        }
        if (blocked) continue;

        const px = Math.floor(((wx + this.sandWidth * 0.5) / this.sandWidth) * this.sandRes);
        const py = Math.floor(((wz + this.sandDepth * 0.5) / this.sandDepth) * this.sandRes);
        if (px < 1 || px >= this.sandRes - 1 || py < 1 || py >= this.sandRes - 1) continue;

        const idx = py * this.sandRes + px;
        const edgeFalloff = Math.cos(u * Math.PI * 0.5);

        if (smoothMode) {
          this.sandHeight[idx] *= 1 - 0.55 * edgeFalloff;
        } else {
          // 5 distinct parallel rake grooves (sinusoidal wave across u in -1..1)
          const groove = Math.cos(u * Math.PI * 4.5) * 0.92;
          const target = groove * (0.45 + 0.55 * edgeFalloff);
          this.sandHeight[idx] = THREE.MathUtils.lerp(this.sandHeight[idx], target, 0.62);
        }

        if (px < minPx) minPx = px;
        if (px > maxPx) maxPx = px;
        if (py < minPy) minPy = py;
        if (py > maxPy) maxPy = py;
      }
    }

    if (maxPx >= minPx && maxPy >= minPy) {
      this.redrawSandRegion(minPx - 2, minPy - 2, maxPx + 2, maxPy + 2);
    }

    if (!smoothMode) {
      this.recordRakePatternProgress(x0, z0, x1, z1, dist);
    }
    return dist;
  }

  private recordRakePatternProgress(
    x0: number,
    z0: number,
    x1: number,
    z1: number,
    dist: number
  ): void {
    const mx = (x0 + x1) * 0.5;
    const mz = (z0 + z1) * 0.5;
    const adx = Math.abs(x1 - x0);
    const adz = Math.abs(z1 - z0);
    this.totalFreshRakeMeters += dist;

    // Pattern 1: Calm horizontal wave strokes across the center gravel
    if (adx > adz * 1.15 && Math.abs(mx) < 4.6 && mz > -3.0 && mz < 3.8) {
      this.horizontalCenterMeters += dist;
      if (this.horizontalCenterMeters >= 4.5) {
        this.surfaceBuriedSpot('waves');
      }
    }

    // Pattern 2: Circles traced around the tall standing stone (Island 1 at -2.4, -1.2)
    const rx = mx - -2.4;
    const rz = mz - -1.2;
    const rDist = Math.hypot(rx, rz);
    if (rDist >= 1.05 && rDist <= 3.35) {
      const angle = Math.atan2(rz, rx); // -PI..PI
      const sector = Math.floor(((angle + Math.PI) / (Math.PI * 2)) * 8) & 7;
      this.circleSectorMask |= 1 << sector;
      let bits = 0;
      for (let i = 0; i < 8; i++) {
        if ((this.circleSectorMask & (1 << i)) !== 0) bits++;
      }
      if (bits >= 5) {
        this.surfaceBuriedSpot('circle');
      }
    }

    // Pattern 3: Wide sweeping rake strokes across at least 3 quadrants of the courtyard
    const q = (mx >= 0 ? 1 : 0) + (mz >= 0 ? 2 : 0);
    this.quadrantMeters[q] += dist;
    const activeQuads = this.quadrantMeters.filter((m) => m >= 1.8).length;
    if (activeQuads >= 3 && this.totalFreshRakeMeters >= 9.0) {
      this.surfaceBuriedSpot('sweep');
    }
  }

  private surfaceBuriedSpot(patternId: 'waves' | 'circle' | 'sweep'): void {
    const spot = this.buriedSpots.find((s) => s.patternId === patternId);
    if (!spot || spot.collected || spot.surfaced) return;
    spot.surfaced = true;
    spot.mesh.visible = true;
    spot.interactable.radius = 2.6;
    this.callbacks.onPatternSurfaced(patternId);
  }

  public resetSandPattern(): void {
    const res = this.sandRes;
    for (let py = 0; py < res; py++) {
      const wz = (py / res) * this.sandDepth - this.sandDepth * 0.5;
      for (let px = 0; px < res; px++) {
        const wx = (px / res) * this.sandWidth - this.sandWidth * 0.5;

        // Calm horizontal parallel base lines
        let h = Math.sin(wz * 13.5) * 0.42;

        // Concentric calm ripples encircling each mossy boulder island
        for (const b of this.boulders) {
          const d = Math.hypot(wx - b.x, wz - b.z);
          if (d < b.radius + 1.45) {
            const blend = Math.max(0, 1 - Math.max(0, d - b.radius) / 1.45);
            const ring = Math.sin((d - b.radius) * 16.0) * 0.72;
            h = THREE.MathUtils.lerp(h, ring, blend);
          }
        }
        this.sandHeight[py * res + px] = h;
      }
    }
    this.redrawSandRegion(0, 0, res - 1, res - 1);
  }

  public constrainPosition(desired: THREE.Vector3): WalkableResult {
    // Walkable region covers the whole gravel courtyard + elevated south cedar veranda
    let x = Math.max(-6.05, Math.min(6.05, desired.x));
    let z = Math.max(-5.05, Math.min(7.25, desired.z));

    // Smooth circular push out of mossy boulder islands
    for (const b of this.boulders) {
      const dx = x - b.x;
      const dz = z - b.z;
      const dist = Math.hypot(dx, dz);
      const minD = b.radius + 0.35;
      if (dist < minD) {
        const scale = minD / Math.max(dist, 0.001);
        x = b.x + dx * scale;
        z = b.z + dz * scale;
      }
    }

    // Keep out of bamboo water basin corner
    const dBasin = Math.hypot(x - -5.55, z - 2.5);
    if (dBasin < 0.95) {
      const s = 0.95 / Math.max(dBasin, 0.001);
      x = -5.55 + (x - -5.55) * s;
      z = 2.5 + (z - 2.5) * s;
    }

    let surface: SurfaceType = 'stone';
    let elevation = 0.02;

    if (z >= 5.55) {
      // Elevated wooden veranda (engawa)
      surface = 'wood';
      elevation = 0.44;
    } else if (z > 5.05) {
      // Wooden veranda step ramp down into the courtyard sand
      surface = 'wood';
      const t = (z - 5.05) / 0.5;
      elevation = THREE.MathUtils.lerp(0.02, 0.44, t);
    }

    return {
      position: new THREE.Vector3(x, elevation, z),
      surface,
      onDock: false,
      nearWater: false,
      insideCabin: z >= 5.6, // Under veranda eaves (muffles rain slightly!)
      elevation,
    };
  }

  public update(dt: number, elapsed: number, playerPos: THREE.Vector3): void {
    this.rainCurrent += (this.rainTarget - this.rainCurrent) * Math.min(1, dt * 1.4);

    // Gentle candle flicker on lit carved stone Toro lanterns (unlit ones stay quiet & dark)
    for (let i = 0; i < this.stoneLanterns.length; i++) {
      const l = this.stoneLanterns[i];
      if (l.lit) {
        const f = 0.88 + Math.sin(elapsed * 4.4 + i * 2.1) * 0.08 + Math.cos(elapsed * 9.8 + i) * 0.04;
        l.light.intensity = 3.8 * f;
        l.halo.material.opacity = 0.48 * f;
        l.poolMat.opacity = 0.22 * f;
      } else {
        l.light.intensity = 0;
        l.halo.material.opacity = 0;
        l.poolMat.opacity = 0;
      }
    }

    // Slow drifting autumn maple leaves tumbling softly across the moonlit courtyard
    for (const leaf of this.autumnLeaves) {
      leaf.y -= leaf.vy * dt;
      leaf.x += Math.sin(elapsed * 0.9 + leaf.phase) * 0.35 * dt;
      leaf.z += Math.cos(elapsed * 0.7 + leaf.phase) * 0.28 * dt;
      leaf.mesh.rotation.x += leaf.spin * dt;
      leaf.mesh.rotation.z += leaf.spin * 0.7 * dt;
      if (leaf.y < 0.06) {
        leaf.y = 4.6 + Math.random() * 2.8;
        leaf.x = (Math.random() - 0.5) * 11.8;
        leaf.z = (Math.random() - 0.5) * 9.8;
      }
      leaf.mesh.position.set(leaf.x, leaf.y, leaf.z);
    }

    // Delicate curling incense smoke rising beside the cedar veranda cushion
    for (const wisp of this.incenseWisps) {
      wisp.life += dt;
      if (wisp.life >= wisp.maxLife) {
        wisp.life = 0;
      }
      const p = wisp.life / wisp.maxLife;
      wisp.mesh.position.set(
        -0.72 + Math.sin(elapsed * 1.4 + p * 4.5) * (0.04 + p * 0.14),
        0.58 + p * 1.35,
        6.08 + Math.cos(elapsed * 1.1 + p * 3.2) * 0.06
      );
      wisp.mesh.scale.setScalar(0.35 + p * 1.6);
      (wisp.mesh.material as THREE.MeshBasicMaterial).opacity = Math.sin(p * Math.PI) * 0.2;
    }

    // Subtle shimmer hover on any surfaced buried keepsake waiting in the gravel
    for (let i = 0; i < this.buriedSpots.length; i++) {
      const spot = this.buriedSpots[i];
      if (spot.mesh.visible) {
        spot.mesh.rotation.y = elapsed * 1.1 + i;
        spot.mesh.position.y = spot.baseY + Math.sin(elapsed * 2.6 + i) * 0.025;
      }
    }

    // Gentle night breeze swaying the hanging wind chime & bamboo stalks
    this.windChimeGroup.rotation.z = Math.sin(elapsed * 1.6) * 0.09 * (1 + this.rainCurrent * 0.6);
    this.windChimeGroup.rotation.x = Math.cos(elapsed * 1.2) * 0.05;

    for (const b of this.bambooStalks) {
      b.mesh.rotation.z = Math.sin(elapsed * 0.85 + b.phase) * b.amp * (1 + this.rainCurrent * 0.6);
    }

    // Rhythmic shishi-odoshi bamboo water fountain cycle (~13 seconds per knock)
    this.shishiCycle = (this.shishiCycle + dt / 13.0) % 1.0;
    if (this.shishiCycle < 0.84) {
      this.shishiPivot.rotation.z = THREE.MathUtils.lerp(0.18, -0.05, this.shishiCycle / 0.84);
      this.shishiKnocked = false;
    } else if (this.shishiCycle < 0.92) {
      // Tipping forward to dump water
      const t = (this.shishiCycle - 0.84) / 0.08;
      this.shishiPivot.rotation.z = THREE.MathUtils.lerp(-0.05, -0.58, t);
    } else {
      // Snapping back against stone with a hollow echoing bamboo clack!
      const t = (this.shishiCycle - 0.92) / 0.08;
      this.shishiPivot.rotation.z = THREE.MathUtils.lerp(-0.58, 0.18, t);
      if (!this.shishiKnocked && t > 0.72) {
        this.shishiKnocked = true;
        this.callbacks.onAutoBambooKnock();
      }
    }

    // Rainfall streaks (keeps dry beneath the veranda eaves roof!)
    this.rainMaterial.opacity = this.rainCurrent * 0.34;
    if (this.rainCurrent > 0.01) {
      const posAttr = this.rainLines.geometry.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < this.rainDrops.length; i++) {
        const drop = this.rainDrops[i];
        drop.y -= drop.speed * dt;
        drop.x -= 0.65 * dt;
        if (drop.y < 0.02) {
          drop.y = 10 + Math.random() * 3.5;
          let dx = (Math.random() - 0.5) * 22;
          let dz = (Math.random() - 0.5) * 22;
          if (Math.hypot(dx, dz) < 1.2) dx += 1.8;
          drop.x = playerPos.x + dx;
          drop.z = playerPos.z + dz;
        }
        const underVeranda = drop.z > 5.2 && drop.z < 8.4 && Math.abs(drop.x) < 7.6 && drop.y < 3.4;
        const idx = i * 6;
        if (underVeranda) {
          this.rainPositions[idx + 1] = -20;
          this.rainPositions[idx + 4] = -20;
        } else {
          this.rainPositions[idx] = drop.x;
          this.rainPositions[idx + 1] = drop.y;
          this.rainPositions[idx + 2] = drop.z;
          this.rainPositions[idx + 3] = drop.x - 0.03;
          this.rainPositions[idx + 4] = drop.y - 0.4;
          this.rainPositions[idx + 5] = drop.z;
        }
      }
      posAttr.needsUpdate = true;
    }
  }

  public dispose(): void {
    this.textures.dispose();
    this.sandTexture.dispose();
    this.rainMaterial.dispose();
  }

  // -------------------- Sand Heightfield Directional Shading --------------------

  private redrawSandRegion(x0: number, y0: number, x1: number, y1: number): void {
    const res = this.sandRes;
    const minX = Math.max(0, x0);
    const minY = Math.max(0, y0);
    const maxX = Math.min(res - 1, x1);
    const maxY = Math.min(res - 1, y1);
    const data = this.sandImageData.data;

    for (let y = minY; y <= maxY; y++) {
      const yU = Math.max(0, y - 1);
      const yD = Math.min(res - 1, y + 1);
      for (let x = minX; x <= maxX; x++) {
        const xL = Math.max(0, x - 1);
        const xR = Math.min(res - 1, x + 1);
        const idx = y * res + x;
        const hL = this.sandHeight[y * res + xL];
        const hR = this.sandHeight[y * res + xR];
        const hU = this.sandHeight[yU * res + x];
        const hD = this.sandHeight[yD * res + x];
        const hC = this.sandHeight[idx];

        // Omnidirectional trough ambient occlusion + subtle directional moonlight sheen
        // keeps raked grooves equally crisp at any angle (horizontal, vertical, or circular)
        const slopeX = (hR - hL) * 0.7;
        const slopeY = (hD - hU) * 0.7;
        const dirSheen = slopeX * -0.32 + slopeY * -0.38;
        const ridgeContrast = hC * 0.78;
        const shade = ridgeContrast + dirSheen;
        const grain = this.sandGrain[idx] * 0.85;

        // Moonlit pale silver-cream gravel tones
        const r = Math.max(36, Math.min(238, Math.round(138 + shade * 68 + grain)));
        const g = Math.max(42, Math.min(242, Math.round(145 + shade * 70 + grain)));
        const b = Math.max(50, Math.min(248, Math.round(154 + shade * 72 + grain)));

        const p = idx * 4;
        data[p] = r;
        data[p + 1] = g;
        data[p + 2] = b;
        data[p + 3] = 255;
      }
    }
    this.sandCtx.putImageData(this.sandImageData, 0, 0);
    this.sandTexture.needsUpdate = true;
  }

  // -------------------- Courtyard Architecture Builders --------------------

  private buildVerandaAndWalls(): {
    chimeGroup: THREE.Group;
    gatePaperMesh: THREE.Mesh;
    gatePaperMat: THREE.MeshBasicMaterial;
  } {
    const darkCedar = applyPS1VertexSnap(
      new THREE.MeshLambertMaterial({ map: this.textures.pilingWood, color: 0x7b6a5c })
    );
    const verandaDeckMat = applyPS1VertexSnap(
      new THREE.MeshLambertMaterial({ map: this.textures.dockWood, color: 0xa08b78 })
    );
    const plasterMat = applyPS1VertexSnap(
      new THREE.MeshLambertMaterial({ map: this.textures.zenPlaster, color: 0x9aa4ae })
    );
    const roofMat = applyPS1VertexSnap(
      new THREE.MeshLambertMaterial({ map: this.textures.roofShingles, color: 0x5c636c })
    );

    // Timber border beams framing the 13x11 raked sand bed
    const northBorder = new THREE.Mesh(new THREE.BoxGeometry(13.4, 0.16, 0.24), darkCedar);
    northBorder.position.set(0, 0.08, -5.55);
    const southBorder = new THREE.Mesh(new THREE.BoxGeometry(13.4, 0.16, 0.24), darkCedar);
    southBorder.position.set(0, 0.08, 5.55);
    const westBorder = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.16, 11.2), darkCedar);
    westBorder.position.set(-6.55, 0.08, 0);
    const eastBorder = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.16, 11.2), darkCedar);
    eastBorder.position.set(6.55, 0.08, 0);
    this.scene.add(northBorder, southBorder, westBorder, eastBorder);

    // Elevated Cedar Veranda (Engawa) on the south edge (z: 5.5..8.1, top y = 0.44)
    const deck = new THREE.Mesh(new THREE.BoxGeometry(14.4, 0.44, 2.7), verandaDeckMat);
    deck.position.set(0, 0.22, 6.85);
    this.scene.add(deck);

    // Low wooden entry step down into the gravel
    const step = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.18, 0.55), darkCedar);
    step.position.set(0, 0.09, 5.32);
    this.scene.add(step);

    // Veranda wooden pillars & overhanging tiled eaves roof
    for (const px of [-6.4, -2.4, 2.4, 6.4]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.18, 2.8, 0.18), darkCedar);
      post.position.set(px, 1.84, 5.65);
      this.scene.add(post);
    }
    const eaves = new THREE.Mesh(new THREE.BoxGeometry(15.2, 0.22, 3.6), roofMat);
    eaves.position.set(0, 3.25, 6.9);
    eaves.rotation.x = 0.14;
    this.scene.add(eaves);

    // Back dark wooden shoji screen wall behind the veranda
    const backScreen = new THREE.Mesh(new THREE.BoxGeometry(14.6, 3.0, 0.24), darkCedar);
    backScreen.position.set(0, 1.8, 8.15);
    this.scene.add(backScreen);

    // Warm backlit cedar shoji paper lattice panels along the veranda wall + soft ambient glow
    const shojiGlow = new THREE.MeshBasicMaterial({ map: this.textures.shojiLattice, color: 0xf6dfba });
    for (const sx of [-4.4, 0, 4.4]) {
      const panel = new THREE.Mesh(new THREE.PlaneGeometry(1.8, 1.6), shojiGlow);
      panel.position.set(sx, 1.75, 8.01);
      panel.rotation.y = Math.PI;
      this.scene.add(panel);

      const shojiHalo = createLightHalo(0xffbd70, 2.8, 0.2);
      shojiHalo.position.set(sx, 1.75, 7.65);
      this.scene.add(shojiHalo);
    }

    // Woven crimson-indigo floor cushion on the veranda center + grounded shadow
    const cushion = new THREE.Mesh(
      new THREE.BoxGeometry(0.85, 0.08, 0.85),
      applyPS1VertexSnap(new THREE.MeshLambertMaterial({ map: this.textures.velvetFabric, color: 0xa44d52 }))
    );
    cushion.position.set(0, 0.48, 6.2);
    const cushionShadow = createContactShadow(0.62, 0.62, 0.44);
    cushionShadow.position.set(0, 0.445, 6.2);
    this.scene.add(cushion, cushionShadow);

    // Small smooth stone marker near the veranda step (resets/smooths the sand!)
    const marker = new THREE.Mesh(
      new THREE.DodecahedronGeometry(0.28, 0),
      applyPS1VertexSnap(new THREE.MeshLambertMaterial({ color: 0x626b73, flatShading: true }))
    );
    marker.scale.set(1.2, 0.75, 1.0);
    marker.position.set(-3.3, 0.54, 5.42);
    this.scene.add(marker);

    // Found Rake-Pattern Sketchbook resting on the veranda edge + subtle inviting gleam
    const sketchBook = new THREE.Mesh(
      new THREE.BoxGeometry(0.36, 0.04, 0.28),
      applyPS1VertexSnap(new THREE.MeshLambertMaterial({ color: 0xebe0c4 }))
    );
    sketchBook.position.set(2.05, 0.48, 5.65);
    sketchBook.rotation.y = -0.24;
    const sketchHalo = createLightHalo(0xffe0a4, 0.72, 0.34);
    sketchHalo.position.set(2.05, 0.62, 5.65);
    this.scene.add(sketchBook, sketchHalo);

    // Hanging bronze wind chime (Furin) beneath veranda eaves
    const chimeGroup = new THREE.Group();
    chimeGroup.position.set(2.15, 3.05, 5.55);
    const string = new THREE.Mesh(
      new THREE.CylinderGeometry(0.008, 0.008, 0.6, 4),
      darkCedar
    );
    string.position.y = -0.3;
    chimeGroup.add(string);

    const bell = new THREE.Mesh(
      new THREE.ConeGeometry(0.095, 0.16, 7),
      applyPS1VertexSnap(new THREE.MeshLambertMaterial({ color: 0xb99658 }))
    );
    bell.position.y = -0.64;
    chimeGroup.add(bell);

    const paperSlip = new THREE.Mesh(
      new THREE.PlaneGeometry(0.08, 0.28),
      new THREE.MeshBasicMaterial({ color: 0xd9cfb8, side: THREE.DoubleSide })
    );
    paperSlip.position.y = -0.92;
    chimeGroup.add(paperSlip);
    this.scene.add(chimeGroup);

    // Perimeter low plaster-and-cedar garden walls (North, West, East) topped with dark tiles
    const addWall = (w: number, d: number, cx: number, cz: number) => {
      const wall = new THREE.Mesh(new THREE.BoxGeometry(w, 2.25, d), plasterMat);
      wall.position.set(cx, 1.12, cz);
      const cap = new THREE.Mesh(new THREE.BoxGeometry(w + 0.25, 0.22, d + 0.35), roofMat);
      cap.position.set(cx, 2.32, cz);
      this.scene.add(wall, cap);
    };
    addWall(14.4, 0.32, 0, -6.1);    // North far courtyard wall
    addWall(0.32, 14.2, -7.1, 0.9);  // West wall
    addWall(0.32, 14.2, 7.1, 0.9);   // East wall

    // Weathered Cedar Garden Gate silhouette centered in the far north wall
    const gateFrame = new THREE.Mesh(new THREE.BoxGeometry(2.1, 2.45, 0.42), darkCedar);
    gateFrame.position.set(0, 1.22, -6.08);
    const gateRoof = new THREE.Mesh(new THREE.BoxGeometry(2.9, 0.24, 1.15), roofMat);
    gateRoof.position.set(0, 2.68, -6.08);
    this.scene.add(gateFrame, gateRoof);

    // Folded paper tucked beside the cedar gate latch
    const gatePaperMat = new THREE.MeshBasicMaterial({ color: 0x768290 });
    const gatePaperMesh = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.28, 0.03), gatePaperMat);
    gatePaperMesh.position.set(0.32, 1.28, -5.84);
    gatePaperMesh.rotation.z = 0.08;
    this.scene.add(gatePaperMesh);

    return { chimeGroup, gatePaperMesh, gatePaperMat };
  }

  private buildBoulderIslands(): void {
    const rockMat = applyPS1VertexSnap(
      new THREE.MeshLambertMaterial({ color: 0x383e45, flatShading: true })
    );
    const mossMat = applyPS1VertexSnap(
      new THREE.MeshLambertMaterial({ color: 0x2a4534, flatShading: true })
    );

    // Island 1 (-2.4, -1.2): Tall monolith + mossy companion stone
    const r1 = new THREE.Mesh(new THREE.DodecahedronGeometry(0.92, 0), rockMat);
    r1.scale.set(0.85, 1.45, 0.78);
    r1.position.set(-2.45, 0.75, -1.25);
    r1.rotation.set(0.15, 0.6, -0.08);

    const r1b = new THREE.Mesh(new THREE.DodecahedronGeometry(0.58, 0), rockMat);
    r1b.scale.set(1.2, 0.62, 1.0);
    r1b.position.set(-1.75, 0.22, -0.85);

    const moss1 = new THREE.Mesh(new THREE.CylinderGeometry(1.18, 1.32, 0.14, 9), mossMat);
    moss1.position.set(-2.35, 0.04, -1.18);
    this.scene.add(r1, r1b, moss1);

    // Island 2 (2.6, 0.7): Reclining mossy boulder
    const r2 = new THREE.Mesh(new THREE.DodecahedronGeometry(0.88, 0), rockMat);
    r2.scale.set(1.35, 0.68, 0.95);
    r2.position.set(2.6, 0.34, 0.7);
    r2.rotation.set(0.2, 1.2, 0.1);
    const moss2 = new THREE.Mesh(new THREE.CylinderGeometry(1.08, 1.22, 0.12, 8), mossMat);
    moss2.position.set(2.6, 0.03, 0.7);
    this.scene.add(r2, moss2);

    // Island 3 (0.15, -3.2): Twin weathered meditation stones
    const r3 = new THREE.Mesh(new THREE.DodecahedronGeometry(0.75, 0), rockMat);
    r3.scale.set(1.05, 0.95, 0.85);
    r3.position.set(0.05, 0.45, -3.25);
    const r3b = new THREE.Mesh(new THREE.DodecahedronGeometry(0.45, 0), rockMat);
    r3b.scale.set(1.15, 0.6, 1.0);
    r3b.position.set(0.68, 0.2, -2.95);
    const moss3 = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 1.08, 0.11, 8), mossMat);
    moss3.position.set(0.22, 0.03, -3.15);
    this.scene.add(r3, r3b, moss3);

    // Soft grounded contact shadow halos underneath each mossy boulder island
    for (const b of this.boulders) {
      const sh = createContactShadow(b.radius * 1.32, b.radius * 1.32, 0.46);
      sh.position.set(b.x, 0.045, b.z);
      this.scene.add(sh);
    }
  }

  private buildStoneLantern(side: 'west' | 'east', x: number, z: number): void {
    const group = new THREE.Group();
    group.position.set(x, 0, z);

    const stoneMat = applyPS1VertexSnap(
      new THREE.MeshLambertMaterial({ map: this.textures.stoneMasonry, color: 0x9aa4ae })
    );
    const fireboxMat = new THREE.MeshBasicMaterial({ color: 0x2a313b });

    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.46, 0.24, 6), stoneMat);
    base.position.y = 0.12;
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, 0.95, 6), stoneMat);
    shaft.position.y = 0.7;
    const tray = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.24, 0.16, 6), stoneMat);
    tray.position.y = 1.24;
    const firebox = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.36, 0.36), fireboxMat);
    firebox.position.y = 1.48;
    const cap = new THREE.Mesh(new THREE.ConeGeometry(0.62, 0.38, 6), stoneMat);
    cap.position.y = 1.84;

    const light = new THREE.PointLight(0xffad54, 0, 13, 1.5);
    light.position.y = 1.5;

    const halo = createLightHalo(0xffbd68, 2.2, 0);
    halo.position.y = 1.48;
    halo.visible = false;

    const pool = createGroundLightPool(0xffa64a, 2.4, 2.4, 0);
    pool.position.y = 0.05;
    const poolMat = pool.material as THREE.MeshBasicMaterial;

    const shadow = createContactShadow(0.68, 0.68, 0.52);
    shadow.position.y = 0.045;

    group.add(base, shaft, tray, firebox, cap, light, halo, pool, shadow);
    this.scene.add(group);

    const interactable: InteractableTarget = {
      id: `zen-lantern-${side}`,
      label: `[E] Light ${side} stone lantern`,
      sublabel: 'Carved stone Toro lantern',
      position: new THREE.Vector3(x, 1.45, z),
      radius: 2.5,
      onInteract: () => this.callbacks.onLightStoneLantern(side),
    };
    this.interactables.push(interactable);
    this.stoneLanterns.push({
      side,
      light,
      fireboxMat,
      halo,
      poolMat,
      interactable,
      lit: false,
    });
  }

  private buildBuriedKeepsakeSpot(
    patternId: 'waves' | 'circle' | 'sweep',
    keepsakeId: string,
    x: number,
    z: number,
    tintHex: number
  ): void {
    const group = new THREE.Group();
    const baseY = 0.12;
    group.position.set(x, baseY, z);

    const obj = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.13, 0),
      new THREE.MeshBasicMaterial({ color: tintHex })
    );
    obj.scale.set(1.3, 0.55, 1.0);
    const halo = new THREE.Mesh(
      new THREE.RingGeometry(0.18, 0.28, 12),
      new THREE.MeshBasicMaterial({
        color: 0xffd288,
        transparent: true,
        opacity: 0.55,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    halo.rotation.x = -Math.PI / 2;
    halo.position.y = -0.06;
    group.add(obj, halo);
    group.visible = false;
    this.scene.add(group);

    const interactable: InteractableTarget = {
      id: `zen-buried-${patternId}`,
      label: '[E] Pick up surfaced keepsake from the gravel',
      sublabel: 'Uncovered by your wooden rake',
      position: new THREE.Vector3(x, 0.25, z),
      radius: 0,
      onInteract: () => {
        const spot = this.buriedSpots.find((s) => s.patternId === patternId);
        if (!spot || !spot.surfaced) return;
        spot.surfaced = false;
        spot.collected = true;
        spot.mesh.visible = false;
        spot.interactable.radius = 0;
        this.callbacks.onCollectBuriedKeepsake(patternId);
      },
    };
    this.interactables.push(interactable);
    this.buriedSpots.push({
      patternId,
      keepsakeId,
      mesh: group,
      baseY,
      interactable,
      surfaced: false,
      collected: false,
    });
  }

  private buildBambooFountain(x: number, z: number): THREE.Group {
    const group = new THREE.Group();
    group.position.set(x, 0, z);

    const stoneMat = applyPS1VertexSnap(
      new THREE.MeshLambertMaterial({ map: this.textures.stoneMasonry, color: 0x828c94 })
    );
    const bambooMat = applyPS1VertexSnap(
      new THREE.MeshLambertMaterial({ color: 0x596b45 })
    );

    // Carved stone water basin + grounded contact shadow
    const basin = new THREE.Mesh(new THREE.CylinderGeometry(0.48, 0.4, 0.56, 8), stoneMat);
    basin.position.y = 0.28;
    const basinShadow = createContactShadow(0.75, 0.75, 0.5);
    basinShadow.position.y = 0.045;
    group.add(basin, basinShadow);

    const waterDisc = new THREE.Mesh(
      new THREE.CircleGeometry(0.38, 8),
      new THREE.MeshBasicMaterial({ color: 0x162433 })
    );
    waterDisc.rotation.x = -Math.PI / 2;
    waterDisc.position.y = 0.57;
    group.add(waterDisc);

    // Vertical bamboo support posts
    for (const pz of [-0.14, 0.14]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.04, 0.85, 5), bambooMat);
      post.position.set(-0.35, 0.42, pz);
      group.add(post);
    }

    // Rocking hollow bamboo spout (shishi-odoshi)
    const pivot = new THREE.Group();
    pivot.position.set(-0.35, 0.72, 0);
    const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.72, 6), bambooMat);
    tube.rotation.z = Math.PI / 2;
    tube.position.x = 0.14;
    pivot.add(tube);
    group.add(pivot);

    this.scene.add(group);
    return pivot;
  }

  private buildBambooAndPines(): void {
    const bambooMat = applyPS1VertexSnap(
      new THREE.MeshLambertMaterial({ color: 0x3b5239 })
    );
    const leafMat = applyPS1VertexSnap(
      new THREE.MeshLambertMaterial({ map: this.textures.pineNeedles, color: 0x4e6c61 })
    );
    const barkMat = applyPS1VertexSnap(
      new THREE.MeshLambertMaterial({ map: this.textures.pineBark, color: 0x6f6055 })
    );

    // Swaying bamboo clusters peering over the garden walls
    const bambooClusters: [number, number][] = [
      [-6.5, -5.2], [-6.1, -4.6], [-6.6, -3.5],
      [6.4, -5.1], [6.2, -4.2], [6.5, -2.0], [6.3, 1.8],
      [-6.5, 3.8], [5.8, -5.6], [-4.2, -5.7],
    ];
    bambooClusters.forEach(([bx, bz], i) => {
      for (let s = 0; s < 3; s++) {
        const h = 4.2 + ((i + s) % 4) * 1.1;
        const stalk = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.06, h, 5), bambooMat);
        stalk.position.set(bx + (s - 1) * 0.28, h * 0.5, bz + ((s % 2) - 0.5) * 0.25);
        this.scene.add(stalk);
        this.bambooStalks.push({ mesh: stalk, phase: i * 0.9 + s, amp: 0.025 + s * 0.008 });
      }
    });

    // Silhouetted misty pines rising beyond the north/east/west perimeter walls
    const pineCoords: [number, number, number][] = [
      [-9.5, -9.5, 1.3], [-4.5, -10.5, 1.15], [3.5, -10.2, 1.25], [9.5, -8.5, 1.4],
      [-11.0, -2.0, 1.2], [10.8, -1.5, 1.3], [-10.5, 4.5, 1.1], [10.4, 5.2, 1.2],
    ];
    for (const [px, pz, sc] of pineCoords) {
      const tree = new THREE.Group();
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.34, 3.2, 6), barkMat);
      trunk.position.y = 1.6;
      const t1 = new THREE.Mesh(new THREE.ConeGeometry(2.2, 3.8, 7), leafMat);
      t1.position.y = 3.8;
      const t2 = new THREE.Mesh(new THREE.ConeGeometry(1.5, 3.2, 6), leafMat);
      t2.position.y = 5.6;
      tree.add(trunk, t1, t2);
      tree.position.set(px, 0, pz);
      tree.scale.setScalar(sc);
      this.scene.add(tree);
    }
  }

  private buildZenLivingAtmosphere(): void {
    // 1. Slow-drifting autumn maple leaves tumbling softly over the raked white gravel
    const leafGeo = new THREE.PlaneGeometry(0.11, 0.08);
    const leafPalette = [0xa83e2c, 0xc25b32, 0x8f3228, 0xc77d3e];
    for (let i = 0; i < 28; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: leafPalette[i % leafPalette.length],
        side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(leafGeo, mat);
      const x = ((i * 2.13) % 11.4) - 5.7;
      const y = 0.4 + ((i * 1.7) % 5.4);
      const z = ((i * 3.17) % 9.6) - 4.8;
      mesh.position.set(x, y, z);
      this.scene.add(mesh);
      this.autumnLeaves.push({
        mesh,
        x,
        y,
        z,
        vy: 0.24 + (i % 4) * 0.06,
        phase: i * 0.9,
        spin: 0.9 + (i % 5) * 0.35,
      });
    }

    // 2. Small ceramic incense bowl + delicate rising mist wisps beside the veranda cushion
    const bowl = new THREE.Mesh(
      new THREE.CylinderGeometry(0.065, 0.045, 0.055, 7),
      applyPS1VertexSnap(new THREE.MeshLambertMaterial({ color: 0x3b424a }))
    );
    bowl.position.set(-0.72, 0.47, 6.08);
    const ember = new THREE.Mesh(
      new THREE.BoxGeometry(0.014, 0.014, 0.014),
      new THREE.MeshBasicMaterial({ color: 0xff7b38 })
    );
    ember.position.set(-0.72, 0.55, 6.08);
    this.scene.add(bowl, ember);

    const wispGeo = new THREE.DodecahedronGeometry(0.045, 0);
    for (let i = 0; i < 10; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xc2d0de,
        transparent: true,
        opacity: 0.14,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(wispGeo, mat);
      this.scene.add(mesh);
      this.incenseWisps.push({
        mesh,
        life: (i / 10) * 4.2,
        maxLife: 4.2,
      });
    }
  }
}
