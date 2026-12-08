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
import { applyPS1VertexSnap } from '../rendering/PS1Material';
import { createProceduralTextures, type TextureBundle } from '../rendering/ProceduralTextures';

const SUNSET_SKY_VERTEX = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const SUNSET_SKY_FRAGMENT = /* glsl */ `
precision highp float;
uniform float uTime;
uniform vec3 uFogColor;
uniform vec3 uSunDir;
varying vec3 vDir;

float hash21(vec2 p) {
  p = fract(p * vec2(127.1, 311.7));
  p += dot(p, p + 34.5);
  return fract(p.x * p.y);
}

float valueNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

void main() {
  vec3 d = normalize(vDir);
  float h = clamp(d.y, 0.0, 1.0);

  // Nostalgic linear-space twilight sunset gradient: molten peach horizon -> dusty rose -> deep indigo zenith
  vec3 horizonCol = vec3(0.68, 0.19, 0.09);
  vec3 midRose = vec3(0.22, 0.065, 0.125);
  vec3 zenithCol = vec3(0.015, 0.016, 0.045);

  vec3 sky = mix(horizonCol, midRose, smoothstep(0.0, 0.24, h));
  sky = mix(sky, zenithCol, smoothstep(0.18, 0.72, h));

  // Low melting sunset sun disc hovering right above the endless ocean horizon
  vec3 sunDir = normalize(uSunDir);
  float sunDot = max(dot(d, sunDir), 0.0);
  float sunDisc = smoothstep(0.9968, 0.9988, sunDot);
  float innerHalo = pow(sunDot, 28.0) * 0.58;
  float wideGlow = pow(sunDot, 5.0) * 0.32;

  sky += vec3(1.4, 0.55, 0.16) * wideGlow;
  sky += vec3(1.8, 0.85, 0.34) * innerHalo;
  sky = mix(sky, vec3(2.4, 1.55, 0.72), sunDisc);

  // Drifting horizontal twilight cloud bands lit amber underneath
  if (h > 0.03) {
    vec2 cloudUv = d.xz / (h + 0.16) * 0.85 + vec2(uTime * 0.012, uTime * 0.004);
    float c1 = valueNoise(cloudUv * vec2(1.2, 2.6));
    float c2 = valueNoise(cloudUv * vec2(2.8, 5.2) + 4.3);
    float clouds = smoothstep(0.48, 0.82, c1 * 0.68 + c2 * 0.32) * smoothstep(0.03, 0.18, h) * smoothstep(0.75, 0.25, h);
    vec3 cloudTint = mix(vec3(0.11, 0.04, 0.08), vec3(0.95, 0.34, 0.14), pow(sunDot, 2.2));
    sky = mix(sky, cloudTint, clouds * 0.52);
  }

  // Soft warm horizon haze blending seamlessly into scene fog
  float horizonBlend = 1.0 - smoothstep(0.0, 0.12, h);
  sky = mix(sky, uFogColor * 1.12, horizonBlend * 0.55);

  gl_FragColor = vec4(sky, 1.0);
}
`;

const OCEAN_VERTEX = /* glsl */ `
uniform float uTime;

varying vec3 vWorldPos;
varying float vCrest;
varying float vSwash;

void main() {
  vec4 worldInit = modelMatrix * vec4(position, 1.0);
  float wx = worldInit.x;
  float wz = worldInit.z;

  // Distance out to sea (wz <= 0 is ocean; wz > 0 laps gently up the sand)
  float seaDist = max(0.0, -wz);
  float shallowFactor = smoothstep(0.0, 12.0, seaDist);

  // Hypnotic rolling swells advancing steadily from the sunset horizon toward shore
  float swell1 = sin(wz * 0.44 - uTime * 1.05 + sin(wx * 0.055) * 1.3);
  float swell2 = sin(wz * 0.82 - uTime * 1.68 + wx * 0.09);
  float swell3 = cos(wx * 0.28 + wz * 0.35 - uTime * 0.72);

  // Sharper wave crests near the shallow surf zone (z around -10..-1)
  float breakerZone = smoothstep(22.0, 5.0, seaDist) * smoothstep(0.0, 2.2, seaDist);
  float crest = pow(max(0.0, swell1 * 0.5 + 0.5), 2.4) * breakerZone;

  float height = (swell1 * 0.24 + swell2 * 0.11 + swell3 * 0.06) * shallowFactor + crest * 0.26;

  // Smooth shoreline swash washing up and down the wet sand on ~8.7s rhythm
  float tideCycle = sin(uTime * 0.72 + sin(wx * 0.04) * 0.8);
  float swashEdge = smoothstep(-2.0, 2.2, wz + tideCycle * 1.45);
  height = mix(height, 0.04 + (1.0 - swashEdge) * 0.04, smoothstep(3.0, 0.0, seaDist));

  vec3 pos = position;
  pos.y += height;
  vec4 worldPos = modelMatrix * vec4(pos, 1.0);
  vWorldPos = worldPos.xyz;
  vCrest = crest + max(0.0, swell2) * breakerZone * 0.35;
  vSwash = swashEdge;

  gl_Position = projectionMatrix * viewMatrix * worldPos;
}
`;

const OCEAN_FRAGMENT = /* glsl */ `
precision highp float;

uniform float uTime;
uniform vec3 uFogColor;
uniform float uFogDensity;
uniform vec3 uSunDir;
uniform vec4 uRipples[8];

varying vec3 vWorldPos;
varying float vCrest;
varying float vSwash;

float hash21(vec2 p) {
  p = fract(p * vec2(127.1, 311.7));
  p += dot(p, p + 34.5);
  return fract(p.x * p.y);
}

void main() {
  // Trim the receding swash tongue smoothly so the tide washes naturally up & down the wet sand
  float tideCycle = sin(uTime * 0.72 + sin(vWorldPos.x * 0.04) * 0.8);
  float shoreLineZ = 0.85 + tideCycle * 1.65 + sin(vWorldPos.x * 0.25 + uTime * 0.4) * 0.28;
  float distPastEdge = vWorldPos.z - shoreLineZ;
  if (distPastEdge > 0.0) discard;

  vec3 viewVec = cameraPosition - vWorldPos;
  float viewDist = length(viewVec);
  vec3 V = viewVec / max(viewDist, 0.001);

  // Rippled water normal in world space (seamless when plane moves with playerX!)
  float nx = cos(vWorldPos.x * 0.55 + uTime * 1.2) * 0.11 + sin(vWorldPos.z * 1.1 - uTime * 1.9) * 0.08;
  float nz = sin(vWorldPos.z * 0.72 - uTime * 1.5) * 0.14 + cos(vWorldPos.x * 0.45 - uTime * 1.1) * 0.07;

  // Stone-skip expanding foam rings
  float skipRings = 0.0;
  for (int i = 0; i < 8; i++) {
    vec4 rp = uRipples[i];
    if (rp.w > 0.001) {
      float age = uTime - rp.z;
      if (age > 0.0 && age < 3.8) {
        float dist = length(vWorldPos.xz - rp.xy);
        float radius = age * 1.9;
        float fade = exp(-age * 1.1) * rp.w;
        float ring = exp(-abs(dist - radius) * 3.8) * fade;
        skipRings += ring;
      }
    }
  }

  vec3 N = normalize(vec3(nx, 1.0, nz));
  float fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.0);

  // Deep twilight ocean teal-indigo transitioning to warm reflective horizon sheen
  vec3 deepOcean = vec3(0.015, 0.032, 0.068);
  vec3 shallowTint = vec3(0.045, 0.068, 0.088);
  vec3 skyReflect = vec3(0.32, 0.12, 0.15);
  float shallow = smoothstep(-16.0, 0.5, vWorldPos.z);
  vec3 baseCol = mix(deepOcean, shallowTint, shallow);
  vec3 color = mix(baseCol, skyReflect, clamp(fresnel * 0.82, 0.0, 1.0));

  // Molten amber-gold sunset sun-path sparkling across the rolling waves
  vec3 L = normalize(uSunDir);
  vec3 H = normalize(L + V);
  float sunSpec = pow(max(dot(N, H), 0.0), 34.0);
  float sunStreak = pow(max(dot(normalize(vec3(N.x * 2.8, 1.0, N.z * 0.35)), H), 0.0), 28.0);
  color += vec3(1.55, 0.62, 0.18) * (sunSpec * 0.85 + sunStreak * 0.95);

  // Crisp PS1 foaming wave crests + frothy receding shoreline swash band
  float foamNoise = hash21(floor(vWorldPos.xz * 2.2) + floor(uTime * 3.0) * 0.1);
  float edgeFoam = smoothstep(-1.15, -0.04, distPastEdge) * (0.68 + foamNoise * 0.32);
  float crestFoam = smoothstep(0.42, 0.85, vCrest + foamNoise * 0.16);
  float totalFoam = clamp(edgeFoam + crestFoam * 0.72 + skipRings * 0.85, 0.0, 1.0);
  vec3 foamColor = vec3(0.72, 0.56, 0.52); // Warm sunset-tinted white sea foam
  color = mix(color, foamColor, totalFoam * 0.82);

  // Exponential warm twilight distance fog
  float fogFactor = 1.0 - exp(-uFogDensity * uFogDensity * viewDist * viewDist);
  color = mix(color, uFogColor, clamp(fogFactor, 0.0, 1.0));

  float alpha = smoothstep(0.0, -0.32, distPastEdge);
  gl_FragColor = vec4(color, clamp(alpha + edgeFoam * 0.65, 0.0, 1.0));
}
`;

const SAND_VERTEX = /* glsl */ `
varying vec3 vWorldPos;

float sandElevation(float x, float z) {
  // Gentle slope up from sea level at z=0 into rolling soft coastal dunes at z > 7
  float slope = max(0.0, (z + 1.5) * 0.055);
  float dunes = smoothstep(6.5, 22.0, z) * (1.45 + sin(x * 0.11) * 0.55 + cos(x * 0.23 + z * 0.14) * 0.32);
  return slope + dunes - 0.08;
}

void main() {
  vec4 worldInit = modelMatrix * vec4(position, 1.0);
  vec3 pos = position;
  pos.y = sandElevation(worldInit.x, worldInit.z);
  vec4 worldPos = modelMatrix * vec4(pos, 1.0);
  vWorldPos = worldPos.xyz;
  gl_Position = projectionMatrix * viewMatrix * worldPos;
}
`;

const SAND_FRAGMENT = /* glsl */ `
precision highp float;

uniform float uTime;
uniform vec3 uFogColor;
uniform float uFogDensity;
uniform vec3 uSunDir;

varying vec3 vWorldPos;

float hash21(vec2 p) {
  p = fract(p * vec2(127.1, 311.7));
  p += dot(p, p + 34.5);
  return fract(p.x * p.y);
}

void main() {
  vec3 viewVec = cameraPosition - vWorldPos;
  float viewDist = length(viewVec);
  vec3 V = viewVec / max(viewDist, 0.001);

  // Subtle world-space PS1 sand grain & wind ripples
  float grain = (hash21(floor(vWorldPos.xz * 7.5)) - 0.5) * 0.032;
  float windRipple = sin(vWorldPos.z * 7.5 + sin(vWorldPos.x * 0.9) * 1.4) * 0.014;

  // Dynamic mirror-wet tidal band near the surf line (z < ~4.6)
  float tidePeak = 2.6 + sin(uTime * 0.72 + sin(vWorldPos.x * 0.04) * 0.8) * 0.65;
  float wetness = 1.0 - smoothstep(tidePeak - 0.5, tidePeak + 2.4, vWorldPos.z);

  // Warm rose-ochre dry sunset sand vs dark glossy mirror-wet tidal sand
  vec3 drySand = vec3(0.24, 0.135, 0.105) + grain + windRipple;
  vec3 wetSand = vec3(0.068, 0.042, 0.048) + grain * 0.35;
  vec3 color = mix(drySand, wetSand, wetness);

  // Mirror-like sunset sky & molten golden sun-path reflected on the wet sand!
  vec3 N = normalize(vec3(windRipple * 2.5, 1.0, -0.055 + windRipple * 2.0));
  float fresnel = pow(1.0 - max(dot(N, V), 0.0), 2.5);
  vec3 L = normalize(uSunDir);
  vec3 H = normalize(L + V);
  float wetSunSpec = pow(max(dot(N, H), 0.0), 18.0);
  vec3 wetSkyRefl = mix(vec3(0.18, 0.07, 0.11), vec3(0.85, 0.32, 0.12), wetSunSpec);
  color += wetSkyRefl * wetness * (0.28 + fresnel * 0.68 + wetSunSpec * 0.72);

  // Warm low-angle sunset sunlight grazing dry dunes
  float duneLight = smoothstep(5.0, 14.0, vWorldPos.z) * (0.5 + 0.5 * sin(vWorldPos.x * 0.11));
  color += vec3(0.16, 0.06, 0.03) * duneLight * (1.0 - wetness);

  float fogFactor = 1.0 - exp(-uFogDensity * uFogDensity * viewDist * viewDist);
  color = mix(color, uFogColor, clamp(fogFactor, 0.0, 1.0));

  gl_FragColor = vec4(color, 1.0);
}
`;

export interface SunsetBeachCallbacks {
  onInteractDriftwoodSit: (seatPos: THREE.Vector3, facingYaw: number) => void;
  onInteractShoreRelic: (title: string, whisper: string) => void;
}

const SHORE_CURIOSITIES: { title: string; whisper: string; color: number }[] = [
  {
    title: 'SEA-GLASS BOTTLE',
    whisper: 'Inside, a folded diner receipt from Oct 19 — the ink washed pale by salt.',
    color: 0x6fd0b8,
  },
  {
    title: 'SUN-BLEACHED CASSETTE',
    whisper: 'Warm plastic, fine sand in the spools. You could swear you already pulled its twin from a dark lake.',
    color: 0xd8c6a2,
  },
  {
    title: 'RUSTED PAYPHONE TOKEN',
    whisper: 'Stamped with a single pine tree on one side and worn completely smooth by the tide on the other.',
    color: 0xc9964e,
  },
  {
    title: 'SALT-CRUSTED COMPASS',
    whisper: 'No matter how far east or west you walk, the needle stays frozen pointing straight into the sunset.',
    color: 0xb8a27a,
  },
  {
    title: 'FADED MOTEL KEYCARD (#4)',
    whisper: 'Even out here where the highway ends, the same room number keeps washing back ashore.',
    color: 0x458068,
  },
];

interface CoastalChunk {
  group: THREE.Group;
  chunkIndex: number;
  driftwoodLocalX: number;
  relicLocalX: number;
  relicMesh: THREE.Mesh;
  grassMeshes: { mesh: THREE.Object3D; phase: number }[];
}

/**
 * Scene 03: The Infinite Sunset Beach
 * An endless twilight shoreline where the sun never finishes setting.
 * Features seamless infinite east-west walking, custom rolling PS1 foam ocean waves,
 * mirror-wet tidal sand reflections, repeating weathered pier pilings & driftwood,
 * glinting washed-up liminal curiosities, and optional dusk rain.
 */
export class SunsetBeachScene implements LiminalScene {
  public readonly id = 'sunset-beach';
  public readonly title = '03 · INFINITE SUNSET SHORE';
  public readonly scene: THREE.Scene;

  private readonly textures: TextureBundle;
  private readonly fog: THREE.FogExp2;
  private readonly skyMaterial: THREE.ShaderMaterial;
  private readonly oceanMaterial: THREE.ShaderMaterial;
  private readonly sandMaterial: THREE.ShaderMaterial;
  private readonly skyMesh: THREE.Mesh;
  private readonly oceanMesh: THREE.Mesh;
  private readonly sandMesh: THREE.Mesh;

  private readonly chunkWidth = 64;
  private readonly chunks: CoastalChunk[] = [];
  private readonly ripplePool: THREE.Vector4[] = [];
  private rippleCursor = 0;
  private elapsedCache = 0;

  // Dynamic interactables that snap seamlessly to whichever coastal chunk is nearest the player
  private readonly driftwoodInteractable: InteractableTarget;
  private readonly relicInteractable: InteractableTarget;
  private readonly driftwoodWorldPos = new THREE.Vector3(3.5, 0.35, 4.4);
  private readonly relicWorldPos = new THREE.Vector3(-4.2, 0.25, 2.2);
  private curiosityCursor = 0;

  // Optional coastal dusk rain streaks
  private readonly rainLines: THREE.LineSegments;
  private readonly rainMaterial: THREE.LineBasicMaterial;
  private readonly rainPositions: Float32Array;
  private readonly rainDrops: { x: number; y: number; z: number; speed: number }[] = [];
  private rainTarget = 0;
  private rainCurrent = 0;

  private readonly spatialAnchors: SpatialAnchors = {
    lake: new THREE.Vector3(0, 0.4, -4),
    cabin: new THREE.Vector3(0, 2, 16),
    pines: new THREE.Vector3(0, 3, 12),
  };

  constructor(callbacks: SunsetBeachCallbacks) {
    this.scene = new THREE.Scene();

    // Warm dusty twilight rose-plum haze
    const fogColor = new THREE.Color(0x562c36);
    this.scene.background = fogColor;
    this.fog = new THREE.FogExp2(fogColor.getHex(), 0.0155);
    this.scene.fog = this.fog;

    this.textures = createProceduralTextures();

    for (let i = 0; i < 8; i++) {
      this.ripplePool.push(new THREE.Vector4(0, 0, -999, 0));
    }

    const sunDir = new THREE.Vector3(0.06, 0.095, -0.994).normalize();

    // 1. Warm Golden-Violet Twilight Lighting
    const hemi = new THREE.HemisphereLight(0xd47c6a, 0x261a24, 0.68);
    this.scene.add(hemi);

    const sunLight = new THREE.DirectionalLight(0xff9452, 0.92);
    sunLight.position.copy(sunDir).multiplyScalar(60);
    this.scene.add(sunLight);

    // 2. Twilight Sunset Sky Dome (follows player X so the melting sun stays eternally on the horizon!)
    this.skyMaterial = new THREE.ShaderMaterial({
      vertexShader: SUNSET_SKY_VERTEX,
      fragmentShader: SUNSET_SKY_FRAGMENT,
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        uTime: { value: 0 },
        uFogColor: { value: fogColor.clone() },
        uSunDir: { value: sunDir.clone() },
      },
    });
    this.skyMesh = new THREE.Mesh(new THREE.SphereGeometry(180, 22, 14), this.skyMaterial);
    this.scene.add(this.skyMesh);

    // 3. Infinite Rolling Crashing PS1 Ocean Surface (tracks player X with world-locked shader coords)
    this.oceanMaterial = new THREE.ShaderMaterial({
      vertexShader: OCEAN_VERTEX,
      fragmentShader: OCEAN_FRAGMENT,
      transparent: true,
      depthWrite: true,
      uniforms: {
        uTime: { value: 0 },
        uFogColor: { value: fogColor.clone() },
        uFogDensity: { value: this.fog.density },
        uSunDir: { value: sunDir.clone() },
        uRipples: { value: this.ripplePool },
      },
    });
    const oceanGeo = new THREE.PlaneGeometry(260, 152, 96, 68);
    oceanGeo.rotateX(-Math.PI / 2);
    this.oceanMesh = new THREE.Mesh(oceanGeo, this.oceanMaterial);
    this.oceanMesh.position.set(0, 0, -73);
    this.scene.add(this.oceanMesh);

    // 4. Infinite Wet-to-Dry Twilight Beach & Dunes (tracks player X with world-locked shader coords)
    this.sandMaterial = new THREE.ShaderMaterial({
      vertexShader: SAND_VERTEX,
      fragmentShader: SAND_FRAGMENT,
      uniforms: {
        uTime: { value: 0 },
        uFogColor: { value: fogColor.clone() },
        uFogDensity: { value: this.fog.density },
        uSunDir: { value: sunDir.clone() },
      },
    });
    const sandGeo = new THREE.PlaneGeometry(260, 44, 84, 28);
    sandGeo.rotateX(-Math.PI / 2);
    this.sandMesh = new THREE.Mesh(sandGeo, this.sandMaterial);
    this.sandMesh.position.set(0, 0, 19);
    this.scene.add(this.sandMesh);

    // 5. Three seamlessly wrapping 64m coastal landmark chunks (infinite east-west shoreline!)
    for (let c = -1; c <= 1; c++) {
      this.chunks.push(this.buildCoastalChunk(c));
    }

    // 6. Optional Coastal Dusk Rain Streaks
    const rainCount = 480;
    this.rainPositions = new Float32Array(rainCount * 6);
    for (let i = 0; i < rainCount; i++) {
      this.rainDrops.push({
        x: (Math.random() - 0.5) * 28,
        y: Math.random() * 13,
        z: (Math.random() - 0.5) * 28,
        speed: 12 + Math.random() * 5,
      });
    }
    const rainGeo = new THREE.BufferGeometry();
    rainGeo.setAttribute('position', new THREE.BufferAttribute(this.rainPositions, 3));
    this.rainMaterial = new THREE.LineBasicMaterial({
      color: 0xd9a89a,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    this.rainLines = new THREE.LineSegments(rainGeo, this.rainMaterial);
    this.rainLines.frustumCulled = false;
    this.scene.add(this.rainLines);

    // 7. Dynamic Shoreline Interactables (updated to nearest chunk automatically!)
    this.driftwoodInteractable = {
      id: 'beach-driftwood',
      label: '[E] Sit on weathered driftwood',
      sublabel: 'Watch the endless sunset waves roll in',
      position: this.driftwoodWorldPos,
      radius: 2.3,
      onInteract: () => {
        const seat = this.driftwoodWorldPos.clone();
        seat.y = this.getSandHeight(seat.x, seat.z) + 0.36;
        callbacks.onInteractDriftwoodSit(seat, 0.04);
      },
    };

    this.relicInteractable = {
      id: 'beach-relic',
      label: '[E] Inspect glinting object in wet sand',
      sublabel: 'Washed ashore by the sunset tide',
      position: this.relicWorldPos,
      radius: 2.2,
      onInteract: () => {
        const item = SHORE_CURIOSITIES[this.curiosityCursor % SHORE_CURIOSITIES.length];
        this.curiosityCursor++;
        callbacks.onInteractShoreRelic(item.title, item.whisper);
      },
    };
  }

  public getSpawnPoint(): { position: THREE.Vector3; yaw: number; pitch: number } {
    // Spawn near the wet shoreline facing the melting sunset, crashing foam waves, and old pier pilings
    return {
      position: new THREE.Vector3(0, this.getSandHeight(0, 4.6), 4.6),
      yaw: 0.06,
      pitch: -0.02,
    };
  }

  public getWaterLevel(): number {
    return 0.08;
  }

  public isPointOverWater(_x: number, z: number): boolean {
    return z < 0.8;
  }

  public spawnWaterRipple(x: number, z: number, strength = 1.0): void {
    this.ripplePool[this.rippleCursor].set(x, z, this.elapsedCache, strength);
    this.rippleCursor = (this.rippleCursor + 1) % this.ripplePool.length;
  }

  public getSpatialAnchors(): SpatialAnchors {
    return this.spatialAnchors;
  }

  public getInteractables(): InteractableTarget[] {
    return [this.driftwoodInteractable, this.relicInteractable];
  }

  public setRainEnabled(enabled: boolean): void {
    this.rainTarget = enabled ? 1 : 0;
  }

  public applyWorldShift(_shift: WorldShiftState): void {
    // Sunset beach stays timeless
  }

  /**
   * Smooth coastal drift camera path centered around the player's current X along the infinite beach!
   */
  public getDriftWaypoints(anchorX = 0): DriftWaypoint[] {
    const cx = Math.round(anchorX / this.chunkWidth) * this.chunkWidth;
    const sunLook = new THREE.Vector3(cx + 3, 2.2, -45);
    return [
      { position: new THREE.Vector3(cx - 12, 1.85, 5.2), lookAt: sunLook },
      { position: new THREE.Vector3(cx + 2, 1.55, 2.4), lookAt: new THREE.Vector3(cx + 12, 1.4, -18) },
      { position: new THREE.Vector3(cx + 16, 1.75, 4.6), lookAt: new THREE.Vector3(cx + 6, 1.8, -28) },
      { position: new THREE.Vector3(cx + 9, 2.3, 9.8), lookAt: new THREE.Vector3(cx - 4, 1.4, -22) },
      { position: new THREE.Vector3(cx - 8, 1.7, 3.2), lookAt: new THREE.Vector3(cx - 16, 1.6, -24) },
    ];
  }

  public constrainPosition(desired: THREE.Vector3): WalkableResult {
    // INFINITE east-west walking along X! Bounded gently between shallow surf (z=0.6) and soft dunes (z=16.5)
    const x = desired.x;
    const z = Math.max(0.65, Math.min(16.5, desired.z));
    const elevation = this.getSandHeight(x, z);

    return {
      position: new THREE.Vector3(x, elevation, z),
      surface: 'earth',
      onDock: false,
      nearWater: z < 6.5,
      elevation,
    };
  }

  public update(dt: number, elapsed: number, playerPos: THREE.Vector3): void {
    this.elapsedCache = elapsed;
    this.rainCurrent += (this.rainTarget - this.rainCurrent) * Math.min(1, dt * 1.4);

    this.skyMaterial.uniforms.uTime.value = elapsed;
    this.oceanMaterial.uniforms.uTime.value = elapsed;
    this.sandMaterial.uniforms.uTime.value = elapsed;

    // Seamlessly follow player X along the infinite shoreline!
    this.skyMesh.position.set(playerPos.x, 0, playerPos.z);
    // Snap ocean/sand mesh X in 2m increments so vertex waves never micro-crawl with sub-meter steps
    const snappedX = Math.round(playerPos.x / 2) * 2;
    this.oceanMesh.position.x = snappedX;
    this.sandMesh.position.x = snappedX;

    // Keep spatial audio anchors centered around the player's current spot along the coast
    this.spatialAnchors.lake.set(playerPos.x, 0.4, -3.5);
    this.spatialAnchors.pines.set(playerPos.x, 3.0, 12.0);

    // Leapfrog the 3 repeating 64m coastal landmark chunks around the player
    const centerChunk = Math.round(playerPos.x / this.chunkWidth);
    const needed = [centerChunk - 1, centerChunk, centerChunk + 1];
    for (let i = 0; i < this.chunks.length; i++) {
      const chunk = this.chunks[i];
      if (chunk.chunkIndex !== needed[i]) {
        chunk.chunkIndex = needed[i];
        chunk.group.position.x = chunk.chunkIndex * this.chunkWidth;
      }

      // Gentle sea-breeze sway on coastal dune grass & glint pulse on washed-up curiosities
      for (const g of chunk.grassMeshes) {
        g.mesh.rotation.z = Math.sin(elapsed * 1.5 + g.phase) * 0.14;
      }
      chunk.relicMesh.rotation.y = elapsed * 0.9 + i;
      chunk.relicMesh.position.y =
        this.getSandHeight(chunk.group.position.x + chunk.relicLocalX, 2.35) +
        0.11 +
        Math.sin(elapsed * 2.2 + i) * 0.025;
    }

    // Snap dynamic driftwood & washed-up relic interactables to the center chunk nearest the player
    const midChunk = this.chunks[1];
    const dwX = midChunk.group.position.x + midChunk.driftwoodLocalX;
    this.driftwoodWorldPos.set(dwX, this.getSandHeight(dwX, 4.9) + 0.3, 4.9);

    const rlX = midChunk.group.position.x + midChunk.relicLocalX;
    this.relicWorldPos.set(rlX, this.getSandHeight(rlX, 2.35) + 0.25, 2.35);

    // Optional coastal dusk rainfall
    this.rainMaterial.opacity = this.rainCurrent * 0.34;
    if (this.rainCurrent > 0.01) {
      const posAttr = this.rainLines.geometry.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < this.rainDrops.length; i++) {
        const drop = this.rainDrops[i];
        drop.y -= drop.speed * dt;
        drop.x -= 1.2 * dt; // Brisk sea breeze slant
        if (drop.y < 0.05) {
          drop.y = 11 + Math.random() * 3.5;
          let dx = (Math.random() - 0.5) * 26;
          let dz = (Math.random() - 0.5) * 26;
          if (Math.hypot(dx, dz) < 1.3) dx += 2.0;
          drop.x = playerPos.x + dx;
          drop.z = playerPos.z + dz;
        }
        const idx = i * 6;
        this.rainPositions[idx] = drop.x;
        this.rainPositions[idx + 1] = drop.y;
        this.rainPositions[idx + 2] = drop.z;
        this.rainPositions[idx + 3] = drop.x - 0.06;
        this.rainPositions[idx + 4] = drop.y - 0.42;
        this.rainPositions[idx + 5] = drop.z;
      }
      posAttr.needsUpdate = true;
    }
  }

  public dispose(): void {
    this.textures.dispose();
    this.skyMaterial.dispose();
    this.oceanMaterial.dispose();
    this.sandMaterial.dispose();
    this.rainMaterial.dispose();
  }

  private getSandHeight(x: number, z: number): number {
    const slope = Math.max(0, (z + 1.5) * 0.055);
    const dunes =
      THREE.MathUtils.smoothstep(z, 6.5, 22.0) *
      (1.45 + Math.sin(x * 0.11) * 0.55 + Math.cos(x * 0.23 + z * 0.14) * 0.32);
    return slope + dunes - 0.08;
  }

  private buildCoastalChunk(chunkIndex: number): CoastalChunk {
    const group = new THREE.Group();
    group.position.x = chunkIndex * this.chunkWidth;

    const driftwoodMat = applyPS1VertexSnap(
      new THREE.MeshLambertMaterial({ map: this.textures.dockWood, color: 0xb29a8a })
    );
    const pilingMat = applyPS1VertexSnap(
      new THREE.MeshLambertMaterial({ map: this.textures.pilingWood, color: 0x614e4a })
    );
    const grassMat = applyPS1VertexSnap(
      new THREE.MeshLambertMaterial({ color: 0x5c4f3e, side: THREE.DoubleSide })
    );

    // 1. Weathered bleached driftwood log near the shore (sittable!)
    const driftwoodLocalX = 3.8;
    const dwLog = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.32, 3.4, 7), driftwoodMat);
    dwLog.rotation.z = Math.PI / 2;
    dwLog.rotation.y = 0.14;
    dwLog.position.set(driftwoodLocalX, this.getSandHeight(driftwoodLocalX, 4.9) + 0.18, 4.9);
    group.add(dwLog);

    // 2. Forgotten half-submerged old wooden pier pilings marching out into the sunset surf
    const pierX = -15.5;
    for (let p = 0; p < 6; p++) {
      const pz = -2.0 - p * 3.4;
      const h = 2.4 - p * 0.16;
      for (const side of [-1.0, 1.0]) {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.17, h, 6), pilingMat);
        post.position.set(pierX + side, h * 0.5 - 0.55, pz);
        post.rotation.z = ((p + side) % 3 - 1) * 0.06;
        group.add(post);
      }
    }

    // 3. Solitary weathered shore marker post on the twilight dunes
    const markerX = 21.0;
    const markerZ = 9.4;
    const markerPost = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 2.5, 6), pilingMat);
    markerPost.position.set(markerX, this.getSandHeight(markerX, markerZ) + 1.1, markerZ);
    markerPost.rotation.z = 0.05;
    group.add(markerPost);

    const pennant = new THREE.Mesh(
      new THREE.PlaneGeometry(0.65, 0.32),
      new THREE.MeshBasicMaterial({ color: 0x9e3a32, side: THREE.DoubleSide })
    );
    pennant.position.set(markerX + 0.32, this.getSandHeight(markerX, markerZ) + 2.05, markerZ);
    group.add(pennant);

    // 4. Glinting washed-up liminal curiosity resting in the wet sand
    const relicLocalX = -4.2;
    const relicMat = new THREE.MeshBasicMaterial({ color: 0xffd28a });
    const relicMesh = new THREE.Mesh(new THREE.OctahedronGeometry(0.11, 0), relicMat);
    relicMesh.scale.set(1.2, 0.65, 1.6);
    relicMesh.position.set(relicLocalX, this.getSandHeight(relicLocalX, 2.35) + 0.11, 2.35);
    group.add(relicMesh);

    // 5. Swaying coastal sea-oats / beach grass clusters along the upper dunes
    const grassMeshes: { mesh: THREE.Object3D; phase: number }[] = [];
    const bladeGeo = new THREE.ConeGeometry(0.04, 1.05, 4);
    for (let i = 0; i < 22; i++) {
      const gx = -29 + i * 2.75 + ((i * 7) % 3) * 0.45;
      const gz = 8.4 + ((i * 11) % 7) * 0.95;
      const tuft = new THREE.Group();
      for (let b = 0; b < 4; b++) {
        const blade = new THREE.Mesh(bladeGeo, grassMat);
        blade.position.set((b - 1.5) * 0.12, 0.45, ((b % 2) - 0.5) * 0.14);
        blade.rotation.z = (b - 1.5) * 0.14;
        tuft.add(blade);
      }
      tuft.position.set(gx, this.getSandHeight(gx, gz) - 0.08, gz);
      group.add(tuft);
      grassMeshes.push({ mesh: tuft, phase: i * 0.85 });
    }

    this.scene.add(group);
    return {
      group,
      chunkIndex,
      driftwoodLocalX,
      relicLocalX,
      relicMesh,
      grassMeshes,
    };
  }
}
