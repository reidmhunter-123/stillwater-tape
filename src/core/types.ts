import type * as THREE from 'three';

export type SurfaceType = 'wood' | 'earth' | 'stone' | 'snow';

export type StemId =
  | 'padBass'
  | 'vibraphone'
  | 'tremoloGuitar'
  | 'brushedDrums'
  | 'memoryTape';

export type RelicId =
  | 'polaroid'
  | 'cassette'
  | 'motelKey'
  | 'wristwatch'
  | 'dinerMug'
  | 'matchbook';

export type SceneId = 'dark-lake' | 'zen-garden' | 'sunset-beach' | 'snow-station';

export type ResolutionPreset = 'ultra' | 'classic' | 'dream' | 'hd';

export type TapePresetId = 'noir' | 'lofiRhodes' | 'liminalDrone' | 'dinerJazz';

export type MusicSourceMode = 'builtin' | 'local' | 'spotify';

export interface MixerSettings {
  music: number;    // 0..1
  ambience: number; // 0..1
  rain: number;     // 0..1
  hiss: number;     // 0..1
}

export interface AtmosphereSettings {
  activeScene: SceneId;
  rainEnabled: boolean;
  driftMode: boolean;
  cameraDrift: boolean;
  whispersEnabled: boolean;
  resolutionPreset: ResolutionPreset;
  tapePreset: TapePresetId;
  localTapeFx: boolean;
  spotifyUrl: string;
  mixer: MixerSettings;
}

export interface RelicDefinition {
  id: RelicId;
  name: string;
  tag: string;
  description: string;
  whisper: string;
  shiftNote: string;
  unlocksStem?: StemId;
}

export interface FishDefinition {
  id: string;
  name: string;
  subtitle: string;
  weightLabel: string;
  bodyColor: number;
  bellyColor: number;
  finColor: number;
  lengthScale: number;
}

export interface WorldShiftState {
  discoveredCount: number;
  totalTracksFound: number;
  unlockedStems: Record<StemId, boolean>;
  cabinWarmth: number;        // 0..1
  fogDensityShift: number;    // subtle adjustment to exponential fog
  distantLightVisible: boolean;
  horizonShimmer: number;     // 0..1
  radioClarity: number;       // 0..1
  dinerWarmth: number;        // 0..1
  /** Cross-scene echoes & endgame flags */
  secondCabinMug: boolean;
  litZenLanternCount: number;
  rowboatAvailable: boolean;
  dawnActive: boolean;
}

export interface WalkableResult {
  position: THREE.Vector3;
  surface: SurfaceType;
  onDock: boolean;
  nearWater: boolean;
  insideCabin?: boolean;
  elevation: number;
}

export interface InteractableTarget {
  id: string;
  label: string;
  sublabel?: string;
  position: THREE.Vector3;
  radius: number;
  onInteract: () => void;
}

export interface SpatialAnchors {
  lake: THREE.Vector3;
  cabin: THREE.Vector3;
  pines: THREE.Vector3;
}

/**
 * Modular world scene interface so Phase 5 (The Liminal Zen Garden)
 * plugs into the same input, rendering, audio, and memory core.
 */
export interface LiminalScene {
  readonly id: string;
  readonly title: string;
  readonly scene: THREE.Scene;
  getSpawnPoint(): { position: THREE.Vector3; yaw: number; pitch: number };
  constrainPosition(desired: THREE.Vector3): WalkableResult;
  getWaterLevel(): number;
  isPointOverWater(x: number, z: number): boolean;
  spawnWaterRipple(x: number, z: number, strength?: number): void;
  addFishToBucket?(fishColor: number): void;
  getSpatialAnchors(): SpatialAnchors;
  getInteractables(): InteractableTarget[];
  setRainEnabled(enabled: boolean): void;
  applyWorldShift(shift: WorldShiftState): void;
  update(dt: number, elapsed: number, playerPos: THREE.Vector3): void;
  dispose(): void;
}
