import * as THREE from 'three';
import type { DriftWaypoint } from '../core/AmbientCameraDrift';
import type {
  InteractableTarget,
  LiminalScene,
  RelicId,
  SpatialAnchors,
  SurfaceType,
  WalkableResult,
  WorldShiftState,
} from '../core/types';
import { buildRelicMesh } from '../fishing/RelicModels';
import {
  createContactShadow,
  createDistantMountainRing,
  createGroundLightPool,
  createLightHalo,
  createVolumetricCone,
} from '../rendering/AtmosphereProps';
import { applyPS1VertexSnap } from '../rendering/PS1Material';
import { createProceduralTextures, type TextureBundle } from '../rendering/ProceduralTextures';

const WATER_VERTEX = /* glsl */ `
uniform float uTime;
uniform float uRain;

varying vec3 vWorldPos;
varying vec2 vUv;
varying float vWaveHeight;

void main() {
  vUv = uv;
  vec3 pos = position;
  vec4 worldInit = modelMatrix * vec4(pos, 1.0);

  float w1 = sin(worldInit.x * 0.42 + uTime * 0.85) * 0.032;
  float w2 = cos(worldInit.z * 0.36 - uTime * 0.68) * 0.028;
  float w3 = sin((worldInit.x * 0.65 - worldInit.z * 0.52) + uTime * 1.35) * (0.015 + uRain * 0.012);
  float wave = w1 + w2 + w3;

  pos.y += wave;
  vWaveHeight = wave;

  vec4 worldPos = modelMatrix * vec4(pos, 1.0);
  vWorldPos = worldPos.xyz;
  gl_Position = projectionMatrix * viewMatrix * worldPos;
}
`;

const WATER_FRAGMENT = /* glsl */ `
precision highp float;

uniform float uTime;
uniform float uRain;
uniform vec3 uFogColor;
uniform float uFogDensity;
uniform vec3 uCabinLightPos;
uniform float uCabinWarmth;
uniform vec3 uLanternPos;
uniform float uLanternIntensity;
uniform vec3 uDistantLightPos;
uniform float uDistantLightAlpha;
uniform float uHorizonShimmer;
uniform float uDawnMix;
uniform vec4 uRipples[8]; // xy = world xz, z = startTime, w = strength

varying vec3 vWorldPos;
varying vec2 vUv;
varying float vWaveHeight;

float hash21(vec2 p) {
  p = fract(p * vec2(127.1, 311.7));
  p += dot(p, p + 34.5);
  return fract(p.x * p.y);
}

// Procedural expanding raindrop rings across the dark lake surface
float rainRipples(vec2 xz, float time) {
  vec2 cell = floor(xz * 1.15);
  vec2 local = fract(xz * 1.15) - 0.5;
  float h = hash21(cell);
  float t = fract(time * 0.68 + h * 6.283);
  vec2 offset = vec2(hash21(cell + 13.1) - 0.5, hash21(cell + 27.7) - 0.5) * 0.42;
  float dist = length(local - offset);
  float radius = t * 0.45;
  float ring = exp(-pow((dist - radius) * 28.0, 2.0)) * (1.0 - t);
  return ring;
}

void main() {
  vec3 viewVec = cameraPosition - vWorldPos;
  float viewDist = length(viewVec);
  vec3 V = viewVec / max(viewDist, 0.001);

  // Subtle normal perturbation from slow lake swells + ripple rings
  float nx = cos(vWorldPos.x * 0.8 + uTime * 1.1) * 0.09 + sin(vWorldPos.z * 1.4 - uTime * 1.6) * 0.05;
  float nz = sin(vWorldPos.z * 0.75 - uTime * 0.95) * 0.09 + cos(vWorldPos.x * 1.2 + uTime * 1.3) * 0.05;

  float eventRings = 0.0;
  for (int i = 0; i < 8; i++) {
    vec4 rp = uRipples[i];
    if (rp.w > 0.001) {
      float age = uTime - rp.z;
      if (age > 0.0 && age < 4.5) {
        float dist = length(vWorldPos.xz - rp.xy);
        float radius = age * 1.55;
        float fade = exp(-age * 0.95) * rp.w;
        float wave1 = sin((dist - radius) * 14.0) * exp(-abs(dist - radius) * 3.2);
        eventRings += max(0.0, wave1) * fade;
        vec2 dir = normalize(vWorldPos.xz - rp.xy + vec2(0.0001));
        nx += dir.x * wave1 * fade * 0.25;
        nz += dir.y * wave1 * fade * 0.25;
      }
    }
  }

  float rainRing = 0.0;
  if (uRain > 0.01) {
    float r1 = rainRipples(vWorldPos.xz, uTime);
    float r2 = rainRipples(vWorldPos.xz * 1.45 + vec2(17.3, 9.2), uTime * 1.13 + 0.4);
    float distFade = exp(-viewDist * 0.032);
    rainRing = (r1 + r2 * 0.75) * uRain * distFade;
  }

  vec3 N = normalize(vec3(nx, 1.0, nz));
  float fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.1);

  // Ink-black nocturnal lake base -> calm morning silver-blue water as dawn arrives
  vec3 nightDeep = vec3(0.003, 0.006, 0.012);
  vec3 dawnDeep = vec3(0.045, 0.088, 0.145);
  vec3 deepColor = mix(nightDeep, dawnDeep, uDawnMix);

  vec3 nightReflect = vec3(0.014, 0.026, 0.046) + vec3(0.008, 0.012, 0.02) * uHorizonShimmer;
  vec3 dawnReflect = vec3(0.28, 0.25, 0.30);
  vec3 skyReflect = mix(nightReflect, dawnReflect, uDawnMix);
  vec3 color = mix(deepColor, skyReflect, clamp(fresnel * 0.85 + vWaveHeight * 0.9, 0.0, 1.0));

  // Soft pale sunrise shimmer across the morning water toward the far shore
  if (uDawnMix > 0.01) {
    vec3 dawnSunDir = normalize(vec3(0.04, 0.16, -0.98));
    vec3 Hsun = normalize(dawnSunDir + V);
    float dawnStreak = pow(max(dot(normalize(vec3(N.x * 2.4, 1.0, N.z * 0.35)), Hsun), 0.0), 28.0);
    color += vec3(0.95, 0.52, 0.26) * dawnStreak * 0.65 * uDawnMix;
  }

  // Warm trembling reflection of the Cabin's single lit window
  vec3 toCabin = uCabinLightPos - vWorldPos;
  float cabinDist = length(toCabin);
  vec3 Lcabin = toCabin / max(cabinDist, 0.001);
  vec3 Hcabin = normalize(Lcabin + V);
  float cabinSpec = pow(max(dot(N, Hcabin), 0.0), 26.0);
  // Elongated smeared water reflection column
  float cabinStreak = pow(max(dot(normalize(vec3(N.x * 2.2, 1.0, N.z * 0.45)), Hcabin), 0.0), 18.0);
  float cabinAtten = 1.0 / (1.0 + cabinDist * cabinDist * 0.0085);
  vec3 cabinTint = mix(vec3(0.95, 0.32, 0.05), vec3(1.0, 0.46, 0.12), uCabinWarmth);
  color += cabinTint * (cabinSpec * 0.55 + cabinStreak * 0.65) * cabinAtten * (1.0 + uCabinWarmth * 0.55);

  // Warm intimate reflection of the Dock Lantern
  vec3 toLantern = uLanternPos - vWorldPos;
  float lanternDist = length(toLantern);
  vec3 Llantern = toLantern / max(lanternDist, 0.001);
  vec3 Hlantern = normalize(Llantern + V);
  float lanternSpec = pow(max(dot(N, Hlantern), 0.0), 22.0);
  float lanternPool = 1.0 / (1.0 + lanternDist * lanternDist * 0.11);
  color += vec3(1.0, 0.42, 0.09) * (lanternSpec * 0.65 + lanternPool * 0.16) * uLanternIntensity;

  // Faint distant unreachable shore light reflection (Matchbook relic)
  if (uDistantLightAlpha > 0.01) {
    vec3 toDist = uDistantLightPos - vWorldPos;
    vec3 Hdist = normalize(normalize(toDist) + V);
    float distStreak = pow(max(dot(normalize(vec3(N.x * 3.0, 1.0, N.z * 0.3)), Hdist), 0.0), 70.0);
    color += vec3(1.0, 0.38, 0.08) * distStreak * 0.7 * uDistantLightAlpha;
  }

  // Highlight active ripples (bobber/fish) & rainfall rings subtly
  color += vec3(0.08, 0.12, 0.17) * (eventRings * 0.55 + rainRing * 0.32);

  // Exponential distance fog matching Three.js FogExp2
  float fogFactor = 1.0 - exp(-uFogDensity * uFogDensity * viewDist * viewDist);
  color = mix(color, uFogColor, clamp(fogFactor, 0.0, 1.0));

  gl_FragColor = vec4(color, 1.0);
}
`;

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
uniform float uHorizonShimmer;
uniform float uDawnMix;
varying vec3 vLocalPos;

void main() {
  vec3 d = normalize(vLocalPos);
  float h = clamp(d.y, 0.0, 1.0);

  // Midnight 02:14 sky
  vec3 nightHorizon = vec3(0.008, 0.015, 0.028) * (1.35 + uHorizonShimmer * 0.22);
  vec3 nightZenith = vec3(0.002, 0.004, 0.009);
  vec3 nightSky = mix(nightHorizon, nightZenith, pow(h, 0.55));
  vec3 moonDir = normalize(vec3(0.22, 0.24, -0.94));
  float moonDot = max(dot(d, moonDir), 0.0);
  float halo = pow(moonDot, 16.0) * 0.04 + pow(moonDot, 160.0) * 0.09;
  nightSky += vec3(0.45, 0.58, 0.78) * halo;

  // Pale rose-gold morning sunrise sky over the far shore
  vec3 dawnHorizon = vec3(0.76, 0.42, 0.29);
  vec3 dawnMid = vec3(0.26, 0.30, 0.46);
  vec3 dawnZenith = vec3(0.075, 0.15, 0.32);
  vec3 dawnSky = mix(dawnHorizon, dawnMid, smoothstep(0.0, 0.28, h));
  dawnSky = mix(dawnSky, dawnZenith, smoothstep(0.22, 0.78, h));
  vec3 sunDir = normalize(vec3(0.04, 0.14, -0.98));
  float sunDot = max(dot(d, sunDir), 0.0);
  dawnSky += vec3(1.1, 0.65, 0.32) * (pow(sunDot, 10.0) * 0.36 + pow(sunDot, 140.0) * 0.65);
  dawnSky = mix(dawnSky, vec3(1.8, 1.35, 0.92), smoothstep(0.9975, 0.9992, sunDot));
  dawnSky = mix(dawnSky, uFogColor, (1.0 - smoothstep(0.0, 0.14, h)) * 0.35);

  vec3 sky = mix(nightSky, dawnSky, uDawnMix);
  gl_FragColor = vec4(sky, 1.0);
}
`;

interface PineTreeRef {
  group: THREE.Group;
  phase: number;
  amp: number;
}

interface MistWisp {
  mesh: THREE.Mesh;
  baseX: number;
  baseZ: number;
  speed: number;
  phase: number;
}

export type FireplaceMode = 'warm' | 'roaring' | 'embers' | 'out';

export interface DarkLakeCallbacks {
  onInteractSit: () => void;
  onInteractBucket: () => void;
  onInteractCabinWindow: () => void;
  onInteractCabinDoor: () => void;
  onInteractLantern: () => void;
  onInteractCabinChair: (seatPos: THREE.Vector3, facingYaw: number) => void;
  onInteractFiresideSit: (seatPos: THREE.Vector3, facingYaw: number, facingPitch: number) => void;
  onInteractFireplace: (mode: FireplaceMode, level: number) => void;
  onInteractCabinRadio: () => void;
  onInteractCabinNote: () => void;
  onInteractCabinLamp: (lit: boolean) => void;
  onReadFieldGuide: () => void;
  onBoardRowboat: () => void;
  onLetMorningCome: () => void;
}

/**
 * Scene 01: The Dark Lake at Night
 * A foggy Pacific Northwest lake cove with an old weathered wooden dock,
 * a lone timber cabin with one glowing amber window, silhouettes of dark pines,
 * optional rain on the water, and subtle atmospheric shifts tied to Memory Relics.
 */
export class DarkLakeScene implements LiminalScene {
  public readonly id = 'dark-lake';
  public readonly title = '01 · THE DARK LAKE';
  public readonly scene: THREE.Scene;

  private readonly textures: TextureBundle;
  private readonly fog: THREE.FogExp2;
  private readonly hemiLight: THREE.HemisphereLight;
  private readonly dirLight: THREE.DirectionalLight;
  private readonly waterMaterial: THREE.ShaderMaterial;
  private readonly skyMaterial: THREE.ShaderMaterial;
  private readonly nightFogColor = new THREE.Color(0x101925);
  private readonly dawnFogColor = new THREE.Color(0x887f8c);
  private readonly nightHemiSky = new THREE.Color(0x5d7ca0);
  private readonly dawnHemiSky = new THREE.Color(0xe6d3c6);
  private readonly nightHemiGround = new THREE.Color(0x1a222b);
  private readonly dawnHemiGround = new THREE.Color(0x4a5562);
  private readonly nightDirColor = new THREE.Color(0x9bb8dd);
  private readonly dawnDirColor = new THREE.Color(0xffd0a0);
  private readonly workFogColor = new THREE.Color();
  private dawnMix = 0;

  // Endgame wooden rowboat & far-shore landing post
  private readonly rowboatGroup: THREE.Group;
  private readonly leftOarPivot: THREE.Group;
  private readonly rightOarPivot: THREE.Group;
  private readonly farShoreGroup: THREE.Group;
  private readonly rowboatInteractable: InteractableTarget;
  private readonly morningInteractable: InteractableTarget;
  private inRowboat = false;
  private rowboatProgress = 0;
  private oarPhase = 0;
  private oarSoundCooldown = 0;

  private readonly cabinLight: THREE.PointLight;
  private readonly cabinInteriorLight: THREE.PointLight;
  private readonly cabinEmberLight: THREE.PointLight;
  private readonly coalBedMat: THREE.MeshBasicMaterial;
  private readonly fireFlames: { mesh: THREE.Mesh; baseScale: THREE.Vector3; baseY: number; phase: number; speed: number }[] = [];
  private readonly fireSparks: { mesh: THREE.Mesh; life: number; maxLife: number; vx: number; vy: number; vz: number }[] = [];
  private readonly cabinLampShadeMat: THREE.MeshBasicMaterial;
  private readonly cabinWindowMat: THREE.MeshBasicMaterial;
  private readonly cabinWindowBeamMat: THREE.ShaderMaterial;
  private readonly cabinWindowHalo: THREE.Sprite;
  private readonly cabinLampHalo: THREE.Sprite;
  private readonly dockLanternHalo: THREE.Sprite;
  private readonly chimneySmoke: { mesh: THREE.Mesh; life: number; maxLife: number; driftX: number; driftZ: number }[] = [];
  private readonly lanternMoths: { mesh: THREE.Mesh; anchor: THREE.Vector3; radius: number; speed: number; phase: number }[] = [];
  private readonly chimneyTopWorldPos = new THREE.Vector3();
  private readonly cabinDoorPivot: THREE.Group;
  private readonly cabinDoorInteractable: InteractableTarget;
  private readonly cabinRadioInteractable: InteractableTarget;
  private readonly cabinFireplaceInteractable: InteractableTarget;
  private readonly cabinFiresideSeatInteractable: InteractableTarget;
  private readonly cabinRelicShelf: THREE.Group;
  private readonly secondMugGroup: THREE.Group;
  private readonly cabinSeatWorldPos = new THREE.Vector3();
  private readonly firesideSeatWorldPos = new THREE.Vector3();
  private readonly firesideFireWorldPos = new THREE.Vector3();
  private fireplaceMode: FireplaceMode = 'warm';
  private fireIntensityTarget = 1.0;
  private fireIntensityCurrent = 1.0;
  private readonly coalColorOut = new THREE.Color(0x221714);
  private readonly coalColorWarm = new THREE.Color(0xd83f12);
  private readonly coalColorRoaring = new THREE.Color(0xff7224);
  private readonly dockLanternGroup: THREE.Group;
  private readonly dockLanternLight: THREE.PointLight;
  private readonly distantLightMesh: THREE.Mesh;

  private readonly bucketFishGroup: THREE.Group;
  private readonly pines: PineTreeRef[] = [];
  private readonly mistWisps: MistWisp[] = [];
  private readonly rainLines: THREE.LineSegments;
  private readonly rainMaterial: THREE.LineBasicMaterial;
  private readonly rainPositions: Float32Array;
  private readonly rainDrops: { x: number; y: number; z: number; speed: number }[] = [];

  private readonly interactables: InteractableTarget[] = [];
  private readonly ripplePool: THREE.Vector4[] = [];
  private rippleCursor = 0;

  private rainTarget = 0;
  private rainCurrent = 0;
  private baseFogDensity = 0.036;
  private worldShift: WorldShiftState = {
    discoveredCount: 0,
    totalTracksFound: 0,
    unlockedStems: {
      padBass: true,
      vibraphone: false,
      tremoloGuitar: false,
      brushedDrums: false,
      memoryTape: false,
    },
    cabinWarmth: 0,
    fogDensityShift: 0,
    distantLightVisible: false,
    horizonShimmer: 0,
    radioClarity: 0.15,
    dinerWarmth: 0,
    secondCabinMug: false,
    litZenLanternCount: 0,
    rowboatAvailable: false,
    dawnActive: false,
  };
  private elapsedCache = 0;
  private lanternManualDim = false;
  private cabinLampLit = true;
  private cabinDoorOpen = false;
  private cabinDoorAngle = 0;
  private displayedRelicKey = '';

  private readonly spatialAnchors: SpatialAnchors = {
    lake: new THREE.Vector3(0, 0.2, -13),
    cabin: new THREE.Vector3(-8.4, 2.2, -3.5),
    pines: new THREE.Vector3(8, 5, 4),
  };

  private readonly cabinCenter = new THREE.Vector2(-8.8, -6.2);
  private readonly cabinYaw = 0.88;
  private readonly cabinBaseY: number;
  private readonly porchTopY: number;

  constructor(callbacks: DarkLakeCallbacks) {
    this.scene = new THREE.Scene();
    const fogColor = new THREE.Color(0x101925);
    this.scene.background = fogColor;
    this.fog = new THREE.FogExp2(fogColor.getHex(), this.baseFogDensity);
    this.scene.fog = this.fog;

    this.textures = createProceduralTextures();

    for (let i = 0; i < 8; i++) {
      this.ripplePool.push(new THREE.Vector4(0, 0, -999, 0));
    }

    // 1. Lighting: Nocturnal moonlit fill (morphs into warm morning light at dawn)
    this.hemiLight = new THREE.HemisphereLight(0x5d7ca0, 0x1a222b, 0.48);
    this.scene.add(this.hemiLight);

    this.dirLight = new THREE.DirectionalLight(0x9bb8dd, 0.34);
    this.dirLight.position.set(16, 28, -32);
    this.scene.add(this.dirLight);

    // 2. Nocturnal hazy sky dome -> pale morning dawn sky
    this.skyMaterial = new THREE.ShaderMaterial({
      vertexShader: SKY_VERTEX,
      fragmentShader: SKY_FRAGMENT,
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        uFogColor: { value: fogColor.clone() },
        uHorizonShimmer: { value: 0 },
        uDawnMix: { value: 0 },
      },
    });
    const skyMesh = new THREE.Mesh(new THREE.SphereGeometry(140, 20, 12), this.skyMaterial);
    this.scene.add(skyMesh);

    // 3. Dark reflective lake surface
    const cabinLightWorldPos = new THREE.Vector3(-7.4, 2.35, -3.1);
    const lanternWorldPos = new THREE.Vector3(1.3, 2.3, -12.1);
    const distantLightPos = new THREE.Vector3(11.5, 2.4, -56.0);

    this.waterMaterial = new THREE.ShaderMaterial({
      vertexShader: WATER_VERTEX,
      fragmentShader: WATER_FRAGMENT,
      uniforms: {
        uTime: { value: 0 },
        uRain: { value: 0 },
        uFogColor: { value: fogColor.clone() },
        uFogDensity: { value: this.baseFogDensity },
        uCabinLightPos: { value: cabinLightWorldPos.clone() },
        uCabinWarmth: { value: 0 },
        uLanternPos: { value: lanternWorldPos.clone() },
        uLanternIntensity: { value: 1.0 },
        uDistantLightPos: { value: distantLightPos.clone() },
        uDistantLightAlpha: { value: 0 },
        uHorizonShimmer: { value: 0 },
        uDawnMix: { value: 0 },
        uRipples: { value: this.ripplePool },
      },
    });
    const waterGeo = new THREE.PlaneGeometry(240, 240, 72, 72);
    waterGeo.rotateX(-Math.PI / 2);
    const waterMesh = new THREE.Mesh(waterGeo, this.waterMaterial);
    waterMesh.position.set(0, 0, -45);
    this.scene.add(waterMesh);

    // 4. Crescent cove shoreline terrain
    this.buildShorelineTerrain();

    // 5. Old weathered wooden dock + lantern + bucket + tackle box
    const dockRefs = this.buildWoodenDock(lanternWorldPos);
    this.dockLanternGroup = dockRefs.lanternGroup;
    this.dockLanternLight = dockRefs.lanternLight;
    this.dockLanternHalo = dockRefs.lanternHalo;
    this.bucketFishGroup = dockRefs.bucketFishGroup;

    // 6. Lone timber cabin with one glowing amber window & walkable warm interior
    this.cabinBaseY = this.getTerrainHeight(this.cabinCenter.x, this.cabinCenter.y) - 0.15;
    this.porchTopY = this.cabinBaseY + 0.47;
    const cabinRefs = this.buildCabin(cabinLightWorldPos);
    this.cabinLight = cabinRefs.windowLight;
    this.cabinInteriorLight = cabinRefs.interiorLight;
    this.cabinEmberLight = cabinRefs.emberLight;
    this.coalBedMat = cabinRefs.coalBedMat;
    this.cabinLampShadeMat = cabinRefs.lampShadeMat;
    this.cabinWindowMat = cabinRefs.windowMat;
    this.cabinWindowBeamMat = cabinRefs.windowBeamMat;
    this.cabinWindowHalo = cabinRefs.windowHalo;
    this.cabinLampHalo = cabinRefs.lampHalo;
    this.chimneyTopWorldPos.copy(cabinRefs.chimneyTopWorldPos);
    this.cabinDoorPivot = cabinRefs.doorPivot;
    this.cabinRelicShelf = cabinRefs.relicShelf;
    this.secondMugGroup = cabinRefs.secondMugGroup;
    this.cabinSeatWorldPos.copy(cabinRefs.chairSeatPos);
    this.firesideSeatWorldPos.copy(cabinRefs.firesideSeatPos);
    this.firesideFireWorldPos.copy(cabinRefs.fireplaceWorldPos);

    // 7. Surrounding silhouetted Pacific Northwest pines, distant mountain ridge & mossy boulders
    this.scene.add(createDistantMountainRing(96, 20, 0x162230, 1.4));
    this.buildPineForest();
    this.buildShorelineRocksAndReeds();
    this.buildLivingAtmosphere(lanternWorldPos, cabinLightWorldPos);

    // 8. Distant unreachable amber light across the fogged lake (Matchbook relic)
    const distantMat = new THREE.MeshBasicMaterial({
      color: 0xffa64d,
      fog: false,
      transparent: true,
      opacity: 0,
    });
    this.distantLightMesh = new THREE.Mesh(new THREE.SphereGeometry(0.28, 6, 6), distantMat);
    this.distantLightMesh.position.copy(distantLightPos);
    this.scene.add(this.distantLightMesh);

    // 8b. Endgame Wooden Rowboat moored by the dock + Far-Shore Lantern Post
    const boatRefs = this.buildWoodenRowboat();
    this.rowboatGroup = boatRefs.boatGroup;
    this.leftOarPivot = boatRefs.leftOarPivot;
    this.rightOarPivot = boatRefs.rightOarPivot;
    this.rowboatGroup.visible = false;
    this.scene.add(this.rowboatGroup);

    this.farShoreGroup = this.buildFarShoreLanding();
    this.farShoreGroup.visible = false;
    this.scene.add(this.farShoreGroup);

    // 9. Low-drifting surface mist wisps over the dark lake
    this.buildMistWisps();

    // 10. Crisp diagonal rain streak lines (toggled smoothly on/off — no blocky squares!)
    const rainCount = 520;
    this.rainPositions = new Float32Array(rainCount * 6);
    for (let i = 0; i < rainCount; i++) {
      const rx = (Math.random() - 0.5) * 28;
      const ry = Math.random() * 13;
      const rz = (Math.random() - 0.5) * 28;
      this.rainDrops.push({ x: rx, y: ry, z: rz, speed: 12 + Math.random() * 5 });
      const idx = i * 6;
      this.rainPositions[idx] = rx;
      this.rainPositions[idx + 1] = ry;
      this.rainPositions[idx + 2] = rz;
      this.rainPositions[idx + 3] = rx - 0.04;
      this.rainPositions[idx + 4] = ry - 0.42;
      this.rainPositions[idx + 5] = rz;
    }
    const rainGeo = new THREE.BufferGeometry();
    rainGeo.setAttribute('position', new THREE.BufferAttribute(this.rainPositions, 3));
    this.rainMaterial = new THREE.LineBasicMaterial({
      color: 0x8ea9c4,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    this.rainLines = new THREE.LineSegments(rainGeo, this.rainMaterial);
    this.rainLines.frustumCulled = false;
    this.scene.add(this.rainLines);

    // 11. Contextual interactables
    this.interactables.push(
      {
        id: 'dock-edge',
        label: '[E] Sit on dock edge',
        sublabel: 'Watch the dark water',
        position: new THREE.Vector3(0, 0.9, -12.3),
        radius: 2.0,
        onInteract: callbacks.onInteractSit,
      },
      {
        id: 'lake-field-guide',
        label: '[E] Read weathered dockside log',
        sublabel: 'Tackle notes pinned beside the dock entrance',
        position: new THREE.Vector3(-1.32, 1.48, 0.25),
        radius: 2.6,
        onInteract: callbacks.onReadFieldGuide,
      },
      {
        id: 'bucket',
        label: '[E] Inspect fishing bucket',
        sublabel: 'Weathered galvanized tin',
        position: new THREE.Vector3(-1.05, 1.0, -11.35),
        radius: 1.8,
        onInteract: callbacks.onInteractBucket,
      },
      {
        id: 'lantern',
        label: '[E] Toggle dock lantern',
        sublabel: 'Dim amber oil lamp',
        position: new THREE.Vector3(1.25, 1.6, -12.05),
        radius: 1.9,
        onInteract: () => {
          this.lanternManualDim = !this.lanternManualDim;
          callbacks.onInteractLantern();
        },
      },
      {
        id: 'cabin-window',
        label: '[E] Listen at cabin window',
        sublabel: 'One light is still on inside',
        position: cabinRefs.windowWorldPos,
        radius: 2.8,
        onInteract: callbacks.onInteractCabinWindow,
      },
      {
        id: 'cabin-door',
        label: '[E] Try cabin front door',
        sublabel: 'Locked from the inside',
        position: cabinRefs.doorWorldPos,
        radius: 2.5,
        onInteract: callbacks.onInteractCabinDoor,
      },
      {
        id: 'cabin-chair',
        label: '[E] Sit by the cabin window',
        sublabel: 'Watch the rain across the lake',
        position: cabinRefs.chairWorldPos,
        radius: 2.1,
        onInteract: () => {
          // Face out through the glowing cabin window toward the dark lake & dock lantern
          const lookOutYaw = Math.atan2(
            -(0.95 - this.cabinSeatWorldPos.x),
            -(-11.5 - this.cabinSeatWorldPos.z)
          );
          callbacks.onInteractCabinChair(this.cabinSeatWorldPos.clone(), lookOutYaw);
        },
      },
      {
        id: 'cabin-radio',
        label: '[E] Tune vintage cabin radio',
        sublabel: 'Warm amber tuning dial',
        position: cabinRefs.radioWorldPos,
        radius: 2.1,
        onInteract: callbacks.onInteractCabinRadio,
      },
      {
        id: 'cabin-note',
        label: '[E] Read notebook & postcard',
        sublabel: 'Handwritten ink on the desk',
        position: cabinRefs.noteWorldPos,
        radius: 2.0,
        onInteract: callbacks.onInteractCabinNote,
      },
      {
        id: 'cabin-lamp',
        label: '[E] Toggle cabin table lamp',
        sublabel: 'Warm amber lampshade',
        position: cabinRefs.lampWorldPos,
        radius: 2.0,
        onInteract: () => {
          this.cabinLampLit = !this.cabinLampLit;
          callbacks.onInteractCabinLamp(this.cabinLampLit);
        },
      },
      {
        id: 'cabin-fireplace',
        label: '[E] Stoke fireplace (Crackling → Roaring)',
        sublabel: 'Stone hearth with glowing firewood',
        position: cabinRefs.fireplaceWorldPos,
        radius: 2.7,
        onInteract: () => {
          const { mode, level } = this.cycleFireplaceMode();
          callbacks.onInteractFireplace(mode, level);
        },
      },
      {
        id: 'cabin-fireside-seat',
        label: '[E] Sit by the fireplace',
        sublabel: 'Settle in front of the warm hearth',
        position: cabinRefs.firesideCushionPos,
        radius: 1.9,
        onInteract: () => {
          const lookFireYaw = Math.atan2(
            -(this.firesideFireWorldPos.x - this.firesideSeatWorldPos.x),
            -(this.firesideFireWorldPos.z - this.firesideSeatWorldPos.z)
          );
          callbacks.onInteractFiresideSit(this.firesideSeatWorldPos.clone(), lookFireYaw, -0.16);
        },
      }
    );
    this.rowboatInteractable = {
      id: 'lake-rowboat',
      label: '[E] Step into the wooden rowboat',
      sublabel: 'Moored gently beside the dock',
      position: new THREE.Vector3(-2.1, 0.9, -12.3),
      radius: 0,
      onInteract: callbacks.onBoardRowboat,
    };
    this.morningInteractable = {
      id: 'lake-let-morning-come',
      label: '[E] Let morning come',
      sublabel: 'The far shore is quiet and close',
      position: new THREE.Vector3(0, 1.35, -51.4),
      radius: 0,
      onInteract: callbacks.onLetMorningCome,
    };
    this.interactables.push(this.rowboatInteractable, this.morningInteractable);
    this.cabinDoorInteractable = this.interactables.find((i) => i.id === 'cabin-door')!;
    this.cabinRadioInteractable = this.interactables.find((i) => i.id === 'cabin-radio')!;
    this.cabinFireplaceInteractable = this.interactables.find((i) => i.id === 'cabin-fireplace')!;
    this.cabinFiresideSeatInteractable = this.interactables.find((i) => i.id === 'cabin-fireside-seat')!;
  }

  public getSpawnPoint(): { position: THREE.Vector3; yaw: number; pitch: number } {
    // Spawn near the dock start framing BOTH the wooden dock + lantern AND the lone glowing cabin window
    return {
      position: new THREE.Vector3(0.28, 0.76, 1.65),
      yaw: 0.34,
      pitch: -0.04,
    };
  }

  public getWaterLevel(): number {
    return 0;
  }

  public isPointOverWater(x: number, z: number): boolean {
    return this.getTerrainHeight(x, z) < -0.15;
  }

  public spawnWaterRipple(x: number, z: number, strength = 1.0): void {
    this.ripplePool[this.rippleCursor].set(x, z, this.elapsedCache, strength);
    this.rippleCursor = (this.rippleCursor + 1) % this.ripplePool.length;
  }

  public addFishToBucket(fishColor: number): void {
    if (this.bucketFishGroup.children.length >= 6) return;
    const mat = applyPS1VertexSnap(
      new THREE.MeshLambertMaterial({ color: fishColor })
    );
    const mesh = new THREE.Mesh(new THREE.ConeGeometry(0.065, 0.24, 5), mat);
    const idx = this.bucketFishGroup.children.length;
    const angle = idx * 1.1;
    mesh.position.set(Math.cos(angle) * 0.08, 0.17 + idx * 0.015, Math.sin(angle) * 0.08);
    mesh.rotation.set(0.35 + (idx % 2) * 0.2, angle, 0.25);
    this.bucketFishGroup.add(mesh);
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

  public isCabinDoorOpen(): boolean {
    return this.cabinDoorOpen;
  }

  public setCabinDoorOpen(open: boolean): void {
    this.cabinDoorOpen = open;
    this.cabinDoorInteractable.label = open
      ? '[E] Close cabin door'
      : '[E] Open cabin door';
  }

  public updateCabinDoorPrompt(hasKey: boolean): void {
    if (this.cabinDoorOpen) {
      this.cabinDoorInteractable.label = '[E] Close cabin door';
    } else if (hasKey) {
      this.cabinDoorInteractable.label = '[E] Unlock & open cabin door (Key #4)';
    } else {
      this.cabinDoorInteractable.label = '[E] Try cabin front door (Locked)';
    }
  }

  public updateCabinRadioPrompt(playingTape: boolean, foundTracks: number, spotifyPlaying: boolean): void {
    if (spotifyPlaying) {
      this.cabinRadioInteractable.label = '[E] Turn cabin radio dial (Next Spotify track)';
    } else if (playingTape) {
      this.cabinRadioInteractable.label = '[E] Stop tape playback & tune FM radio';
    } else if (foundTracks > 0) {
      this.cabinRadioInteractable.label = '[E] Play recovered tape on cabin radio';
    } else {
      this.cabinRadioInteractable.label = '[E] Tune vintage cabin radio';
    }
  }

  public setFiresideSeatAvailable(available: boolean): void {
    this.cabinFiresideSeatInteractable.radius = available ? 1.9 : 0;
  }

  private cycleFireplaceMode(): { mode: FireplaceMode; level: number } {
    const order: FireplaceMode[] = ['warm', 'roaring', 'embers', 'out'];
    const next = order[(order.indexOf(this.fireplaceMode) + 1) % order.length];
    this.fireplaceMode = next;
    const levels: Record<FireplaceMode, number> = {
      warm: 1.0,
      roaring: 1.55,
      embers: 0.28,
      out: 0.0,
    };
    this.fireIntensityTarget = levels[next];

    const labels: Record<FireplaceMode, string> = {
      warm: '[E] Stoke fireplace (Crackling → Roaring)',
      roaring: '[E] Bank fireplace to low embers',
      embers: '[E] Dampen fireplace embers',
      out: '[E] Light the cabin fireplace',
    };
    this.cabinFireplaceInteractable.label = labels[next];

    // Burst lively rising sparks upward when stoking or re-lighting the hearth
    if (next === 'roaring' || next === 'warm') {
      for (const sp of this.fireSparks) {
        sp.life = Math.random() * 0.25;
        sp.maxLife = 0.75 + Math.random() * 1.1;
        sp.mesh.position.set(
          -0.65 + (Math.random() - 0.5) * 0.45,
          0.78 + Math.random() * 0.14,
          -1.82 + (Math.random() - 0.5) * 0.24
        );
        sp.vx = (Math.random() - 0.5) * 0.28;
        sp.vy = (next === 'roaring' ? 0.72 : 0.48) + Math.random() * 0.55;
        sp.vz = (Math.random() - 0.5) * 0.22;
      }
    }

    return { mode: next, level: this.fireIntensityTarget };
  }

  /**
   * Displays physical low-poly 3D keepsakes of all discovered Memory Relics on the cabin desk.
   */
  public syncRelicDisplay(discovered: RelicId[]): void {
    const key = discovered.join(',');
    if (key === this.displayedRelicKey) return;
    this.displayedRelicKey = key;

    while (this.cabinRelicShelf.children.length > 0) {
      this.cabinRelicShelf.remove(this.cabinRelicShelf.children[0]);
    }

    const slots: [number, number, number, number][] = [
      [-0.58, 0.08, 0.04, 0.25],
      [-0.22, 0.07, -0.05, -0.35],
      [0.14, 0.06, 0.08, 0.6],
      [0.48, 0.06, -0.04, -0.2],
      [-0.42, 0.09, -0.22, 0.4],
      [0.32, 0.07, -0.22, -0.5],
    ];

    discovered.forEach((id, idx) => {
      const mesh = buildRelicMesh(id, this.textures);
      const [sx, sy, sz, rotY] = slots[idx % slots.length];
      mesh.scale.setScalar(0.82);
      mesh.position.set(sx, sy, sz);
      mesh.rotation.y = rotY;
      this.cabinRelicShelf.add(mesh);
    });
  }

  /**
   * Checks whether an arbitrary world position (player OR drift camera) is inside the cabin walls.
   */
  public isPositionInsideCabin(pos: THREE.Vector3): boolean {
    const local = this.worldToCabinLocal(pos.x, pos.z);
    return (
      local.lx > -2.65 &&
      local.lx < 2.65 &&
      local.lz > -2.15 &&
      local.lz < 2.22 &&
      pos.y < this.cabinBaseY + 3.2
    );
  }

  /**
   * Smooth cinematic waypoints for hands-off Ambient Camera Drift on a side monitor.
   * When the cabin is unlocked, runs one unbroken Steadicam loop gliding from the crackling
   * fireplace & warm window out through the open doorway, across the dark lake, and back inside!
   */
  public getDriftWaypoints(includeInterior: boolean): DriftWaypoint[] {
    if (includeInterior) {
      const toWorld = (lx: number, ly: number, lz: number) => {
        const w = this.cabinLocalToWorld(lx, lz);
        return new THREE.Vector3(w.x, this.cabinBaseY + ly, w.z);
      };
      const hearthLook = toWorld(-0.65, 1.05, -1.82);
      const deskWindowLook = toWorld(1.2, 1.65, 2.5);
      const porchExitLook = toWorld(-1.0, 1.5, 6.2);
      const dockLantern = new THREE.Vector3(0.95, 1.9, -12.1);
      const cabinGlow = new THREE.Vector3(-7.6, 2.5, -5.0);

      return [
        // 1. Inside cabin admiring crackling fireplace & cozy room
        { position: toWorld(0.35, 1.8, 0.1), lookAt: hearthLook },
        // 2. Panning across warm lamp desk toward the glowing lake window
        { position: toWorld(0.55, 1.82, 0.75), lookAt: deskWindowLook },
        // 3. Approaching open doorway from inside
        { position: toWorld(-1.0, 1.72, 0.95), lookAt: porchExitLook },
        // 4. Gliding cleanly through open doorway onto wooden porch
        { position: toWorld(-1.0, 1.72, 3.35), lookAt: dockLantern },
        // 5. Sweeping off porch steps toward the wooden dock
        { position: new THREE.Vector3(-2.6, 2.3, -1.4), lookAt: dockLantern },
        // 6. Drifting down the dock planks past the lantern & bucket
        { position: new THREE.Vector3(1.15, 2.1, -9.8), lookAt: new THREE.Vector3(0.2, 1.2, -16.0) },
        // 7. Floating out over the black lake looking back at the glowing cabin in the fog
        { position: new THREE.Vector3(3.6, 2.1, -14.4), lookAt: cabinGlow },
        { position: new THREE.Vector3(-1.8, 2.35, -14.6), lookAt: cabinGlow },
        // 8. Gliding back up the wooden stairs to the open cabin doorway
        { position: toWorld(-1.0, 1.78, 5.2), lookAt: toWorld(-1.0, 1.65, 0.0) },
        { position: toWorld(-1.0, 1.72, 2.85), lookAt: hearthLook },
        { position: toWorld(-0.85, 1.75, 0.85), lookAt: hearthLook },
      ];
    }

    return [
      { position: new THREE.Vector3(0.4, 2.35, 1.3), lookAt: new THREE.Vector3(-4.5, 2.1, -6.8) },
      { position: new THREE.Vector3(1.1, 2.15, -7.8), lookAt: new THREE.Vector3(0.4, 1.4, -14.0) },
      { position: new THREE.Vector3(4.2, 2.0, -14.2), lookAt: new THREE.Vector3(-7.6, 2.5, -5.0) },
      { position: new THREE.Vector3(-1.8, 2.25, -14.8), lookAt: new THREE.Vector3(-8.0, 2.6, -5.2) },
      { position: new THREE.Vector3(-3.8, 2.65, -2.4), lookAt: new THREE.Vector3(-8.4, 2.8, -5.8) },
    ];
  }

  public applyWorldShift(shift: WorldShiftState): void {
    this.worldShift = shift;
    this.waterMaterial.uniforms.uCabinWarmth.value = shift.cabinWarmth;
    this.waterMaterial.uniforms.uHorizonShimmer.value = shift.horizonShimmer;
    this.skyMaterial.uniforms.uHorizonShimmer.value = shift.horizonShimmer;
    this.secondMugGroup.visible = shift.secondCabinMug;

    const showBoat = shift.rowboatAvailable || shift.dawnActive;
    this.rowboatGroup.visible = showBoat;
    this.farShoreGroup.visible = showBoat;
    this.refreshRowboatInteractables();
  }

  public isInRowboat(): boolean {
    return this.inRowboat;
  }

  public hasReachedFarShore(): boolean {
    return this.rowboatProgress >= 0.99;
  }

  public boardRowboat(): THREE.Vector3 {
    this.inRowboat = true;
    this.rowboatProgress = 0;
    this.oarPhase = 0;
    this.oarSoundCooldown = 0.6;
    this.refreshRowboatInteractables();
    this.positionRowboatFromProgress(this.elapsedCache);
    return new THREE.Vector3(
      this.rowboatGroup.position.x,
      this.rowboatGroup.position.y + 1.15,
      this.rowboatGroup.position.z + 0.15
    );
  }

  public exitRowboatToDock(): { position: THREE.Vector3; yaw: number } {
    this.inRowboat = false;
    this.rowboatProgress = 0;
    this.positionRowboatFromProgress(this.elapsedCache);
    this.refreshRowboatInteractables();
    return { position: new THREE.Vector3(0, 0.76, -11.4), yaw: 0 };
  }

  /**
   * Advances the calm rowboat glide across the lake toward the far-shore lantern post.
   */
  public stepRowboat(
    dt: number,
    elapsed: number,
    rowing: boolean
  ): { seatEyePos: THREE.Vector3; rollTilt: number; oarSplashed: boolean; arrivedJustNow: boolean } {
    const prevArrived = this.rowboatProgress >= 0.99;
    let oarSplashed = false;

    if (this.rowboatProgress < 1.0) {
      // Gentle current drifts slowly forward even hands-off; holding W or Click rows smoothly
      const speed = rowing ? 0.072 : 0.016;
      this.rowboatProgress = Math.min(1.0, this.rowboatProgress + speed * dt);

      const oarRate = rowing ? 3.2 : 1.0;
      this.oarPhase += dt * oarRate;
      const sweep = Math.sin(this.oarPhase) * (rowing ? 0.42 : 0.12);
      const dip = Math.cos(this.oarPhase) * (rowing ? 0.18 : 0.05);
      this.leftOarPivot.rotation.set(dip, sweep, -0.18);
      this.rightOarPivot.rotation.set(dip, -sweep, 0.18);

      this.oarSoundCooldown -= dt;
      if (rowing && this.oarSoundCooldown <= 0) {
        this.oarSoundCooldown = 1.45;
        oarSplashed = true;
        this.spawnWaterRipple(this.rowboatGroup.position.x - 1.1, this.rowboatGroup.position.z, 0.75);
        this.spawnWaterRipple(this.rowboatGroup.position.x + 1.1, this.rowboatGroup.position.z, 0.75);
      }
    } else {
      // Rest oars calmly in the water once arrived at the far-shore lantern post
      this.leftOarPivot.rotation.set(0, 0, -0.14);
      this.rightOarPivot.rotation.set(0, 0, 0.14);
    }

    this.positionRowboatFromProgress(elapsed);
    const arrivedJustNow = !prevArrived && this.rowboatProgress >= 0.99;
    if (arrivedJustNow) {
      this.refreshRowboatInteractables();
    }

    const seatEyePos = new THREE.Vector3(
      this.rowboatGroup.position.x,
      this.rowboatGroup.position.y + 1.16,
      this.rowboatGroup.position.z + 0.15
    );
    return {
      seatEyePos,
      rollTilt: this.rowboatGroup.rotation.z * 0.45,
      oarSplashed,
      arrivedJustNow,
    };
  }

  private positionRowboatFromProgress(elapsed: number): void {
    const t = this.rowboatProgress;
    const smoothT = t * t * (3 - 2 * t);
    const bx = THREE.MathUtils.lerp(-2.35, 0.0, smoothT);
    const bz = THREE.MathUtils.lerp(-12.3, -48.8, smoothT);
    const bobY = 0.06 + Math.sin(elapsed * 1.45) * 0.032;
    this.rowboatGroup.position.set(bx, bobY, bz);
    this.rowboatGroup.rotation.z = Math.sin(elapsed * 1.05) * 0.028;
    this.rowboatGroup.rotation.x = Math.cos(elapsed * 0.9) * 0.016;
  }

  private refreshRowboatInteractables(): void {
    const showBoat = this.worldShift.rowboatAvailable || this.worldShift.dawnActive;
    this.rowboatInteractable.radius = showBoat && !this.inRowboat ? 3.5 : 0;
    this.morningInteractable.radius =
      this.inRowboat && this.hasReachedFarShore() && !this.worldShift.dawnActive ? 6.5 : 0;
  }

  /**
   * Keeps the player smoothly on the wooden dock or along the curving shore path
   * leading up to the lit cabin porch, without awkward invisible corners.
   */
  public constrainPosition(desired: THREE.Vector3): WalkableResult {
    const x = desired.x;
    const z = desired.z;

    // 1. Check Dock rectangle: x in [-1.16, 1.16], z in [-12.35, 2.65]
    const dockClampedX = Math.max(-1.16, Math.min(1.16, x));
    const dockClampedZ = Math.max(-12.35, Math.min(2.65, z));
    const distToDock = Math.hypot(x - dockClampedX, z - dockClampedZ);

    // 2. Check Shore & Cabin Path region
    // Curving safe walkable belt along the cove shore from right bank (x=+4.5, z=3.2)
    // across dock entrance (x=0, z=3.2) over to cabin front yard (x=-7.4, z=-2.3)
    const shoreCandidate = this.clampToShoreWalkable(x, z);
    const distToShore = Math.hypot(x - shoreCandidate.x, z - shoreCandidate.z);

    // Choose whichever walkable zone is closest (gives seamless walk off dock onto shore path!)
    const onDock = distToDock <= distToShore && dockClampedZ <= 2.65;
    let outX: number;
    let outZ: number;
    let surface: SurfaceType;
    let elevation: number;

    if (onDock) {
      outX = dockClampedX;
      outZ = dockClampedZ;
      surface = 'wood';
      // Gentle transition ramp at shore end of dock
      if (outZ > 1.8) {
        const t = (outZ - 1.8) / 0.85;
        elevation = THREE.MathUtils.lerp(0.76, this.getTerrainHeight(outX, outZ), t * 0.45);
      } else {
        elevation = 0.76;
      }
    } else {
      outX = shoreCandidate.x;
      outZ = shoreCandidate.z;

      // Check cabin interior, doorway threshold, porch & wooden stairs in cabin-local coordinates
      const local = this.worldToCabinLocal(outX, outZ);
      const groundElev = Math.max(0.42, this.getTerrainHeight(outX, outZ));

      if (local.lx >= -2.7 && local.lx <= 2.7 && local.lz >= -2.1 && local.lz <= 3.92) {
        // Standing cleanly on the cabin interior floor, doorway, or front wooden porch deck
        surface = 'wood';
        elevation = this.porchTopY;
      } else if (local.lx >= -1.65 && local.lx <= 1.05 && local.lz > 3.92 && local.lz <= 5.45) {
        // Climbing smoothly up/down the wooden porch staircase
        surface = 'wood';
        const stairT = Math.max(0, Math.min(1, (local.lz - 3.92) / (5.45 - 3.92)));
        elevation = THREE.MathUtils.lerp(this.porchTopY, groundElev, stairT);
      } else {
        surface = 'earth';
        elevation = groundElev;
      }
    }

    const finalLocal = this.worldToCabinLocal(outX, outZ);
    const insideCabin =
      !onDock &&
      finalLocal.lx > -2.65 &&
      finalLocal.lx < 2.65 &&
      finalLocal.lz > -2.15 &&
      finalLocal.lz < 2.22;

    const nearWater = onDock && outZ < -0.5;
    return {
      position: new THREE.Vector3(outX, elevation, outZ),
      surface,
      onDock,
      nearWater,
      insideCabin,
      elevation,
    };
  }

  public update(dt: number, elapsed: number, playerPos: THREE.Vector3): void {
    this.elapsedCache = elapsed;

    // Smooth rain transition & serene Dawn sunrise atmosphere transition
    this.rainCurrent += (this.rainTarget - this.rainCurrent) * Math.min(1, dt * 1.4);
    this.waterMaterial.uniforms.uTime.value = elapsed;
    this.waterMaterial.uniforms.uRain.value = this.rainCurrent;

    const dawnTarget = this.worldShift.dawnActive ? 1.0 : 0.0;
    this.dawnMix += (dawnTarget - this.dawnMix) * Math.min(1, dt * (dawnTarget > this.dawnMix ? 0.18 : 0.65));
    this.workFogColor.copy(this.nightFogColor).lerp(this.dawnFogColor, this.dawnMix);
    (this.scene.background as THREE.Color).copy(this.workFogColor);
    this.fog.color.copy(this.workFogColor);
    const nightFogDensity = this.baseFogDensity + this.worldShift.fogDensityShift;
    this.fog.density = THREE.MathUtils.lerp(nightFogDensity, 0.0155, this.dawnMix);
    this.waterMaterial.uniforms.uFogColor.value.copy(this.workFogColor);
    this.waterMaterial.uniforms.uFogDensity.value = this.fog.density;
    this.waterMaterial.uniforms.uDawnMix.value = this.dawnMix;
    this.skyMaterial.uniforms.uFogColor.value.copy(this.workFogColor);
    this.skyMaterial.uniforms.uDawnMix.value = this.dawnMix;

    this.hemiLight.color.copy(this.nightHemiSky).lerp(this.dawnHemiSky, this.dawnMix);
    this.hemiLight.groundColor.copy(this.nightHemiGround).lerp(this.dawnHemiGround, this.dawnMix);
    this.hemiLight.intensity = THREE.MathUtils.lerp(0.48, 1.15, this.dawnMix);
    this.dirLight.color.copy(this.nightDirColor).lerp(this.dawnDirColor, this.dawnMix);
    this.dirLight.intensity = THREE.MathUtils.lerp(0.34, 0.95, this.dawnMix);

    // Gently bob moored rowboat beside the dock when player isn't actively steering it
    if (this.rowboatGroup.visible && !this.inRowboat) {
      this.positionRowboatFromProgress(elapsed);
    }

    // Organic gentle flicker on the single glowing cabin lamp, window spill & fireplace embers
    const lampFactor = this.cabinLampLit ? 1.0 : 0.08;
    const cabinFlicker =
      (0.92 +
        Math.sin(elapsed * 2.1) * 0.045 +
        Math.sin(elapsed * 6.7) * 0.025 +
        this.worldShift.cabinWarmth * 0.35) *
      lampFactor;
    this.cabinLight.intensity = 5.4 * cabinFlicker;
    this.cabinInteriorLight.intensity = 5.8 * cabinFlicker;

    // Dynamic organic dancing fireplace light, flames, glowing coal bed & rising spark embers
    this.fireIntensityCurrent += (this.fireIntensityTarget - this.fireIntensityCurrent) * Math.min(1, dt * 2.4);
    const fLevel = this.fireIntensityCurrent;
    const fireDance =
      1.0 +
      Math.sin(elapsed * (6.2 + fLevel * 1.4)) * 0.16 +
      Math.sin(elapsed * 13.7) * 0.11 +
      Math.cos(elapsed * 21.3) * 0.07;
    this.cabinEmberLight.intensity = 3.6 * fLevel * fireDance;
    this.cabinEmberLight.position.x = -0.65 + Math.sin(elapsed * 9.5) * 0.04 * Math.min(1.2, fLevel);
    this.cabinEmberLight.position.y = 1.05 + Math.cos(elapsed * 11.2) * 0.035 * Math.min(1.2, fLevel);

    if (fLevel <= 1.0) {
      this.coalBedMat.color.copy(this.coalColorOut).lerp(this.coalColorWarm, fLevel);
    } else {
      this.coalBedMat.color.copy(this.coalColorWarm).lerp(this.coalColorRoaring, Math.min(1, (fLevel - 1.0) / 0.55));
    }

    const flameAmp = Math.max(0, (fLevel - 0.12) / 0.88);
    for (const f of this.fireFlames) {
      f.mesh.visible = flameAmp > 0.02;
      if (!f.mesh.visible) continue;
      const t = elapsed * f.speed * (0.75 + fLevel * 0.25) + f.phase;
      const stretchY = (0.78 + Math.sin(t) * 0.24 + Math.cos(t * 2.1) * 0.12) * (0.35 + flameAmp * 0.65);
      const squashXZ = (0.88 + Math.cos(t * 1.4) * 0.14) * (0.55 + Math.min(1.25, flameAmp) * 0.45);
      f.mesh.scale.set(
        f.baseScale.x * squashXZ,
        f.baseScale.y * stretchY,
        f.baseScale.z * squashXZ
      );
      f.mesh.position.y = f.baseY - (1 - Math.min(1, flameAmp)) * 0.16 + (stretchY - 1) * 0.08;
      f.mesh.rotation.z = Math.sin(t * 0.9) * 0.18;
      f.mesh.rotation.x = Math.cos(t * 1.1) * 0.12;
    }

    const activeSparkCount = Math.round(this.fireSparks.length * Math.min(1, fLevel * 0.85));
    for (let i = 0; i < this.fireSparks.length; i++) {
      const sp = this.fireSparks[i];
      sp.mesh.visible = i < activeSparkCount && fLevel > 0.08;
      if (!sp.mesh.visible) continue;
      sp.life += dt;
      if (sp.life >= sp.maxLife) {
        sp.life = 0;
        sp.maxLife = (0.9 + Math.random() * 1.3) / Math.max(0.6, fLevel * 0.8);
        sp.mesh.position.set(
          -0.65 + (Math.random() - 0.5) * 0.42,
          0.76 + Math.random() * 0.15,
          -1.82 + (Math.random() - 0.5) * 0.22
        );
        sp.vx = (Math.random() - 0.5) * 0.16 * fLevel;
        sp.vy = (0.42 + Math.random() * 0.48) * (0.65 + fLevel * 0.4);
        sp.vz = (Math.random() - 0.5) * 0.12 * fLevel;
      } else {
        sp.mesh.position.x += (sp.vx + Math.sin(elapsed * 5 + sp.maxLife * 9) * 0.08) * dt;
        sp.mesh.position.y += sp.vy * dt;
        sp.mesh.position.z += sp.vz * dt;
      }
      const progress = sp.life / sp.maxLife;
      const s = Math.max(0.01, (1 - progress) * Math.min(1.25, 0.7 + fLevel * 0.35));
      sp.mesh.scale.setScalar(s);
    }

    const shadeGlow = this.cabinLampLit ? 0.96 + Math.sin(elapsed * 2.3) * 0.04 : 0.18;
    this.cabinLampShadeMat.color.setRGB(shadeGlow, shadeGlow * 0.85, shadeGlow * 0.58);
    this.cabinWindowMat.opacity = this.cabinLampLit ? 0.24 : 0.12;
    const nightVis = 1.0 - this.dawnMix * 0.65;
    this.cabinLampHalo.material.opacity = (this.cabinLampLit ? 0.42 : 0.04) * nightVis;
    this.cabinWindowHalo.material.opacity = (this.cabinLampLit ? 0.46 : 0.1) * nightVis;
    this.cabinWindowBeamMat.uniforms.uOpacity.value = (this.cabinLampLit ? 0.17 : 0.03) * nightVis;

    // Smooth swinging animation for cabin front door
    const doorTarget = this.cabinDoorOpen ? 1.72 : 0;
    this.cabinDoorAngle += (doorTarget - this.cabinDoorAngle) * Math.min(1, dt * 4.2);
    this.cabinDoorPivot.rotation.y = this.cabinDoorAngle;

    // Gentle breeze sway & oil flicker on dock lantern
    this.dockLanternGroup.rotation.z = Math.sin(elapsed * 1.35) * 0.055;
    this.dockLanternGroup.rotation.x = Math.cos(elapsed * 1.05) * 0.035;
    const lanternScale = this.lanternManualDim ? 0.14 : 1.0;
    const lanternFlicker =
      (0.88 + Math.sin(elapsed * 5.2) * 0.06 + Math.cos(elapsed * 11.3) * 0.03) * lanternScale;
    this.dockLanternLight.intensity = 3.4 * lanternFlicker;
    this.dockLanternHalo.material.opacity = 0.52 * lanternFlicker * nightVis;
    this.waterMaterial.uniforms.uLanternIntensity.value = lanternFlicker;

    // Curling cabin chimney smoke drifting lazily into the night sky (tied to fireplace level!)
    for (const puff of this.chimneySmoke) {
      puff.life += dt;
      if (puff.life >= puff.maxLife) {
        puff.life = 0;
        puff.mesh.position.copy(this.chimneyTopWorldPos);
        puff.mesh.position.x += (Math.random() - 0.5) * 0.18;
        puff.mesh.position.z += (Math.random() - 0.5) * 0.18;
      }
      const p = puff.life / puff.maxLife;
      puff.mesh.position.y += dt * (0.48 + this.fireIntensityCurrent * 0.2);
      puff.mesh.position.x += (puff.driftX + Math.sin(elapsed * 0.6 + puff.maxLife * 3) * 0.15) * dt;
      puff.mesh.position.z += puff.driftZ * dt;
      const sc = 0.45 + p * 1.9;
      puff.mesh.scale.setScalar(sc);
      const smokeMat = puff.mesh.material as THREE.MeshBasicMaterial;
      smokeMat.opacity = Math.sin(p * Math.PI) * 0.16 * Math.min(1.2, this.fireIntensityCurrent);
      puff.mesh.visible = this.fireIntensityCurrent > 0.06;
    }

    // Tiny fluttering night moths orbiting the glowing dock lantern & cabin window
    for (const m of this.lanternMoths) {
      const a = elapsed * m.speed + m.phase;
      m.mesh.position.set(
        m.anchor.x + Math.cos(a) * m.radius,
        m.anchor.y + Math.sin(a * 1.9 + m.phase) * 0.22,
        m.anchor.z + Math.sin(a * 0.85) * m.radius
      );
      m.mesh.visible = nightVis > 0.45 && !this.lanternManualDim;
    }

    // Distant unreachable amber light across the fogged lake (Matchbook relic)
    const distantTarget = this.worldShift.distantLightVisible
      ? 0.55 + Math.sin(elapsed * 1.9) * 0.25 + Math.sin(elapsed * 4.3) * 0.15
      : 0;
    const distantMat = this.distantLightMesh.material as THREE.MeshBasicMaterial;
    distantMat.opacity += (distantTarget - distantMat.opacity) * Math.min(1, dt * 1.2);
    this.waterMaterial.uniforms.uDistantLightAlpha.value = distantMat.opacity;

    // Subtle pine wind sway
    for (const p of this.pines) {
      p.group.rotation.z = Math.sin(elapsed * 0.65 + p.phase) * p.amp * (1 + this.rainCurrent * 0.6);
    }

    // Slow ghostly mist wisps drifting over the black water
    for (const m of this.mistWisps) {
      m.mesh.position.x = m.baseX + Math.sin(elapsed * m.speed + m.phase) * 3.8;
      m.mesh.position.z = m.baseZ + Math.cos(elapsed * m.speed * 0.7 + m.phase) * 2.2;
      m.mesh.rotation.y = Math.atan2(
        playerPos.x - m.mesh.position.x,
        playerPos.z - m.mesh.position.z
      );
    }

    // Update rainfall streak segments anchored loosely around the player
    this.rainMaterial.opacity = this.rainCurrent * 0.36;
    if (this.rainCurrent > 0.01) {
      const posAttr = this.rainLines.geometry.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < this.rainDrops.length; i++) {
        const drop = this.rainDrops[i];
        drop.y -= drop.speed * dt;
        drop.x -= 0.75 * dt;

        if (drop.y < 0.05) {
          drop.y = 11 + Math.random() * 3.5;
          // Keep drops out of immediate 1.1m bubble around face so lines stay crisp
          let dx = (Math.random() - 0.5) * 26;
          let dz = (Math.random() - 0.5) * 26;
          if (Math.hypot(dx, dz) < 1.3) {
            dx += 2.0;
          }
          drop.x = playerPos.x + dx;
          drop.z = playerPos.z + dz;
        }
        // Keep rain streaks from falling through the cabin roof!
        const dropLocal = this.worldToCabinLocal(drop.x, drop.z);
        const insideRoof =
          Math.abs(dropLocal.lx) < 3.05 &&
          Math.abs(dropLocal.lz) < 2.55 &&
          drop.y < this.cabinBaseY + 4.8;

        const idx = i * 6;
        if (insideRoof) {
          this.rainPositions[idx] = 0;
          this.rainPositions[idx + 1] = -20;
          this.rainPositions[idx + 2] = 0;
          this.rainPositions[idx + 3] = 0;
          this.rainPositions[idx + 4] = -20;
          this.rainPositions[idx + 5] = 0;
        } else {
          this.rainPositions[idx] = drop.x;
          this.rainPositions[idx + 1] = drop.y;
          this.rainPositions[idx + 2] = drop.z;
          this.rainPositions[idx + 3] = drop.x - 0.035;
          this.rainPositions[idx + 4] = drop.y - 0.42;
          this.rainPositions[idx + 5] = drop.z;
        }
      }
      posAttr.needsUpdate = true;
    }
  }

  public dispose(): void {
    this.textures.dispose();
    this.waterMaterial.dispose();
    this.skyMaterial.dispose();
    this.rainMaterial.dispose();
  }

  /**
   * Analytic cove heightmap: negative = lakebed under water, positive = forested shoreline.
   */
  private getTerrainHeight(x: number, z: number): number {
    // Lake center sits around (1.5, -24). Cove wraps around back (+Z) and left/right flanks.
    const coveZ = z - 1.2 + Math.pow(x * 0.135, 2) * 3.8;
    // Left peninsula jutting slightly to hold the cabin at (-8.8, -6.2)
    const cabinPeninsula = Math.exp(-((x + 8.8) * (x + 8.8) * 0.03 + (z + 5.8) * (z + 5.8) * 0.032)) * 2.95;
    // Right rocky ridge framing the bay
    const rightRidge = Math.exp(-((x - 13.5) * (x - 13.5) * 0.025 + (z + 6.0) * (z + 6.0) * 0.022)) * 2.9;

    const baseSlope = coveZ * 0.24;
    const undulation = Math.sin(x * 0.28) * Math.cos(z * 0.24) * 0.18;
    const raw = baseSlope + cabinPeninsula + rightRidge + undulation;
    return Math.max(-3.0, Math.min(7.5, raw));
  }

  private worldToCabinLocal(x: number, z: number): { lx: number; lz: number } {
    const dx = x - this.cabinCenter.x;
    const dz = z - this.cabinCenter.y;
    const c = Math.cos(this.cabinYaw);
    const s = Math.sin(this.cabinYaw);
    return {
      lx: dx * c - dz * s,
      lz: dx * s + dz * c,
    };
  }

  private cabinLocalToWorld(lx: number, lz: number): { x: number; z: number } {
    const c = Math.cos(this.cabinYaw);
    const s = Math.sin(this.cabinYaw);
    return {
      x: this.cabinCenter.x + lx * c + lz * s,
      z: this.cabinCenter.y - lx * s + lz * c,
    };
  }

  private clampToShoreWalkable(x: number, z: number): { x: number; z: number } {
    // Pad A: Shore trail behind dock entrance (x: -4.2..4.4, z: 2.1..6.2)
    const ax = Math.max(-4.2, Math.min(4.4, x));
    const az = Math.max(2.1, Math.min(6.2, z));
    const distA = Math.hypot(x - ax, z - az);

    // Pad B: Curving pine path from dock entrance to cabin porch steps (-1.4, 2.9) -> (-5.2, -3.1)
    const sx = -1.4;
    const sz = 2.9;
    const ex = -5.2;
    const ez = -3.1;
    const dx = ex - sx;
    const dz = ez - sz;
    const lenSq = dx * dx + dz * dz;
    const t = Math.max(0, Math.min(1, ((x - sx) * dx + (z - sz) * dz) / lenSq));
    const px = sx + dx * t;
    const pz = sz + dz * t;
    const offX = x - px;
    const offZ = z - pz;
    const offDist = Math.hypot(offX, offZ);
    const radius = 2.35;
    let bx = x;
    let bz = z;
    if (offDist > radius) {
      bx = px + (offX / offDist) * radius;
      bz = pz + (offZ / offDist) * radius;
    }
    const distB = Math.hypot(x - bx, z - bz);

    // Pad C: Cabin front yard, wooden stairs, porch deck & walkable interior (when door is open!)
    const local = this.worldToCabinLocal(x, z);
    const inDoorAlignment = local.lx >= -1.36 && local.lx <= -0.64;
    const minCabinLz = this.cabinDoorOpen && (local.lz < 2.35 || inDoorAlignment) ? -1.82 : 2.68;

    let clampedLx = Math.max(-2.65, Math.min(2.65, local.lx));
    let clampedLz = Math.max(minCabinLz, Math.min(5.6, local.lz));

    // If inside the cabin walls, keep player neatly inside interior bounds unless walking out open door
    if (local.lz < 2.25) {
      clampedLx = Math.max(-2.28, Math.min(2.28, clampedLx));
      clampedLz = Math.max(-1.8, clampedLz);
      if (!(this.cabinDoorOpen && inDoorAlignment)) {
        clampedLz = Math.min(1.92, clampedLz);
      }
    }

    const porchWorld = this.cabinLocalToWorld(clampedLx, clampedLz);
    const distC = Math.hypot(x - porchWorld.x, z - porchWorld.z);

    // Pick closest of the 3 overlapping walkable zones
    let bestX = ax;
    let bestZ = az;
    let bestDist = distA;
    if (distB < bestDist) {
      bestX = bx;
      bestZ = bz;
      bestDist = distB;
    }
    if (distC < bestDist) {
      bestX = porchWorld.x;
      bestZ = porchWorld.z;
    }

    // Solid front wall collision outside doorway opening (never blocks open doorway or interior!)
    const finalLocal = this.worldToCabinLocal(bestX, bestZ);
    const alignedWithOpenDoor =
      this.cabinDoorOpen && finalLocal.lx >= -1.36 && finalLocal.lx <= -0.64;

    if (
      !alignedWithOpenDoor &&
      Math.abs(finalLocal.lx) < 3.05 &&
      finalLocal.lz > 1.92 &&
      finalLocal.lz < 2.68
    ) {
      // Push to whichever side of the front wall the player was already on
      const pushedLz = local.lz < 2.3 ? 1.92 : 2.68;
      const pushed = this.cabinLocalToWorld(finalLocal.lx, pushedLz);
      bestX = pushed.x;
      bestZ = pushed.z;
    }

    return { x: bestX, z: bestZ };
  }

  private buildShorelineTerrain(): void {
    const geo = new THREE.PlaneGeometry(110, 95, 56, 48);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const vx = pos.getX(i);
      const vz = pos.getZ(i) - 10;
      pos.setZ(i, vz);
      pos.setY(i, this.getTerrainHeight(vx, vz));
    }
    geo.computeVertexNormals();

    const mat = applyPS1VertexSnap(
      new THREE.MeshLambertMaterial({
        map: this.textures.earthGround,
        color: 0x8d959b,
      })
    );
    const terrain = new THREE.Mesh(geo, mat);
    this.scene.add(terrain);
  }

  private buildWoodenDock(lanternWorldPos: THREE.Vector3): {
    lanternGroup: THREE.Group;
    lanternLight: THREE.PointLight;
    lanternHalo: THREE.Sprite;
    bucketFishGroup: THREE.Group;
  } {
    const dockGroup = new THREE.Group();
    const plankMat = applyPS1VertexSnap(
      new THREE.MeshLambertMaterial({ map: this.textures.dockWood, color: 0xbcb6b0 })
    );
    const pilingMat = applyPS1VertexSnap(
      new THREE.MeshLambertMaterial({ map: this.textures.pilingWood, color: 0x99928a })
    );
    const metalMat = applyPS1VertexSnap(
      new THREE.MeshLambertMaterial({ map: this.textures.rustMetal, color: 0x9fa8b0 })
    );

    // Side beams beneath planks
    const beamGeo = new THREE.BoxGeometry(0.18, 0.16, 15.6);
    for (const bx of [-1.12, 0, 1.12]) {
      const beam = new THREE.Mesh(beamGeo, pilingMat);
      beam.position.set(bx, 0.62, -5.0);
      dockGroup.add(beam);
    }

    // Individual weathered planks with tiny organic age imperfections
    const plankGeo = new THREE.BoxGeometry(2.85, 0.085, 0.41);
    let seed = 42;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    for (let z = 2.6; z >= -12.6; z -= 0.45) {
      const plank = new THREE.Mesh(plankGeo, plankMat);
      plank.position.set(
        (rand() - 0.5) * 0.055,
        0.72 + (rand() - 0.5) * 0.014,
        z
      );
      plank.rotation.y = (rand() - 0.5) * 0.022;
      plank.rotation.z = (rand() - 0.5) * 0.012;
      dockGroup.add(plank);
    }

    // Thick wooden support pilings rising slightly above the dock edges
    const pilingPositions: [number, number, number][] = [
      [-1.36, 1.4, 2.3],
      [1.36, 1.4, 2.3],
      [-1.36, -2.6, 2.35],
      [1.36, -2.6, 2.35],
      [-1.36, -7.4, 2.45],
      [1.36, -7.4, 2.45],
      [-1.36, -12.2, 2.55],
      [1.36, -12.2, 3.6], // Taller lantern post at far-right end!
    ];

    for (const [px, pz, height] of pilingPositions) {
      const cyl = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.16, height, 7), pilingMat);
      cyl.position.set(px, height * 0.5 - 1.1, pz);
      cyl.rotation.z = (rand() - 0.5) * 0.035;
      dockGroup.add(cyl);
    }

    // Rusted mooring cleat on left near dock end
    const cleatBase = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.05, 0.34), metalMat);
    cleatBase.position.set(-1.18, 0.79, -9.8);
    dockGroup.add(cleatBase);
    const cleatTop = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.06, 0.48), metalMat);
    cleatTop.position.set(-1.18, 0.87, -9.8);
    dockGroup.add(cleatTop);

    // Weathered Dockside Field-Guide Post & Open Tackle Log near the dock entrance
    const logPost = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 1.45, 7), pilingMat);
    logPost.position.set(-1.34, 0.72, 0.25);
    const logDesk = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.06, 0.36), plankMat);
    logDesk.position.set(-1.32, 1.44, 0.25);
    logDesk.rotation.z = -0.22;
    const logPaper = new THREE.Mesh(
      new THREE.BoxGeometry(0.32, 0.025, 0.24),
      new THREE.MeshBasicMaterial({ color: 0xe8ddc2 })
    );
    logPaper.position.set(-1.31, 1.48, 0.25);
    logPaper.rotation.z = -0.22;
    const logHalo = createLightHalo(0xffd898, 0.85, 0.36);
    logHalo.position.set(-1.3, 1.56, 0.25);
    dockGroup.add(logPost, logDesk, logPaper, logHalo);

    // Cross-arm hook for the hanging amber hurricane lantern
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.07, 0.07), pilingMat);
    arm.position.set(1.14, 2.52, -12.15);
    dockGroup.add(arm);

    // Swinging Hurricane Lantern
    const lanternGroup = new THREE.Group();
    lanternGroup.position.set(0.95, 2.48, -12.15);
    const chain = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.24, 5), metalMat);
    chain.position.y = -0.12;
    lanternGroup.add(chain);

    const cap = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.09, 6), metalMat);
    cap.position.y = -0.25;
    lanternGroup.add(cap);

    const glassMat = new THREE.MeshBasicMaterial({ color: 0xffc670 });
    const glass = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.075, 0.19, 6), glassMat);
    glass.position.y = -0.37;
    lanternGroup.add(glass);

    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 0.09, 6), metalMat);
    base.position.y = -0.5;
    lanternGroup.add(base);

    const lanternLight = new THREE.PointLight(0xffa952, 3.4, 14, 1.65);
    lanternLight.position.set(0, -0.36, 0);
    lanternGroup.add(lanternLight);
    const lanternHalo = createLightHalo(0xffb862, 1.45, 0.52);
    lanternHalo.position.set(0, -0.36, 0);
    lanternGroup.add(lanternHalo);
    dockGroup.add(lanternGroup);

    // Warm golden glow pool cast on the dock planks below the lantern
    const dockPool = createGroundLightPool(0xffa64a, 1.85, 1.85, 0.22);
    dockPool.position.set(0.82, 0.775, -12.05);
    dockGroup.add(dockPool);

    lanternWorldPos.set(0.95, 2.12, -12.15);

    // Weathered galvanized fishing bucket + fish container + grounded contact shadow
    const bucketGroup = new THREE.Group();
    bucketGroup.position.set(-1.05, 0.76, -11.35);
    const bucketShadow = createContactShadow(0.32, 0.32, 0.52);
    bucketShadow.position.y = 0.015;
    bucketGroup.add(bucketShadow);
    const bucketOuter = new THREE.Mesh(
      new THREE.CylinderGeometry(0.22, 0.17, 0.34, 8, 1, true),
      applyPS1VertexSnap(
        new THREE.MeshLambertMaterial({
          map: this.textures.rustMetal,
          color: 0xaab2b8,
          side: THREE.DoubleSide,
        })
      )
    );
    bucketOuter.position.y = 0.17;
    bucketGroup.add(bucketOuter);

    const bucketWater = new THREE.Mesh(
      new THREE.CircleGeometry(0.19, 8),
      new THREE.MeshBasicMaterial({ color: 0x0b141e })
    );
    bucketWater.rotation.x = -Math.PI / 2;
    bucketWater.position.y = 0.24;
    bucketGroup.add(bucketWater);

    const bucketFishGroup = new THREE.Group();
    bucketGroup.add(bucketFishGroup);
    dockGroup.add(bucketGroup);

    // Old red-brown metal tackle box beside the bucket
    const tackleMat = applyPS1VertexSnap(new THREE.MeshLambertMaterial({ color: 0x562b26 }));
    const tackle = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.24, 0.26), tackleMat);
    tackle.position.set(-0.95, 0.88, -10.55);
    tackle.rotation.y = 0.32;
    dockGroup.add(tackle);

    const tackleHandle = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.05, 0.04), metalMat);
    tackleHandle.position.set(-0.95, 1.02, -10.55);
    tackleHandle.rotation.y = 0.32;
    dockGroup.add(tackleHandle);

    const tackleShadow = createContactShadow(0.38, 0.28, 0.48);
    tackleShadow.position.set(-0.95, 0.775, -10.55);
    tackleShadow.rotation.y = 0.32;
    dockGroup.add(tackleShadow);

    this.scene.add(dockGroup);
    return { lanternGroup, lanternLight, lanternHalo, bucketFishGroup };
  }

  private buildCabin(cabinLightWorldPos: THREE.Vector3): {
    windowLight: THREE.PointLight;
    interiorLight: THREE.PointLight;
    emberLight: THREE.PointLight;
    coalBedMat: THREE.MeshBasicMaterial;
    lampShadeMat: THREE.MeshBasicMaterial;
    windowMat: THREE.MeshBasicMaterial;
    windowBeamMat: THREE.ShaderMaterial;
    windowHalo: THREE.Sprite;
    lampHalo: THREE.Sprite;
    chimneyTopWorldPos: THREE.Vector3;
    doorPivot: THREE.Group;
    relicShelf: THREE.Group;
    secondMugGroup: THREE.Group;
    windowWorldPos: THREE.Vector3;
    doorWorldPos: THREE.Vector3;
    chairWorldPos: THREE.Vector3;
    chairSeatPos: THREE.Vector3;
    fireplaceWorldPos: THREE.Vector3;
    firesideCushionPos: THREE.Vector3;
    firesideSeatPos: THREE.Vector3;
    radioWorldPos: THREE.Vector3;
    noteWorldPos: THREE.Vector3;
    lampWorldPos: THREE.Vector3;
  } {
    const cabin = new THREE.Group();
    cabin.position.set(this.cabinCenter.x, this.cabinBaseY, this.cabinCenter.y);
    cabin.rotation.y = this.cabinYaw; // Angled toward the wooden dock and out across the dark water

    const logMat = applyPS1VertexSnap(
      new THREE.MeshLambertMaterial({ map: this.textures.cabinLogs, color: 0x8f8278 })
    );
    const interiorWallMat = applyPS1VertexSnap(
      new THREE.MeshLambertMaterial({ map: this.textures.cabinLogs, color: 0x9b7e66 })
    );
    const floorMat = applyPS1VertexSnap(
      new THREE.MeshLambertMaterial({ map: this.textures.dockWood, color: 0x8c715c })
    );
    const roofMat = applyPS1VertexSnap(
      new THREE.MeshLambertMaterial({ map: this.textures.roofShingles, color: 0x7c828a })
    );
    const darkWoodMat = applyPS1VertexSnap(
      new THREE.MeshLambertMaterial({ map: this.textures.pilingWood, color: 0x6c5e54 })
    );
    const velvetMat = applyPS1VertexSnap(
      new THREE.MeshLambertMaterial({ map: this.textures.velvetFabric, color: 0xb65c62 })
    );
    const stoneMat = applyPS1VertexSnap(
      new THREE.MeshLambertMaterial({ map: this.textures.stoneMasonry, color: 0x8c929a })
    );

    // Grounded stone & timber foundation beneath cabin and porch so it sits firmly on the sloped bank
    const foundationMat = applyPS1VertexSnap(new THREE.MeshLambertMaterial({ color: 0x26282e }));
    const plinth = new THREE.Mesh(new THREE.BoxGeometry(5.75, 2.2, 4.75), foundationMat);
    plinth.position.set(0, -1.05, 0);
    cabin.add(plinth);

    for (const sx of [-2.6, 0, 2.6]) {
      const stilt = new THREE.Mesh(new THREE.BoxGeometry(0.24, 2.6, 0.24), darkWoodMat);
      stilt.position.set(sx, -1.0, 3.62);
      cabin.add(stilt);
    }

    // ---- Hollow Walkable Cabin Shell (4 walls with real doorway + real see-through window) ----
    // Interior wooden plank floor (top flush at y = 0.47, matching front porch!)
    const floor = new THREE.Mesh(new THREE.BoxGeometry(5.5, 0.24, 4.5), floorMat);
    floor.position.set(0, 0.35, 0);
    cabin.add(floor);

    // Interior timber ceiling + exposed rafters
    const ceiling = new THREE.Mesh(new THREE.BoxGeometry(5.5, 0.14, 4.5), darkWoodMat);
    ceiling.position.set(0, 3.06, 0);
    cabin.add(ceiling);

    // Back wall, Left wall, Right wall
    const backWall = new THREE.Mesh(new THREE.BoxGeometry(5.6, 3.1, 0.24), interiorWallMat);
    backWall.position.set(0, 1.55, -2.18);
    cabin.add(backWall);

    const leftWall = new THREE.Mesh(new THREE.BoxGeometry(0.24, 3.1, 4.6), logMat);
    leftWall.position.set(-2.68, 1.55, 0);
    cabin.add(leftWall);

    const rightWall = new THREE.Mesh(new THREE.BoxGeometry(0.24, 3.1, 4.6), logMat);
    rightWall.position.set(2.68, 1.55, 0);
    cabin.add(rightWall);

    // Front wall segments framing real Doorway (x: -1.52..-0.48, y: 0.47..2.52) and Window (x: 0.54..1.76, y: 1.29..2.41)
    const addFrontSegment = (w: number, h: number, cx: number, cy: number) => {
      const seg = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.24), logMat);
      seg.position.set(cx, cy, 2.18);
      cabin.add(seg);
    };
    addFrontSegment(1.28, 3.1, -2.16, 1.55); // Far left
    addFrontSegment(1.02, 3.1, 0.03, 1.55);  // Center pillar between door & window
    addFrontSegment(1.04, 3.1, 2.28, 1.55);  // Far right
    addFrontSegment(1.04, 0.58, -1.0, 2.81); // Above doorway
    addFrontSegment(1.04, 0.47, -1.0, 0.235);// Doorway sill
    addFrontSegment(1.22, 1.29, 1.15, 0.645);// Below window
    addFrontSegment(1.22, 0.69, 1.15, 2.755);// Above window

    // Pitched triangular gable roof
    const roofGeo = new THREE.ConeGeometry(4.65, 2.35, 4);
    roofGeo.rotateY(Math.PI / 4);
    const roof = new THREE.Mesh(roofGeo, roofMat);
    roof.scale.set(1.15, 1.0, 1.0);
    roof.position.set(0, 4.18, 0.25);
    cabin.add(roof);

    // Exterior chimney silhouette
    const chimney = new THREE.Mesh(new THREE.BoxGeometry(0.68, 2.2, 0.68), stoneMat);
    chimney.position.set(-1.1, 4.2, -1.7);
    cabin.add(chimney);

    // Timber front porch deck + overhanging roof posts + 4 grounded wooden stairs
    const porchDeck = new THREE.Mesh(new THREE.BoxGeometry(5.8, 0.24, 1.65), darkWoodMat);
    porchDeck.position.set(0, 0.35, 3.05);
    cabin.add(porchDeck);

    for (let s = 0; s < 4; s++) {
      const tread = new THREE.Mesh(new THREE.BoxGeometry(2.5, 0.16, 0.42), darkWoodMat);
      tread.position.set(-0.3, 0.2 - s * 0.23, 4.05 + s * 0.38);
      cabin.add(tread);
    }

    for (const px of [-2.55, 2.55]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.16, 2.6, 0.16), darkWoodMat);
      post.position.set(px, 1.65, 3.72);
      cabin.add(post);
    }

    // ---- Real Swinging Front Door on Hinge (pivots inward when unlocked!) ----
    const doorPivot = new THREE.Group();
    doorPivot.position.set(-1.52, 0.47, 2.18);
    const doorPanel = new THREE.Mesh(new THREE.BoxGeometry(1.04, 2.04, 0.09), darkWoodMat);
    doorPanel.position.set(0.52, 1.02, 0);
    doorPivot.add(doorPanel);

    const knobMat = applyPS1VertexSnap(new THREE.MeshLambertMaterial({ color: 0xc9a356 }));
    for (const kz of [-0.07, 0.07]) {
      const knob = new THREE.Mesh(new THREE.SphereGeometry(0.045, 6, 5), knobMat);
      knob.position.set(0.88, 0.96, kz);
      doorPivot.add(knob);
    }
    cabin.add(doorPivot);

    // ---- See-Through Warm Glowing Window (3D mullions + half-drawn burgundy curtains!) ----
    const windowMat = new THREE.MeshBasicMaterial({
      color: 0xffd088,
      transparent: true,
      opacity: 0.24,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const windowGlass = new THREE.Mesh(new THREE.PlaneGeometry(1.22, 1.12), windowMat);
    windowGlass.position.set(1.15, 1.85, 2.18);
    cabin.add(windowGlass);

    // 3D wooden muntin crossbars & sill
    const sill = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.08, 0.34), darkWoodMat);
    sill.position.set(1.15, 1.29, 2.18);
    cabin.add(sill);
    const vBar = new THREE.Mesh(new THREE.BoxGeometry(0.06, 1.12, 0.1), darkWoodMat);
    vBar.position.set(1.15, 1.85, 2.18);
    cabin.add(vBar);
    const hBar = new THREE.Mesh(new THREE.BoxGeometry(1.22, 0.06, 0.1), darkWoodMat);
    hBar.position.set(1.15, 1.85, 2.18);
    cabin.add(hBar);

    // Half-drawn burgundy interior curtains flanking the window
    for (const cx of [0.64, 1.66]) {
      const curtain = new THREE.Mesh(new THREE.BoxGeometry(0.24, 1.26, 0.08), velvetMat);
      curtain.position.set(cx, 1.84, 2.02);
      cabin.add(curtain);
    }

    // Dark unlit exterior side window
    const darkWindow = new THREE.Mesh(
      new THREE.PlaneGeometry(1.0, 0.95),
      new THREE.MeshLambertMaterial({ color: 0x0b1017 })
    );
    darkWindow.rotation.y = Math.PI / 2;
    darkWindow.position.set(2.82, 1.85, -0.3);
    cabin.add(darkWindow);

    // ---- Cozy Twin Peaks Cabin Interior Furnishings ----
    // 1. Deep crimson-burgundy woven rug on the plank floor
    const rug = new THREE.Mesh(new THREE.BoxGeometry(2.5, 0.02, 1.9), velvetMat);
    rug.position.set(-0.05, 0.48, -0.15);
    cabin.add(rug);

    // 2. Timber Writing Desk beneath the lit window (holds Table Lamp, Note & Relic Shelf!)
    const deskTop = new THREE.Mesh(new THREE.BoxGeometry(1.65, 0.08, 0.72), darkWoodMat);
    deskTop.position.set(1.18, 1.18, 1.56);
    cabin.add(deskTop);
    for (const [lx, lz] of [[0.42, 1.26], [1.92, 1.26], [0.42, 1.86], [1.92, 1.86]]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.7, 0.08), darkWoodMat);
      leg.position.set(lx, 0.82, lz);
      cabin.add(leg);
    }

    // Warm Glowing Amber Table Lamp on the right side of the desk + soft mist halo
    const lampGroup = new THREE.Group();
    lampGroup.position.set(1.74, 1.22, 1.58);
    const lampBase = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.12, 0.24, 7), knobMat);
    lampBase.position.y = 0.12;
    lampGroup.add(lampBase);
    const lampShadeMat = new THREE.MeshBasicMaterial({ color: 0xffd794 });
    const lampShade = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.2, 0.24, 8), lampShadeMat);
    lampShade.position.y = 0.34;
    lampGroup.add(lampShade);
    const lampHalo = createLightHalo(0xffc272, 1.05, 0.42);
    lampHalo.position.y = 0.34;
    lampGroup.add(lampHalo);
    cabin.add(lampGroup);

    // Subtle grounded contact shadows inside cabin under desk, armchair & radio cabinet
    const deskShadow = createContactShadow(1.05, 0.56, 0.45);
    deskShadow.position.set(1.18, 0.485, 1.56);
    const chairShadow = createContactShadow(0.72, 0.68, 0.48);
    chairShadow.position.set(0.95, 0.485, 0.18);
    const cabinetShadow = createContactShadow(0.68, 0.48, 0.45);
    cabinetShadow.position.set(-1.95, 0.485, -1.45);
    cabin.add(deskShadow, chairShadow, cabinetShadow);

    // Volumetric warm amber light shaft & halo spilling out of the lit cabin window into the night fog
    const windowHalo = createLightHalo(0xffa64d, 2.9, 0.46);
    windowHalo.position.set(1.15, 1.88, 2.38);
    cabin.add(windowHalo);

    const windowBeam = createVolumetricCone(0xff9f45, 0.62, 2.15, 4.4, 0.17);
    windowBeam.position.set(1.15, 1.48, 4.18);
    windowBeam.rotation.x = Math.PI / 2 + 0.22;
    const windowBeamMat = windowBeam.material as THREE.ShaderMaterial;
    cabin.add(windowBeam);

    // Open Notebook & Faded Postcard on the left side of the desk
    const paperMat = applyPS1VertexSnap(new THREE.MeshLambertMaterial({ color: 0xd8ceb8 }));
    const notebook = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.025, 0.24), paperMat);
    notebook.position.set(0.66, 1.23, 1.52);
    notebook.rotation.y = 0.22;
    cabin.add(notebook);

    // Keepsake Relic Display Shelf on the desk (populated dynamically with fished-up relics!)
    const relicShelf = new THREE.Group();
    relicShelf.position.set(1.15, 1.22, 1.62);
    cabin.add(relicShelf);

    // Cross-Scene Echo: Second warm ceramic mug & folded receipt appearing beside the desk notebook
    const secondMugGroup = new THREE.Group();
    const ceramicMat = applyPS1VertexSnap(new THREE.MeshLambertMaterial({ color: 0xe6dfd0 }));
    const coffeeMat = new THREE.MeshBasicMaterial({ color: 0x2a180e });
    const mugBody = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.048, 0.11, 8), ceramicMat);
    mugBody.position.y = 0.055;
    const mugCoffee = new THREE.Mesh(new THREE.CircleGeometry(0.046, 8), coffeeMat);
    mugCoffee.rotation.x = -Math.PI / 2;
    mugCoffee.position.y = 0.105;
    const mugHandle = new THREE.Mesh(new THREE.TorusGeometry(0.032, 0.008, 4, 8), ceramicMat);
    mugHandle.position.set(0.055, 0.055, 0);
    const receiptSlip = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.006, 0.16), paperMat);
    receiptSlip.position.set(0.12, 0.004, 0.03);
    receiptSlip.rotation.y = -0.35;
    secondMugGroup.add(mugBody, mugCoffee, mugHandle, receiptSlip);
    secondMugGroup.position.set(0.95, 1.22, 1.38);
    secondMugGroup.visible = false;
    cabin.add(secondMugGroup);

    // 3. Cozy Worn Deep-Red Armchair angled toward the glowing window & dark lake
    const chairGroup = new THREE.Group();
    chairGroup.position.set(0.95, 0.47, 0.18);
    chairGroup.rotation.y = 0.14; // Facing right out the warm window!
    const seat = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.42, 0.86), velvetMat);
    seat.position.y = 0.21;
    chairGroup.add(seat);
    const backrest = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.78, 0.22), velvetMat);
    backrest.position.set(0, 0.68, -0.34);
    chairGroup.add(backrest);
    for (const ax of [-0.42, 0.42]) {
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.34, 0.84), velvetMat);
      arm.position.set(ax, 0.46, 0);
      chairGroup.add(arm);
    }
    cabin.add(chairGroup);

    // 4. Vintage Wood-Grain Tabletop Radio Console on a side cabinet (left-back corner)
    const cabinet = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.76, 0.56), darkWoodMat);
    cabinet.position.set(-1.95, 0.85, -1.45);
    cabinet.rotation.y = 0.38;
    cabin.add(cabinet);

    const radioBox = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.32, 0.28), logMat);
    radioBox.position.set(-1.95, 1.39, -1.45);
    radioBox.rotation.y = 0.38;
    cabin.add(radioBox);

    const dialGlow = new THREE.Mesh(
      new THREE.PlaneGeometry(0.28, 0.08),
      new THREE.MeshBasicMaterial({ color: 0xffb858 })
    );
    dialGlow.position.set(-1.89, 1.43, -1.31);
    dialGlow.rotation.y = 0.38;
    cabin.add(dialGlow);

    // 5. Dynamic Stone Fireplace Hearth with charred logs, dancing flames & rising spark embers
    const hearthBase = new THREE.Mesh(new THREE.BoxGeometry(1.55, 0.2, 0.72), stoneMat);
    hearthBase.position.set(-0.65, 0.57, -1.82);
    cabin.add(hearthBase);
    const hearthBack = new THREE.Mesh(new THREE.BoxGeometry(1.4, 1.25, 0.16), foundationMat);
    hearthBack.position.set(-0.65, 1.15, -2.06);
    cabin.add(hearthBack);
    const mantel = new THREE.Mesh(new THREE.BoxGeometry(1.65, 0.16, 0.48), darkWoodMat);
    mantel.position.set(-0.65, 1.78, -1.88);
    cabin.add(mantel);
    for (const hx of [-1.25, -0.05]) {
      const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.32, 1.25, 0.48), stoneMat);
      pillar.position.set(hx, 1.15, -1.88);
      cabin.add(pillar);
    }

    // Glowing red-orange coal bed
    const coalBedMat = new THREE.MeshBasicMaterial({ color: 0xd83f12 });
    const coalBed = new THREE.Mesh(new THREE.DodecahedronGeometry(0.22, 0), coalBedMat);
    coalBed.scale.set(1.7, 0.38, 0.95);
    coalBed.position.set(-0.65, 0.7, -1.82);
    cabin.add(coalBed);

    // Cozy stacked split firewood logs beside the hearth + woven fireside cushion for sitting by the fire
    const firewoodMat = applyPS1VertexSnap(new THREE.MeshLambertMaterial({ color: 0x5c4230 }));
    const stackCoords: [number, number, number][] = [
      [0.24, 0.54, -1.78],
      [0.36, 0.54, -1.78],
      [0.3, 0.63, -1.78],
    ];
    for (const [fx, fy, fz] of stackCoords) {
      const fLog = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.06, 0.44, 6), firewoodMat);
      fLog.rotation.x = Math.PI / 2;
      fLog.position.set(fx, fy, fz);
      cabin.add(fLog);
    }

    const firesideCushion = new THREE.Mesh(
      new THREE.CylinderGeometry(0.38, 0.42, 0.14, 9),
      applyPS1VertexSnap(new THREE.MeshLambertMaterial({ color: 0x7c3424 }))
    );
    firesideCushion.position.set(-0.65, 0.54, -0.35);
    cabin.add(firesideCushion);

    // Crisscrossed charred firewood logs
    const charredLogMat = applyPS1VertexSnap(new THREE.MeshLambertMaterial({ color: 0x261a14 }));
    const logConfigs: [number, number, number, number, number][] = [
      [-0.65, 0.77, -1.8, 0.12, 0.28],
      [-0.65, 0.8, -1.84, -0.14, -0.34],
      [-0.62, 0.85, -1.82, 0.22, 0.08],
    ];
    for (const [lx, ly, lz, rx, ry] of logConfigs) {
      const log = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.065, 0.62, 6), charredLogMat);
      log.rotation.set(rx, ry, Math.PI / 2);
      log.position.set(lx, ly, lz);
      cabin.add(log);
    }

    // Multi-layered animated PS1 flame tongues (deep orange -> warm amber -> bright core)
    const flameSpecs: [number, number, number, number, number, number, number][] = [
      [-0.65, 0.96, -1.82, 0.18, 0.44, 0xff5a18, 6.2],
      [-0.78, 0.92, -1.8, 0.13, 0.34, 0xff7722, 7.6],
      [-0.52, 0.93, -1.83, 0.14, 0.36, 0xff6e1c, 7.1],
      [-0.66, 0.94, -1.78, 0.11, 0.3, 0xffb338, 8.8],
      [-0.61, 0.9, -1.8, 0.08, 0.22, 0xffe484, 10.2],
    ];
    for (let i = 0; i < flameSpecs.length; i++) {
      const [fx, fy, fz, radius, height, color, speed] = flameSpecs[i];
      const flameMat = new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: 0.92,
      });
      const flame = new THREE.Mesh(new THREE.ConeGeometry(radius, height, 5), flameMat);
      flame.position.set(fx, fy, fz);
      cabin.add(flame);
      this.fireFlames.push({
        mesh: flame,
        baseScale: new THREE.Vector3(1, 1, 1),
        baseY: fy,
        phase: i * 1.45,
        speed,
      });
    }

    // Tiny rising glowing spark embers drifting up toward the chimney flue
    const sparkGeo = new THREE.BoxGeometry(0.022, 0.022, 0.022);
    const sparkMat = new THREE.MeshBasicMaterial({ color: 0xffc154 });
    for (let i = 0; i < 16; i++) {
      const spark = new THREE.Mesh(sparkGeo, sparkMat);
      spark.position.set(-0.65, 0.78 + (i / 16) * 0.7, -1.82);
      cabin.add(spark);
      this.fireSparks.push({
        mesh: spark,
        life: (i / 16) * 1.4,
        maxLife: 1.0 + (i % 5) * 0.24,
        vx: ((i % 3) - 1) * 0.05,
        vy: 0.55 + (i % 4) * 0.1,
        vz: 0,
      });
    }

    // Warm Lights: interior amber lamp light + exterior window spill light + dynamic dancing firelight
    const interiorLight = new THREE.PointLight(0xffa44c, 5.8, 12, 1.35);
    interiorLight.position.set(1.1, 2.05, 1.1);
    cabin.add(interiorLight);

    const emberLight = new THREE.PointLight(0xff6b22, 3.6, 8.5, 1.55);
    emberLight.position.set(-0.65, 1.05, -1.42);
    cabin.add(emberLight);

    const windowLight = new THREE.PointLight(0xff9c42, 5.4, 24, 1.45);
    windowLight.position.set(1.15, 1.9, 3.2);
    cabin.add(windowLight);

    this.scene.add(cabin);
    cabin.updateMatrixWorld(true);
    windowLight.getWorldPosition(cabinLightWorldPos);
    this.spatialAnchors.cabin.copy(cabinLightWorldPos);

    const windowWorldPos = new THREE.Vector3();
    windowGlass.getWorldPosition(windowWorldPos);
    const doorWorldPos = new THREE.Vector3();
    doorPanel.getWorldPosition(doorWorldPos);
    const chairWorldPos = new THREE.Vector3();
    chairGroup.getWorldPosition(chairWorldPos);
    const chairSeatPos = chairWorldPos.clone();
    chairSeatPos.y = this.porchTopY + 0.25;
    const fireplaceWorldPos = new THREE.Vector3();
    coalBed.getWorldPosition(fireplaceWorldPos);
    fireplaceWorldPos.y += 0.28;
    const firesideCushionPos = new THREE.Vector3();
    firesideCushion.getWorldPosition(firesideCushionPos);
    const firesideSeatPos = firesideCushionPos.clone();
    firesideSeatPos.y = this.porchTopY;
    const radioWorldPos = new THREE.Vector3();
    radioBox.getWorldPosition(radioWorldPos);
    const noteWorldPos = new THREE.Vector3();
    notebook.getWorldPosition(noteWorldPos);
    const lampWorldPos = new THREE.Vector3();
    lampGroup.getWorldPosition(lampWorldPos);
    const chimneyTopWorldPos = new THREE.Vector3(-1.1, 5.38, -1.7);
    cabin.localToWorld(chimneyTopWorldPos);

    return {
      windowLight,
      interiorLight,
      emberLight,
      coalBedMat,
      lampShadeMat,
      windowMat,
      windowBeamMat,
      windowHalo,
      lampHalo,
      chimneyTopWorldPos,
      doorPivot,
      relicShelf,
      secondMugGroup,
      windowWorldPos,
      doorWorldPos,
      chairWorldPos,
      chairSeatPos,
      fireplaceWorldPos,
      firesideCushionPos,
      firesideSeatPos,
      radioWorldPos,
      noteWorldPos,
      lampWorldPos,
    };
  }

  private buildPineForest(): void {
    const barkMat = applyPS1VertexSnap(
      new THREE.MeshLambertMaterial({ map: this.textures.pineBark, color: 0x857569 })
    );
    const needleMat = applyPS1VertexSnap(
      new THREE.MeshLambertMaterial({ map: this.textures.pineNeedles, color: 0x627c78 })
    );

    const trunkGeo = new THREE.CylinderGeometry(0.16, 0.34, 3.2, 6);
    const tier1Geo = new THREE.ConeGeometry(2.15, 3.6, 7);
    const tier2Geo = new THREE.ConeGeometry(1.65, 3.4, 7);
    const tier3Geo = new THREE.ConeGeometry(1.1, 2.9, 6);

    let seed = 909;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    let placed = 0;
    let attempts = 0;
    while (placed < 78 && attempts < 500) {
      attempts++;
      const angle = (rand() - 0.5) * Math.PI * 1.45; // semicircle around cove behind & flanks
      const dist = 10 + rand() * 34;
      const x = Math.sin(angle) * dist;
      const z = 2.0 + Math.cos(angle) * dist - Math.abs(x) * 0.42;

      const y = this.getTerrainHeight(x, z);
      // Only place on dry land, away from dock entrance, walking path, and cabin clearing
      if (y < 0.35) continue;
      if (Math.abs(x) < 3.6 && z < 6.8 && z > -2.0) continue; // Keep dock & entrance clear
      if (Math.hypot(x - -8.8, z - -6.2) < 5.6) continue;     // Cabin clearing
      if (Math.hypot(x - -4.5, z - -2.2) < 4.2) continue;     // Keep sightline from dock to lit cabin window open!

      const tree = new THREE.Group();
      const scale = 0.78 + rand() * 0.95;

      const trunk = new THREE.Mesh(trunkGeo, barkMat);
      trunk.position.y = 1.6;
      tree.add(trunk);

      const t1 = new THREE.Mesh(tier1Geo, needleMat);
      t1.position.y = 3.6;
      tree.add(t1);

      const t2 = new THREE.Mesh(tier2Geo, needleMat);
      t2.position.y = 5.4;
      tree.add(t2);

      const t3 = new THREE.Mesh(tier3Geo, needleMat);
      t3.position.y = 7.0;
      tree.add(t3);

      tree.scale.set(scale, scale * (0.95 + rand() * 0.35), scale);
      tree.position.set(x, y - 0.25, z);
      tree.rotation.y = rand() * Math.PI * 2;
      this.scene.add(tree);

      this.pines.push({
        group: tree,
        phase: rand() * Math.PI * 2,
        amp: 0.008 + rand() * 0.01,
      });
      placed++;
    }
  }

  private buildShorelineRocksAndReeds(): void {
    const rockMat = applyPS1VertexSnap(
      new THREE.MeshLambertMaterial({ color: 0x30363e, flatShading: true })
    );
    const reedMat = applyPS1VertexSnap(
      new THREE.MeshLambertMaterial({ color: 0x2a392d, side: THREE.DoubleSide })
    );

    const rockCoords: [number, number, number][] = [
      [-3.1, 1.5, 0.7],
      [-5.2, 0.8, 0.95],
      [3.2, 1.4, 0.85],
      [5.4, 0.1, 1.2],
      [-2.2, 2.3, 0.45],
      [2.5, 2.2, 0.55],
      [-11.8, -7.2, 1.3],
    ];
    for (const [rx, rz, rs] of rockCoords) {
      const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(rs, 0), rockMat);
      rock.scale.set(1.2, 0.65, 1.0);
      const ry = this.getTerrainHeight(rx, rz);
      rock.position.set(rx, ry - 0.08, rz);
      rock.rotation.set(rx * 0.4, rz * 0.7, 0.2);
      this.scene.add(rock);

      const rockShadow = createContactShadow(rs * 1.35, rs * 1.15, 0.42);
      rockShadow.position.set(rx, ry + 0.03, rz);
      this.scene.add(rockShadow);
    }

    // Small reed clusters along the shallow edge near the dock base
    const reedGeo = new THREE.ConeGeometry(0.035, 1.05, 4);
    const clusters: [number, number][] = [
      [-2.1, -0.3],
      [-2.6, -1.1],
      [2.2, -0.2],
      [2.8, -1.4],
      [-4.8, -2.0],
    ];
    for (const [cx, cz] of clusters) {
      for (let i = 0; i < 6; i++) {
        const stalk = new THREE.Mesh(reedGeo, reedMat);
        stalk.position.set(
          cx + (Math.sin(i * 2.1) * 0.32),
          0.35,
          cz + (Math.cos(i * 1.7) * 0.32)
        );
        stalk.rotation.z = (i - 2.5) * 0.06;
        this.scene.add(stalk);
      }
    }
  }

  private buildMistWisps(): void {
    // Soft smooth radial mist texture for low drifting lake fog ribbons
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 128;
    const ctx = canvas.getContext('2d')!;
    const grad = ctx.createRadialGradient(64, 64, 6, 64, 64, 60);
    grad.addColorStop(0, 'rgba(130, 155, 180, 0.14)');
    grad.addColorStop(0.5, 'rgba(110, 132, 156, 0.055)');
    grad.addColorStop(1, 'rgba(90, 110, 130, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 128, 128);

    const tex = new THREE.CanvasTexture(canvas);
    tex.magFilter = THREE.LinearFilter;
    tex.minFilter = THREE.LinearFilter;
    const mat = new THREE.MeshBasicMaterial({
      map: tex,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });

    const placements: [number, number, number][] = [
      [-5, 1.1, -18],
      [6, 1.2, -22],
      [-2, 1.0, -30],
      [10, 1.4, -15],
      [-12, 1.2, -12],
      [1, 1.15, -10],
    ];

    for (let i = 0; i < placements.length; i++) {
      const [mx, my, mz] = placements[i];
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(11, 3.2), mat);
      mesh.position.set(mx, my, mz);
      this.scene.add(mesh);
      this.mistWisps.push({
        mesh,
        baseX: mx,
        baseZ: mz,
        speed: 0.12 + i * 0.025,
        phase: i * 1.35,
      });
    }
  }

  private buildWoodenRowboat(): {
    boatGroup: THREE.Group;
    leftOarPivot: THREE.Group;
    rightOarPivot: THREE.Group;
  } {
    const boatGroup = new THREE.Group();
    const hullMat = applyPS1VertexSnap(
      new THREE.MeshLambertMaterial({ map: this.textures.dockWood, color: 0x8f745c })
    );
    const darkTrimMat = applyPS1VertexSnap(
      new THREE.MeshLambertMaterial({ map: this.textures.pilingWood, color: 0x5c4738 })
    );
    const oarMat = applyPS1VertexSnap(new THREE.MeshLambertMaterial({ color: 0xb6976e }));

    // Flat planked hull floor & gunwale walls
    const floor = new THREE.Mesh(new THREE.BoxGeometry(1.12, 0.1, 2.55), hullMat);
    floor.position.set(0, 0.08, 0);
    const leftSide = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.42, 2.6), hullMat);
    leftSide.position.set(-0.56, 0.28, 0);
    leftSide.rotation.z = 0.14;
    const rightSide = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.42, 2.6), hullMat);
    rightSide.position.set(0.56, 0.28, 0);
    rightSide.rotation.z = -0.14;
    const stern = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.44, 0.12), darkTrimMat);
    stern.position.set(0, 0.28, 1.3);
    const bow = new THREE.Mesh(new THREE.ConeGeometry(0.68, 0.85, 4), hullMat);
    bow.rotation.x = -Math.PI / 2;
    bow.rotation.z = Math.PI / 4;
    bow.scale.set(1.0, 1.0, 0.52);
    bow.position.set(0, 0.26, -1.62);

    // Wooden thwart bench seats
    const midBench = new THREE.Mesh(new THREE.BoxGeometry(1.08, 0.07, 0.34), darkTrimMat);
    midBench.position.set(0, 0.34, 0.15);
    const bowBench = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.07, 0.32), darkTrimMat);
    bowBench.position.set(0, 0.34, -0.82);

    // Small warm amber bow lantern
    const lanternGlass = new THREE.Mesh(
      new THREE.CylinderGeometry(0.06, 0.06, 0.14, 6),
      new THREE.MeshBasicMaterial({ color: 0xffd282 })
    );
    lanternGlass.position.set(0, 0.48, -1.35);
    const bowLight = new THREE.PointLight(0xffb258, 2.2, 8.5, 1.6);
    bowLight.position.set(0, 0.56, -1.35);
    const bowHalo = createLightHalo(0xffc272, 1.0, 0.45);
    bowHalo.position.set(0, 0.52, -1.35);

    boatGroup.add(floor, leftSide, rightSide, stern, bow, midBench, bowBench, lanternGlass, bowLight, bowHalo);

    // Left & right pivoted wooden oars
    const makeOar = (side: -1 | 1) => {
      const pivot = new THREE.Group();
      pivot.position.set(side * 0.58, 0.44, -0.15);
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.025, 1.65, 5), oarMat);
      shaft.rotation.z = Math.PI / 2;
      shaft.position.set(side * 0.48, -0.08, 0);
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.03, 0.13), oarMat);
      blade.position.set(side * 1.28, -0.16, 0);
      pivot.add(shaft, blade);
      boatGroup.add(pivot);
      return pivot;
    };
    const leftOarPivot = makeOar(-1);
    const rightOarPivot = makeOar(1);

    boatGroup.position.set(-2.35, 0.06, -12.3);
    return { boatGroup, leftOarPivot, rightOarPivot };
  }

  private buildFarShoreLanding(): THREE.Group {
    const group = new THREE.Group();
    group.position.set(0, 0, -52.2);

    const pilingMat = applyPS1VertexSnap(
      new THREE.MeshLambertMaterial({ map: this.textures.pilingWood, color: 0x6c5e54 })
    );
    const earthMat = applyPS1VertexSnap(
      new THREE.MeshLambertMaterial({ map: this.textures.earthGround, color: 0x4b5752 })
    );

    // Small mossy far-shore spit & weathered wooden lantern post
    const bank = new THREE.Mesh(new THREE.CylinderGeometry(3.8, 5.2, 0.7, 9), earthMat);
    bank.position.set(0, -0.1, -2.0);
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.14, 2.2, 6), pilingMat);
    post.position.set(0, 1.0, 0);
    const topCap = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.08, 0.42), pilingMat);
    topCap.position.set(0, 2.1, 0);

    // Glowing far-shore lantern & resting cassette case
    const glow = new THREE.Mesh(
      new THREE.CylinderGeometry(0.09, 0.09, 0.2, 6),
      new THREE.MeshBasicMaterial({ color: 0xffd584 })
    );
    glow.position.set(0.1, 2.26, 0);
    const cassetteCase = new THREE.Mesh(
      new THREE.BoxGeometry(0.16, 0.03, 0.11),
      new THREE.MeshBasicMaterial({ color: 0xebe0c8 })
    );
    cassetteCase.position.set(-0.1, 2.16, 0.04);
    cassetteCase.rotation.y = 0.25;

    const beacon = new THREE.PointLight(0xffb45c, 4.4, 18, 1.35);
    beacon.position.set(0, 2.35, 0.3);
    const beaconHalo = createLightHalo(0xffbe68, 2.4, 0.58);
    beaconHalo.position.set(0.1, 2.3, 0);

    group.add(bank, post, topCap, glow, cassetteCase, beacon, beaconHalo);
    return group;
  }

  private buildLivingAtmosphere(
    lanternWorldPos: THREE.Vector3,
    cabinLightWorldPos: THREE.Vector3
  ): void {
    // 1. Curling pale chimney smoke puffs drifting gently from the cabin stone chimney
    const smokeGeo = new THREE.DodecahedronGeometry(0.24, 0);
    for (let i = 0; i < 14; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0x9aa8b8,
        transparent: true,
        opacity: 0.12,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(smokeGeo, mat);
      mesh.position.copy(this.chimneyTopWorldPos);
      mesh.position.y += (i / 14) * 4.5;
      this.scene.add(mesh);
      this.chimneySmoke.push({
        mesh,
        life: (i / 14) * 6.4,
        maxLife: 5.6 + (i % 4) * 0.75,
        driftX: 0.22 + (i % 3) * 0.07,
        driftZ: -0.14 + (i % 2) * 0.08,
      });
    }

    // 2. Tiny fluttering moths / night specks orbiting the dock lantern & glowing cabin window
    const mothGeo = new THREE.BoxGeometry(0.025, 0.018, 0.025);
    const mothMat = new THREE.MeshBasicMaterial({ color: 0xffebb8 });
    for (let i = 0; i < 10; i++) {
      const anchor = i < 6 ? lanternWorldPos : cabinLightWorldPos;
      const mesh = new THREE.Mesh(mothGeo, mothMat);
      this.scene.add(mesh);
      this.lanternMoths.push({
        mesh,
        anchor: anchor.clone(),
        radius: i < 6 ? 0.28 + (i % 3) * 0.14 : 0.45 + (i % 3) * 0.2,
        speed: 1.4 + (i % 5) * 0.45,
        phase: i * 1.15,
      });
    }
  }
}
