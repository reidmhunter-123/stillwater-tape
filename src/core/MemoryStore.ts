import type {
  AtmosphereSettings,
  RelicId,
  ResolutionPreset,
  SceneId,
  StemId,
  TapePresetId,
  WorldShiftState,
} from './types';
import { KEEPSAKES, PLACES, type KeepsakeDefinition, type PlaceDefinition } from '../story/keepsakes';

const STORAGE_KEY = 'stillwater_tape_memory_v1';

const SCENE_IDS: readonly SceneId[] = ['dark-lake', 'zen-garden', 'sunset-beach', 'snow-station'];
const RESOLUTION_PRESETS: readonly ResolutionPreset[] = ['ultra', 'classic', 'dream'];
const TAPE_PRESETS: readonly TapePresetId[] = ['noir', 'lofiRhodes', 'liminalDrone', 'dinerJazz'];

function pickValid<T>(value: unknown, allowed: readonly T[], fallback: T): T {
  return allowed.includes(value as T) ? (value as T) : fallback;
}

function clamp01(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : fallback;
}

interface PersistedData {
  discoveredRelics: RelicId[];
  discoveredKeepsakes?: string[];
  fishCaught: number;
  totalCasts: number;
  atmosphere: AtmosphereSettings;
}

const DEFAULT_ATMOSPHERE: AtmosphereSettings = {
  activeScene: 'dark-lake',
  rainEnabled: false,
  driftMode: false,
  cameraDrift: false,
  whispersEnabled: true,
  resolutionPreset: 'classic',
  tapePreset: 'noir',
  localTapeFx: true,
  spotifyUrl: '',
  mixer: {
    music: 0.85,
    ambience: 0.8,
    rain: 0.7,
    hiss: 0.45,
  },
};

export type MemoryListener = () => void;

/**
 * Persistent store for recovered Memory Relics, fish counts, atmosphere settings,
 * and derived WorldShiftState that subtly alters both music and scene visuals.
 */
export class MemoryStore {
  private discoveredRelics = new Set<RelicId>();
  private discoveredKeepsakes = new Set<string>();
  private fishCaught = 0;
  private totalCasts = 0;
  private atmosphere: AtmosphereSettings = structuredClone(DEFAULT_ATMOSPHERE);
  private listeners = new Set<MemoryListener>();

  constructor() {
    this.load();
  }

  public subscribe(listener: MemoryListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  public hasRelic(id: RelicId): boolean {
    return this.discoveredRelics.has(id);
  }

  public getDiscoveredRelics(): RelicId[] {
    return Array.from(this.discoveredRelics);
  }

  public discoverRelic(id: RelicId): boolean {
    const isNew = !this.discoveredRelics.has(id);
    if (isNew) {
      this.discoveredRelics.add(id);
      this.save();
      this.emit();
    }
    return isNew;
  }

  /** Whether a keepsake on the tape has been found (lake keepsakes use the relic save data). */
  public hasKeepsake(k: KeepsakeDefinition): boolean {
    return k.relicId ? this.discoveredRelics.has(k.relicId) : this.discoveredKeepsakes.has(k.id);
  }

  public discoverKeepsake(k: KeepsakeDefinition): boolean {
    if (k.relicId) return this.discoverRelic(k.relicId);
    if (this.discoveredKeepsakes.has(k.id)) return false;
    this.discoveredKeepsakes.add(k.id);
    this.save();
    this.emit();
    return true;
  }

  public getFoundTrackCount(): number {
    return KEEPSAKES.filter((k) => this.hasKeepsake(k)).length;
  }

  /** A place is complete once every one of its tracks has a found keepsake. */
  public isPlaceComplete(place: PlaceDefinition): boolean {
    const found = KEEPSAKES.filter((k) => k.scene === place.scene && this.hasKeepsake(k)).length;
    return found >= place.trackCount;
  }

  /** The soaked tape label: fragments of completed places are readable, the rest stays smeared. */
  public getTapeLabel(): string {
    return PLACES.map((p) => (this.isPlaceComplete(p) ? p.labelFragment : '~'.repeat(p.labelFragment.length))).join(' ');
  }

  public recordFishCaught(): void {
    this.fishCaught += 1;
    this.save();
    this.emit();
  }

  public recordCast(): void {
    this.totalCasts += 1;
    this.save();
  }

  public getFishCaught(): number {
    return this.fishCaught;
  }

  public getTotalCasts(): number {
    return this.totalCasts;
  }

  public getAtmosphere(): AtmosphereSettings {
    return this.atmosphere;
  }

  public setActiveScene(scene: SceneId): void {
    if (this.atmosphere.activeScene === scene) return;
    this.atmosphere.activeScene = scene;
    this.save();
    this.emit();
  }

  public setRainEnabled(enabled: boolean): void {
    if (this.atmosphere.rainEnabled === enabled) return;
    this.atmosphere.rainEnabled = enabled;
    this.save();
    this.emit();
  }

  public setDriftMode(enabled: boolean): void {
    if (this.atmosphere.driftMode === enabled) return;
    this.atmosphere.driftMode = enabled;
    this.save();
    this.emit();
  }

  public setCameraDrift(enabled: boolean): void {
    if (this.atmosphere.cameraDrift === enabled) return;
    this.atmosphere.cameraDrift = enabled;
    this.save();
    this.emit();
  }

  public setWhispersEnabled(enabled: boolean): void {
    if (this.atmosphere.whispersEnabled === enabled) return;
    this.atmosphere.whispersEnabled = enabled;
    this.save();
    this.emit();
  }

  public setResolutionPreset(preset: ResolutionPreset): void {
    if (this.atmosphere.resolutionPreset === preset) return;
    this.atmosphere.resolutionPreset = preset;
    this.save();
    this.emit();
  }

  public setTapePreset(preset: TapePresetId): void {
    if (this.atmosphere.tapePreset === preset) return;
    this.atmosphere.tapePreset = preset;
    this.save();
    this.emit();
  }

  public setLocalTapeFx(enabled: boolean): void {
    if (this.atmosphere.localTapeFx === enabled) return;
    this.atmosphere.localTapeFx = enabled;
    this.save();
    this.emit();
  }

  public setSpotifyUrl(url: string): void {
    if (this.atmosphere.spotifyUrl === url) return;
    this.atmosphere.spotifyUrl = url;
    this.save();
    this.emit();
  }

  public setMixerValue(key: keyof AtmosphereSettings['mixer'], value: number): void {
    const clamped = Math.max(0, Math.min(1, value));
    if (Math.abs(this.atmosphere.mixer[key] - clamped) < 0.001) return;
    this.atmosphere.mixer[key] = clamped;
    this.save();
    this.emit();
  }

  public resetAllMemories(): void {
    this.discoveredRelics.clear();
    this.discoveredKeepsakes.clear();
    this.fishCaught = 0;
    this.totalCasts = 0;
    this.save();
    this.emit();
  }

  public getWorldShift(): WorldShiftState {
    const has = (id: RelicId) => this.discoveredRelics.has(id);
    const count = this.discoveredRelics.size;

    const unlockedStems: Record<StemId, boolean> = {
      padBass: true,
      vibraphone: has('polaroid'),
      tremoloGuitar: has('cassette'),
      brushedDrums: has('wristwatch'),
      memoryTape: has('motelKey') || has('dinerMug') || count >= 3,
    };

    return {
      discoveredCount: count,
      unlockedStems,
      cabinWarmth: (has('motelKey') ? 0.55 : 0) + (has('dinerMug') ? 0.25 : 0) + count * 0.04,
      fogDensityShift: has('wristwatch') ? 0.006 : 0,
      distantLightVisible: has('matchbook'),
      horizonShimmer: has('polaroid') ? 1 : 0,
      radioClarity: (has('cassette') ? 0.6 : 0.15) + (has('motelKey') ? 0.25 : 0),
      dinerWarmth: has('dinerMug') ? 1 : 0,
    };
  }

  private emit(): void {
    for (const listener of this.listeners) {
      listener();
    }
  }

  private load(): void {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as Partial<PersistedData>;
      if (Array.isArray(parsed.discoveredRelics)) {
        for (const id of parsed.discoveredRelics) {
          this.discoveredRelics.add(id);
        }
      }
      if (Array.isArray(parsed.discoveredKeepsakes)) {
        for (const id of parsed.discoveredKeepsakes) {
          this.discoveredKeepsakes.add(id);
        }
      }
      if (typeof parsed.fishCaught === 'number') {
        this.fishCaught = parsed.fishCaught;
      }
      if (typeof parsed.totalCasts === 'number') {
        this.totalCasts = parsed.totalCasts;
      }
      if (parsed.atmosphere) {
        const a = parsed.atmosphere;
        const d = DEFAULT_ATMOSPHERE;
        const m = a.mixer ?? d.mixer;
        // Merge, then re-validate every enum/number so a stale or hand-edited save
        // (e.g. from an older build) can never load an unknown scene or preset.
        this.atmosphere = {
          ...d,
          ...a,
          activeScene: pickValid(a.activeScene, SCENE_IDS, d.activeScene),
          resolutionPreset: pickValid(a.resolutionPreset, RESOLUTION_PRESETS, d.resolutionPreset),
          tapePreset: pickValid(a.tapePreset, TAPE_PRESETS, d.tapePreset),
          mixer: {
            music: clamp01(m.music, d.mixer.music),
            ambience: clamp01(m.ambience, d.mixer.ambience),
            rain: clamp01(m.rain, d.mixer.rain),
            hiss: clamp01(m.hiss, d.mixer.hiss),
          },
        };
      }
    } catch {
      // Ignore corrupt or unavailable storage.
    }
  }

  private save(): void {
    try {
      const data: PersistedData = {
        discoveredRelics: Array.from(this.discoveredRelics),
        discoveredKeepsakes: Array.from(this.discoveredKeepsakes),
        fishCaught: this.fishCaught,
        totalCasts: this.totalCasts,
        atmosphere: this.atmosphere,
      };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    } catch {
      // Ignore storage quota or private-mode errors.
    }
  }
}
