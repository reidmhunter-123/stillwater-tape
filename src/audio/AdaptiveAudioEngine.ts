import * as THREE from 'three';
import type {
  MixerSettings,
  RelicId,
  SceneId,
  SpatialAnchors,
  StemId,
  SurfaceType,
  TapePresetId,
  WorldShiftState,
} from '../core/types';
import type { StemTrackState } from './types';

interface ChordBar {
  bass: number[];
  pad: number[];
  guitar: number[];
  vibes: number[];
  tape: number[];
}

export interface TapePresetInfo {
  id: TapePresetId;
  shortLabel: string;
  cassetteTitle: string;
  bpm: number;
  subtitle: string;
  bars: ChordBar[];
}

// 62 BPM Twin Peaks / Angelo Badalamenti dream-noir progression (Fm9 -> Dbmaj7#11 -> Bbm9 -> C7b9)
const NOIR_BARS: ChordBar[] = [
  {
    bass: [43.65, 65.41],
    pad: [174.61, 207.65, 261.63, 311.13, 392.0],
    guitar: [87.31, 130.81, 207.65, 196.0, 155.56, 130.81, 174.61, 207.65],
    vibes: [392.0, 523.25, 622.25, 466.16],
    tape: [622.25, 523.25, 698.46, 622.25],
  },
  {
    bass: [43.65, 51.91],
    pad: [174.61, 207.65, 261.63, 349.23, 392.0],
    guitar: [87.31, 155.56, 207.65, 261.63, 196.0, 155.56, 130.81, 103.83],
    vibes: [523.25, 392.0, 698.46, 523.25],
    tape: [523.25, 466.16, 415.3, 392.0],
  },
  {
    bass: [34.65, 51.91],
    pad: [138.59, 174.61, 207.65, 261.63, 392.0],
    guitar: [69.3, 103.83, 174.61, 261.63, 207.65, 174.61, 138.59, 103.83],
    vibes: [523.25, 392.0, 415.3, 622.25],
    tape: [554.37, 523.25, 415.3, 523.25],
  },
  {
    bass: [34.65, 69.3],
    pad: [138.59, 207.65, 261.63, 349.23, 392.0],
    guitar: [69.3, 138.59, 174.61, 207.65, 261.63, 207.65, 174.61, 138.59],
    vibes: [349.23, 523.25, 415.3, 392.0],
    tape: [415.3, 523.25, 622.25, 554.37],
  },
  {
    bass: [58.27, 43.65],
    pad: [116.54, 138.59, 174.61, 207.65, 261.63],
    guitar: [116.54, 174.61, 207.65, 261.63, 277.18, 207.65, 174.61, 138.59],
    vibes: [523.25, 466.16, 415.3, 349.23],
    tape: [523.25, 466.16, 554.37, 523.25],
  },
  {
    bass: [58.27, 69.3],
    pad: [116.54, 174.61, 207.65, 261.63, 311.13],
    guitar: [116.54, 138.59, 174.61, 261.63, 207.65, 174.61, 138.59, 116.54],
    vibes: [622.25, 523.25, 466.16, 415.3],
    tape: [466.16, 415.3, 349.23, 392.0],
  },
  {
    bass: [65.41, 49.0],
    pad: [130.81, 174.61, 196.0, 233.08, 293.66],
    guitar: [65.41, 98.0, 174.61, 233.08, 196.0, 174.61, 130.81, 98.0],
    vibes: [466.16, 523.25, 587.33, 392.0],
    tape: [587.33, 523.25, 466.16, 415.3],
  },
  {
    bass: [65.41, 49.0],
    pad: [130.81, 164.81, 196.0, 233.08, 277.18],
    guitar: [65.41, 130.81, 164.81, 233.08, 277.18, 233.08, 196.0, 164.81],
    vibes: [554.37, 466.16, 392.0, 329.63],
    tape: [554.37, 493.88, 466.16, 392.0],
  },
];

// Helper to transpose any bar array by semitones for distinct harmonic worlds
function transposeBars(bars: ChordBar[], semitones: number): ChordBar[] {
  const ratio = Math.pow(2, semitones / 12);
  const shift = (arr: number[]) => arr.map((f) => Number((f * ratio).toFixed(2)));
  return bars.map((b) => ({
    bass: shift(b.bass),
    pad: shift(b.pad),
    guitar: shift(b.guitar),
    vibes: shift(b.vibes),
    tape: shift(b.tape),
  }));
}

export const TAPE_PRESETS: Record<TapePresetId, TapePresetInfo> = {
  noir: {
    id: 'noir',
    shortLabel: '01 NOIR',
    cassetteTitle: 'TAPE 01 — TWIN PEAKS NOIR',
    bpm: 62,
    subtitle: '62 BPM · F MINOR DREAM-JAZZ',
    bars: NOIR_BARS,
  },
  lofiRhodes: {
    id: 'lofiRhodes',
    shortLabel: '02 LO-FI',
    cassetteTitle: 'TAPE 02 — FOGGY LO-FI',
    bpm: 70,
    subtitle: '70 BPM · C MINOR WARM TAPE',
    bars: transposeBars(NOIR_BARS, -5),
  },
  liminalDrone: {
    id: 'liminalDrone',
    shortLabel: '03 DRONE',
    cassetteTitle: 'TAPE 03 — LIMINAL DRONE',
    bpm: 48,
    subtitle: '48 BPM · D MINOR DEEP MIST',
    bars: transposeBars(NOIR_BARS, -3),
  },
  dinerJazz: {
    id: 'dinerJazz',
    shortLabel: '04 DINER',
    cassetteTitle: 'TAPE 04 — 2 AM DINER JAZZ',
    bpm: 66,
    subtitle: '66 BPM · A MINOR BOOTH BALLAD',
    bars: transposeBars(NOIR_BARS, 4),
  },
};

const STEM_LABELS: Record<StemId, string> = {
  padBass: 'SYNTH PAD & BASS',
  tremoloGuitar: 'TREMOLO GUITAR',
  vibraphone: 'VIBRAPHONE',
  brushedDrums: 'BRUSHED JAZZ KIT',
  memoryTape: 'MEMORY TAPE LOOP',
};

/**
 * Adaptive procedural Web Audio API engine for Stillwater Tape.
 * Blends 62 BPM Twin Peaks dream-jazz stems, spatial 3D lake/cabin/pine foley,
 * optional rain, analog tape hiss/warmth, and bespoke Memory Relic cues.
 */
export class AdaptiveAudioEngine {
  private ctx: AudioContext | null = null;
  private started = false;

  // Buses
  private compressor!: DynamicsCompressorNode;
  private musicBus!: GainNode;
  private ambienceBus!: GainNode;
  private rainBus!: GainNode;
  private rainMuffleFilter!: BiquadFilterNode;
  private hissBus!: GainNode;
  private foleyBus!: GainNode;
  private masterFilter!: BiquadFilterNode;
  private reverbNode!: ConvolverNode;
  private reverbSend!: GainNode;

  // Local audio file playback nodes (optional Lo-Fi Tape FX routing)
  private localAudioEl: HTMLAudioElement | null = null;
  private localObjectUrl: string | null = null;
  private localSourceNode: MediaElementAudioSourceNode | null = null;
  private localGainNode: GainNode | null = null;
  private localFileName = '';
  private localTapeFx = true;

  // Spatial foley nodes
  private lakePanner!: PannerNode;
  private lakeGain!: GainNode;
  private surfGain!: GainNode;
  private winterWindGain!: GainNode;
  private trainRumbleGain!: GainNode;
  private cabinPanner!: PannerNode;
  private cabinFilter!: BiquadFilterNode;
  private cabinGain!: GainNode;
  private fireGain!: GainNode;
  private pinePanner!: PannerNode;
  private rainTarget = 0;
  private fireCrackleTimer: number | null = null;
  private trainClackTimer: number | null = null;
  private trainSpeedRatio = 0; // 0 stopped -> 1 cruising
  private trainClackPhase = 0;
  private externalMusicPlaying = false;
  private activeSceneId: SceneId = 'dark-lake';

  // Reusable noise buffers
  private pinkNoiseBuffer!: AudioBuffer;
  private brownNoiseBuffer!: AudioBuffer;
  private whiteNoiseBuffer!: AudioBuffer;

  // Musical stems & scheduler state
  private stems!: Record<StemId, StemTrackState>;
  private mutedStems = new Set<StemId>();
  private builtinEnabled = true;
  private activePreset: TapePresetId = 'noir';
  private eighthSec = 60 / 62 / 2;
  private nextStepTime = 0;
  private currentStep = 0;
  private schedulerTimer: number | null = null;

  // Adaptive states
  private mixer: MixerSettings = { music: 0.85, ambience: 0.8, rain: 0.7, hiss: 0.45 };
  private fishingFocus = 0; // 0 exploring -> 1 casting/waiting (warms filter subtly)
  private indoors = false;
  private fireLevel = 1.0;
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

  public async start(anchors: SpatialAnchors): Promise<void> {
    if (this.started && this.ctx) {
      if (this.ctx.state === 'suspended') {
        await this.ctx.resume();
      }
      return;
    }

    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    this.ctx = new AudioCtx();
    if (this.ctx.state === 'suspended') {
      await this.ctx.resume();
    }

    this.buildNoiseBuffers();
    this.buildMasterBus();
    this.buildStemTracks();
    this.buildContinuousAmbience(anchors);
    this.applyMixer();
    this.applyWorldShift(this.worldShift);

    this.started = true;
    this.nextStepTime = this.ctx.currentTime + 0.15;
    this.currentStep = 0;

    // Lookahead scheduler for tight, jitter-free musical timing
    this.schedulerTimer = window.setInterval(() => this.scheduleAhead(), 75);
    // Gentle sporadic wood fire crackle pops inside the cabin hearth
    this.fireCrackleTimer = window.setInterval(() => this.maybePlayFireCrackle(), 320);
    // Rhythmic steel rail clack-clack cadence when the midnight snow train is moving
    this.trainClackTimer = window.setInterval(() => this.tickTrainRailClack(), 190);
  }

  public isStarted(): boolean {
    return this.started;
  }

  public getStemSnapshot(): { id: StemId; label: string; unlocked: boolean; muted: boolean }[] {
    return (Object.keys(STEM_LABELS) as StemId[]).map((id) => ({
      id,
      label: STEM_LABELS[id],
      unlocked: this.worldShift.unlockedStems[id],
      muted: this.mutedStems.has(id),
    }));
  }

  public setTapePreset(preset: TapePresetId): void {
    this.activePreset = preset;
    this.eighthSec = 60 / TAPE_PRESETS[preset].bpm / 2;
  }

  public getTapePresetInfo(): TapePresetInfo {
    return TAPE_PRESETS[this.activePreset];
  }

  public toggleStemMute(id: StemId): void {
    if (!this.worldShift.unlockedStems[id]) return;
    if (this.mutedStems.has(id)) {
      this.mutedStems.delete(id);
    } else {
      this.mutedStems.add(id);
    }
    this.applyWorldShift(this.worldShift);
  }

  public setBuiltinMusicEnabled(enabled: boolean): void {
    this.builtinEnabled = enabled;
    if (this.started) {
      this.applyMixer();
    }
  }

  /** Briefly lowers a playing local audio file so a keepsake memory cue can be heard over it. */
  public duckLocalMusic(seconds: number, depth = 0.35): void {
    if (!this.ctx || !this.localGainNode) return;
    const now = this.ctx.currentTime;
    const full = this.mixer.music * 0.85;
    const gain = this.localGainNode.gain;
    gain.cancelScheduledValues(now);
    gain.setTargetAtTime(full * depth, now, 0.25);
    gain.setTargetAtTime(full, now + seconds, 0.8);
  }

  public setExternalMusicPlaying(playing: boolean): void {
    if (this.externalMusicPlaying === playing) return;
    this.externalMusicPlaying = playing;
    if (this.started) {
      this.applyWorldShift(this.worldShift);
    }
  }

  public async loadLocalAudioFile(file: File): Promise<void> {
    if (!this.ctx) return;
    if (this.ctx.state === 'suspended') {
      await this.ctx.resume();
    }
    this.ejectLocalAudio();

    const url = URL.createObjectURL(file);
    this.localObjectUrl = url;
    this.localFileName = file.name.replace(/\.[^/.]+$/, '');

    const audioEl = new Audio();
    audioEl.src = url;
    audioEl.loop = true;
    audioEl.crossOrigin = 'anonymous';
    this.localAudioEl = audioEl;

    this.localSourceNode = this.ctx.createMediaElementSource(audioEl);
    this.localGainNode = this.ctx.createGain();
    this.localGainNode.gain.value = this.mixer.music * 0.85;
    this.localSourceNode.connect(this.localGainNode);
    this.routeLocalAudioNode();

    await audioEl.play();
  }

  public toggleLocalPlayPause(): boolean {
    if (!this.localAudioEl) return false;
    if (this.localAudioEl.paused) {
      void this.localAudioEl.play();
      return true;
    }
    this.localAudioEl.pause();
    return false;
  }

  public ejectLocalAudio(): void {
    if (this.localAudioEl) {
      this.localAudioEl.pause();
      this.localAudioEl.src = '';
      this.localAudioEl = null;
    }
    if (this.localSourceNode) {
      try { this.localSourceNode.disconnect(); } catch { /* ignore */ }
      this.localSourceNode = null;
    }
    if (this.localGainNode) {
      try { this.localGainNode.disconnect(); } catch { /* ignore */ }
      this.localGainNode = null;
    }
    if (this.localObjectUrl) {
      URL.revokeObjectURL(this.localObjectUrl);
      this.localObjectUrl = null;
    }
    this.localFileName = '';
  }

  public setLocalTapeFx(enabled: boolean): void {
    this.localTapeFx = enabled;
    this.routeLocalAudioNode();
  }

  public getLocalAudioInfo(): { loaded: boolean; fileName: string; playing: boolean } {
    return {
      loaded: Boolean(this.localAudioEl),
      fileName: this.localFileName,
      playing: Boolean(this.localAudioEl && !this.localAudioEl.paused),
    };
  }

  private routeLocalAudioNode(): void {
    if (!this.localGainNode || !this.started) return;
    try { this.localGainNode.disconnect(); } catch { /* ignore */ }
    if (this.localTapeFx) {
      this.localGainNode.connect(this.masterFilter);
      this.localGainNode.connect(this.reverbSend);
    } else {
      this.localGainNode.connect(this.compressor);
    }
  }

  public setMixer(mixer: MixerSettings): void {
    this.mixer = { ...mixer };
    if (this.started) {
      this.applyMixer();
    }
  }

  public setRainEnabled(enabled: boolean): void {
    this.rainTarget = enabled ? 1 : 0;
    if (this.started) {
      this.applyMixer();
    }
  }

  public setFishingFocus(active: boolean): void {
    this.fishingFocus = active ? 1 : 0;
    if (!this.started || !this.ctx) return;
    const now = this.ctx.currentTime;
    // Gently warm the master low-pass when meditating with line in water
    const targetCutoff = active ? 2350 : 3150;
    this.masterFilter.frequency.setTargetAtTime(targetCutoff, now, 0.9);
  }

  public setActiveSceneProfile(sceneId: SceneId): void {
    this.activeSceneId = sceneId;
    if (!this.started || !this.ctx) return;
    const now = this.ctx.currentTime;
    if (sceneId === 'zen-garden') {
      // Soft bamboo water basin replaces lake lapping; silence cabin radio, hearth & ocean surf
      this.lakeGain.gain.setTargetAtTime(0.065, now, 0.7);
      this.surfGain.gain.setTargetAtTime(0.0, now, 0.7);
      this.winterWindGain.gain.setTargetAtTime(0.0, now, 0.7);
      this.trainRumbleGain.gain.setTargetAtTime(0.0, now, 0.7);
      this.cabinGain.gain.setTargetAtTime(0.0, now, 0.6);
      this.fireGain.gain.setTargetAtTime(0.0, now, 0.6);
      this.rainMuffleFilter.frequency.setTargetAtTime(4200, now, 0.6);
    } else if (sceneId === 'sunset-beach') {
      // Rolling crashing ocean surf + airy coastal breeze; silence lake dock, cabin radio & hearth
      this.lakeGain.gain.setTargetAtTime(0.0, now, 0.7);
      this.surfGain.gain.setTargetAtTime(0.36, now, 0.8);
      this.winterWindGain.gain.setTargetAtTime(0.0, now, 0.7);
      this.trainRumbleGain.gain.setTargetAtTime(0.0, now, 0.7);
      this.cabinGain.gain.setTargetAtTime(0.0, now, 0.6);
      this.fireGain.gain.setTargetAtTime(0.0, now, 0.6);
      this.rainMuffleFilter.frequency.setTargetAtTime(5800, now, 0.6);
    } else if (sceneId === 'snow-station') {
      // Hushed deadened midnight winter wind + muffled stillness; silence lake/surf/cabin
      this.lakeGain.gain.setTargetAtTime(0.0, now, 0.7);
      this.surfGain.gain.setTargetAtTime(0.0, now, 0.7);
      this.winterWindGain.gain.setTargetAtTime(0.24, now, 0.8);
      this.cabinGain.gain.setTargetAtTime(0.0, now, 0.6);
      this.fireGain.gain.setTargetAtTime(0.0, now, 0.6);
      this.rainMuffleFilter.frequency.setTargetAtTime(1400, now, 0.6);
    } else {
      this.lakeGain.gain.setTargetAtTime(0.17, now, 0.7);
      this.surfGain.gain.setTargetAtTime(0.0, now, 0.7);
      this.winterWindGain.gain.setTargetAtTime(0.0, now, 0.7);
      this.trainRumbleGain.gain.setTargetAtTime(0.0, now, 0.7);
      this.applyWorldShift(this.worldShift);
      this.setIndoors(this.indoors);
    }
  }

  public setTrainMotionAudio(speedRatio: number, aboard: boolean): void {
    this.trainSpeedRatio = Math.max(0, Math.min(1, speedRatio));
    if (!this.started || !this.ctx || this.activeSceneId !== 'snow-station') return;
    const now = this.ctx.currentTime;
    const rumbleLevel = aboard ? 0.14 + this.trainSpeedRatio * 0.28 : this.trainSpeedRatio * 0.16;
    this.trainRumbleGain.gain.setTargetAtTime(rumbleLevel, now, 0.25);
    // Inside the cozy train coach, winter blizzard wind softens slightly
    this.winterWindGain.gain.setTargetAtTime(aboard ? 0.11 : 0.24, now, 0.45);
  }

  public setIndoors(indoors: boolean): void {
    if (this.indoors === indoors) return;
    this.indoors = indoors;
    if (!this.started || !this.ctx || this.activeSceneId !== 'dark-lake') return;
    const now = this.ctx.currentTime;
    // Inside the cabin, rain sounds softly muffled on the cedar roof and cozy hearth warmth rises
    this.rainMuffleFilter.frequency.setTargetAtTime(indoors ? 720 : 6500, now, 0.55);
    this.applyFireGain(now, 0.6);
    const radioBase = 420 + this.worldShift.radioClarity * 620;
    this.cabinFilter.frequency.setTargetAtTime(indoors ? radioBase * 1.9 : radioBase, now, 0.55);
  }

  public setFireLevel(level: number): void {
    this.fireLevel = Math.max(0, Math.min(1.8, level));
    if (!this.started || !this.ctx || this.activeSceneId !== 'dark-lake') return;
    this.applyFireGain(this.ctx.currentTime, 0.45);
  }

  private applyFireGain(now: number, timeConst: number): void {
    const base = this.indoors ? 0.24 : 0.035;
    this.fireGain.gain.setTargetAtTime(base * this.fireLevel, now, timeConst);
  }

  public applyWorldShift(shift: WorldShiftState): void {
    this.worldShift = shift;
    if (!this.started || !this.ctx) return;
    const now = this.ctx.currentTime;

    // Even before unlocking, guitar whispers very faintly (0.2) so Twin Peaks DNA is present immediately!
    const targets: Record<StemId, number> = {
      padBass: 0.95,
      tremoloGuitar: shift.unlockedStems.tremoloGuitar ? 0.92 : 0.22,
      vibraphone: shift.unlockedStems.vibraphone ? 0.85 : 0.0,
      brushedDrums: shift.unlockedStems.brushedDrums ? 0.82 : 0.0,
      memoryTape: shift.unlockedStems.memoryTape ? 0.7 : 0.0,
    };

    for (const id of Object.keys(targets) as StemId[]) {
      const stem = this.stems[id];
      stem.unlocked = shift.unlockedStems[id];
      const effective = this.mutedStems.has(id) ? 0 : targets[id];
      stem.targetGain = effective;
      stem.gainNode.gain.setTargetAtTime(effective, now, 0.8);
    }

    // Cabin muffled radio opens up slightly as relics are found (ducks softly when Spotify plays!)
    if (this.activeSceneId === 'dark-lake') {
      const radioFreq = 420 + shift.radioClarity * 620;
      this.cabinFilter.frequency.setTargetAtTime(this.indoors ? radioFreq * 1.9 : radioFreq, now, 1.2);
      const duck = this.externalMusicPlaying ? 0.28 : 1.0;
      this.cabinGain.gain.setTargetAtTime((0.14 + shift.radioClarity * 0.16) * duck, now, 1.0);
    }
  }

  public updateListener(camera: THREE.Camera, anchors: SpatialAnchors): void {
    if (!this.started || !this.ctx) return;
    const listener = this.ctx.listener;
    const pos = camera.position;
    const forward = new THREE.Vector3();
    camera.getWorldDirection(forward);
    const up = camera.up;
    const now = this.ctx.currentTime;

    if (listener.positionX) {
      listener.positionX.setTargetAtTime(pos.x, now, 0.05);
      listener.positionY.setTargetAtTime(pos.y, now, 0.05);
      listener.positionZ.setTargetAtTime(pos.z, now, 0.05);
      listener.forwardX.setTargetAtTime(forward.x, now, 0.05);
      listener.forwardY.setTargetAtTime(forward.y, now, 0.05);
      listener.forwardZ.setTargetAtTime(forward.z, now, 0.05);
      listener.upX.setTargetAtTime(up.x, now, 0.05);
      listener.upY.setTargetAtTime(up.y, now, 0.05);
      listener.upZ.setTargetAtTime(up.z, now, 0.05);
    }

    this.lakePanner.positionX.setTargetAtTime(anchors.lake.x, now, 0.1);
    this.lakePanner.positionY.setTargetAtTime(anchors.lake.y, now, 0.1);
    this.lakePanner.positionZ.setTargetAtTime(anchors.lake.z, now, 0.1);

    this.cabinPanner.positionX.setTargetAtTime(anchors.cabin.x, now, 0.1);
    this.cabinPanner.positionY.setTargetAtTime(anchors.cabin.y, now, 0.1);
    this.cabinPanner.positionZ.setTargetAtTime(anchors.cabin.z, now, 0.1);

    this.pinePanner.positionX.setTargetAtTime(anchors.pines.x, now, 0.1);
    this.pinePanner.positionY.setTargetAtTime(anchors.pines.y, now, 0.1);
    this.pinePanner.positionZ.setTargetAtTime(anchors.pines.z, now, 0.1);
  }

  // -------------------- Tactical Foley One-Shots --------------------

  public playFootstep(surface: SurfaceType): void {
    if (!this.started || !this.ctx) return;
    const now = this.ctx.currentTime;

    if (surface === 'wood') {
      // Hollow weathered timber dock plank thump + subtle creak
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      const base = 95 + Math.random() * 26;
      osc.frequency.setValueAtTime(base, now);
      osc.frequency.exponentialRampToValueAtTime(42, now + 0.09);
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.14, now + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0008, now + 0.12);
      osc.connect(g);
      g.connect(this.foleyBus);
      osc.start(now);
      osc.stop(now + 0.14);

      // Occasional subtle plank creak
      if (Math.random() < 0.35) {
        const creak = this.ctx.createOscillator();
        const cg = this.ctx.createGain();
        creak.type = 'sawtooth';
        creak.frequency.setValueAtTime(220 + Math.random() * 90, now + 0.02);
        creak.frequency.linearRampToValueAtTime(160 + Math.random() * 50, now + 0.18);
        const cf = this.ctx.createBiquadFilter();
        cf.type = 'bandpass';
        cf.frequency.value = 480;
        cf.Q.value = 5;
        cg.gain.setValueAtTime(0.0001, now + 0.02);
        cg.gain.linearRampToValueAtTime(0.025, now + 0.06);
        cg.gain.exponentialRampToValueAtTime(0.0001, now + 0.2);
        creak.connect(cf);
        cf.connect(cg);
        cg.connect(this.foleyBus);
        creak.start(now + 0.02);
        creak.stop(now + 0.22);
      }
    } else if (surface === 'snow') {
      // Crisp, dry, deeply satisfying fresh-snow crunch footstep
      const src = this.ctx.createBufferSource();
      src.buffer = this.whiteNoiseBuffer;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(1650 + Math.random() * 550, now);
      bp.frequency.exponentialRampToValueAtTime(920, now + 0.14);
      bp.Q.value = 1.9;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.16, now + 0.022);
      g.gain.linearRampToValueAtTime(0.11, now + 0.08);
      g.gain.exponentialRampToValueAtTime(0.0008, now + 0.17);
      src.connect(bp);
      bp.connect(g);
      g.connect(this.foleyBus);
      src.start(now, Math.random() * 1.5, 0.2);

      // Soft muffled snow compression thud underneath
      const thud = this.ctx.createOscillator();
      const tg = this.ctx.createGain();
      thud.type = 'sine';
      thud.frequency.setValueAtTime(78, now);
      thud.frequency.exponentialRampToValueAtTime(36, now + 0.08);
      tg.gain.setValueAtTime(0.08, now);
      tg.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
      thud.connect(tg);
      tg.connect(this.foleyBus);
      thud.start(now);
      thud.stop(now + 0.1);
    } else {
      // Damp pine-needle earth crunch
      const src = this.ctx.createBufferSource();
      src.buffer = this.pinkNoiseBuffer;
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = surface === 'stone' ? 1400 : 620 + Math.random() * 220;
      filter.Q.value = 1.6;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.12, now + 0.015);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
      src.connect(filter);
      filter.connect(g);
      g.connect(this.foleyBus);
      src.start(now, Math.random() * 1.2, 0.16);
    }
  }

  public playCastWhoosh(): void {
    if (!this.started || !this.ctx) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.pinkNoiseBuffer;
    const f = this.ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.setValueAtTime(320, now);
    f.frequency.exponentialRampToValueAtTime(1450, now + 0.16);
    f.frequency.exponentialRampToValueAtTime(480, now + 0.34);
    f.Q.value = 2.4;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.22, now + 0.11);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.36);
    src.connect(f);
    f.connect(g);
    g.connect(this.foleyBus);
    src.start(now, 0.2, 0.4);
  }

  public playBobberPlop(): void {
    if (!this.started || !this.ctx) return;
    const now = this.ctx.currentTime;
    // Authentic upward water-droplet plop
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(220, now);
    osc.frequency.exponentialRampToValueAtTime(610, now + 0.085);
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.22, now + 0.012);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    osc.connect(g);
    g.connect(this.foleyBus);
    g.connect(this.reverbSend);
    osc.start(now);
    osc.stop(now + 0.2);

    this.playWaterSplash(0.14);
  }

  public playBiteTug(heavy = false): void {
    if (!this.started || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(heavy ? 115 : 165, now);
    osc.frequency.exponentialRampToValueAtTime(heavy ? 52 : 76, now + 0.22);
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(heavy ? 0.34 : 0.25, now + 0.015);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
    osc.connect(g);
    g.connect(this.foleyBus);
    g.connect(this.reverbSend);
    osc.start(now);
    osc.stop(now + 0.3);
  }

  public playReelClick(): void {
    if (!this.started || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(1150 + Math.random() * 220, now);
    const f = this.ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = 1600;
    f.Q.value = 4;
    g.gain.setValueAtTime(0.045, now);
    g.gain.exponentialRampToValueAtTime(0.0005, now + 0.025);
    osc.connect(f);
    f.connect(g);
    g.connect(this.foleyBus);
    osc.start(now);
    osc.stop(now + 0.03);
  }

  public playWaterSplash(level = 0.24): void {
    if (!this.started || !this.ctx) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.pinkNoiseBuffer;
    const f = this.ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.setValueAtTime(950, now);
    f.frequency.exponentialRampToValueAtTime(340, now + 0.42);
    f.Q.value = 1.1;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(level, now + 0.025);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.45);
    src.connect(f);
    f.connect(g);
    g.connect(this.foleyBus);
    g.connect(this.reverbSend);
    src.start(now, Math.random() * 1.5, 0.5);
  }

  public playUiClick(): void {
    if (!this.started || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(320, now);
    osc.frequency.exponentialRampToValueAtTime(120, now + 0.045);
    g.gain.setValueAtTime(0.11, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.05);
    osc.connect(g);
    g.connect(this.foleyBus);
    osc.start(now);
    osc.stop(now + 0.055);
  }

  public playCabinKnock(): void {
    if (!this.started || !this.ctx) return;
    const now = this.ctx.currentTime;
    // Soft hollow wooden knock (two taps) + warm distant radio chord swell
    for (let i = 0; i < 2; i++) {
      const t = now + i * 0.24;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(145 - i * 12, t);
      osc.frequency.exponentialRampToValueAtTime(58, t + 0.08);
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.24, t + 0.008);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.11);
      osc.connect(g);
      g.connect(this.foleyBus);
      osc.start(t);
      osc.stop(t + 0.13);
    }
    this.triggerEtherealChord([174.61, 261.63, 311.13, 392.0], now + 0.12, 3.4, 0.14);
  }

  public playSandRakeStroke(intensity = 0.6): void {
    if (!this.started || !this.ctx) return;
    const now = this.ctx.currentTime;
    // Crisp, dry, hypnotic white-gravel rake grain sound
    const src = this.ctx.createBufferSource();
    src.buffer = this.pinkNoiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1450 + Math.random() * 650, now);
    bp.Q.value = 1.4;
    const hp = this.ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 850;
    const g = this.ctx.createGain();
    const peak = Math.min(0.18, 0.065 + intensity * 0.1);
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(peak, now + 0.025);
    g.gain.exponentialRampToValueAtTime(0.0008, now + 0.14);
    src.connect(bp);
    bp.connect(hp);
    hp.connect(g);
    g.connect(this.foleyBus);
    src.start(now, Math.random() * 2.2, 0.17);
  }

  public playZenChime(pitchIndex?: number): void {
    if (!this.started || !this.ctx) return;
    const now = this.ctx.currentTime;
    // Pentatonic nocturnal wind-chime / bronze singing-bowl notes (F minor pentatonic)
    const notes = [523.25, 622.25, 698.46, 783.99, 932.33, 1046.5];
    const freq = notes[pitchIndex !== undefined ? pitchIndex % notes.length : Math.floor(Math.random() * notes.length)];
    this.triggerVibraphoneNote(freq, now, 4.2, 0.16, this.reverbSend);
    this.triggerVibraphoneNote(freq * 1.5, now + 0.12, 3.2, 0.06, this.reverbSend);
  }

  public playTrainHorn(distant = true): void {
    if (!this.started || !this.ctx) return;
    const now = this.ctx.currentTime;
    // Classic haunting 3-tone North American nocturnal train horn chord (F3 + Ab3 + C4) in lush snow fog reverb
    const tones = [174.61, 207.65, 261.63];
    const level = distant ? 0.075 : 0.11;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = distant ? 720 : 1250;
    filter.connect(this.reverbSend);
    filter.connect(this.foleyBus);

    for (const f of tones) {
      const osc = this.ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(f * 0.992, now);
      osc.frequency.linearRampToValueAtTime(f, now + 0.35);
      osc.detune.value = (Math.random() - 0.5) * 10;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(level / tones.length, now + 0.45);
      g.gain.setValueAtTime(level / tones.length, now + 1.55);
      g.gain.exponentialRampToValueAtTime(0.0004, now + 2.8);
      osc.connect(g);
      g.connect(filter);
      osc.start(now);
      osc.stop(now + 2.9);
    }
  }

  public playTrainAirBrake(): void {
    if (!this.started || !this.ctx) return;
    const now = this.ctx.currentTime;
    // Soft pneumatic air-brake hiss as the midnight train settles at the snow platform
    const src = this.ctx.createBufferSource();
    src.buffer = this.whiteNoiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(2200, now);
    bp.frequency.exponentialRampToValueAtTime(1100, now + 1.25);
    bp.Q.value = 1.4;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.11, now + 0.15);
    g.gain.exponentialRampToValueAtTime(0.0005, now + 1.35);
    src.connect(bp);
    bp.connect(g);
    g.connect(this.foleyBus);
    g.connect(this.reverbSend);
    src.start(now, Math.random(), 1.45);
  }

  public playStationBell(): void {
    if (!this.started || !this.ctx) return;
    const now = this.ctx.currentTime;
    // Frosted brass station platform bell ringing twice across the snowy woods
    for (let strike = 0; strike < 2; strike++) {
      const t = now + strike * 0.55;
      this.triggerVibraphoneNote(698.46, t, 2.8, 0.18, this.reverbSend);
      this.triggerVibraphoneNote(1396.9, t, 1.4, 0.06, this.reverbSend);
    }
  }

  public playPayphoneRing(): void {
    if (!this.started || !this.ctx) return;
    const now = this.ctx.currentTime;
    // Vintage muffled rotary telephone ring + soft receiver lift click
    this.playShortNoiseBurst(now, 880, 0.03, 0.14);
    const osc1 = this.ctx.createOscillator();
    const osc2 = this.ctx.createOscillator();
    osc1.frequency.value = 440;
    osc2.frequency.value = 480;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0005, now + 0.08);
    g.gain.linearRampToValueAtTime(0.045, now + 0.12);
    g.gain.setValueAtTime(0.045, now + 1.1);
    g.gain.exponentialRampToValueAtTime(0.0004, now + 1.35);
    osc1.connect(g);
    osc2.connect(g);
    g.connect(this.reverbSend);
    osc1.start(now + 0.08);
    osc2.start(now + 0.08);
    osc1.stop(now + 1.4);
    osc2.stop(now + 1.4);
  }

  public playDistantPayphoneRing(): void {
    if (!this.started || !this.ctx) return;
    const now = this.ctx.currentTime;
    // Quiet double-ring echoing across the snowy platform at still moments
    for (let r = 0; r < 2; r++) {
      const t = now + r * 0.65;
      const osc1 = this.ctx.createOscillator();
      const osc2 = this.ctx.createOscillator();
      osc1.frequency.value = 440;
      osc2.frequency.value = 480;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 920;
      bp.Q.value = 1.6;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.0004, t);
      g.gain.linearRampToValueAtTime(0.038 * this.mixer.ambience, t + 0.03);
      g.gain.setValueAtTime(0.038 * this.mixer.ambience, t + 0.36);
      g.gain.exponentialRampToValueAtTime(0.0004, t + 0.44);
      osc1.connect(bp);
      osc2.connect(bp);
      bp.connect(g);
      g.connect(this.reverbSend);
      osc1.start(t);
      osc2.start(t);
      osc1.stop(t + 0.46);
      osc2.stop(t + 0.46);
    }
  }

  public playOarSplash(): void {
    if (!this.started || !this.ctx) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.brownNoiseBuffer;
    const f = this.ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.setValueAtTime(420, now);
    f.frequency.exponentialRampToValueAtTime(190, now + 0.55);
    f.Q.value = 1.2;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.16, now + 0.08);
    g.gain.exponentialRampToValueAtTime(0.0008, now + 0.65);
    src.connect(f);
    f.connect(g);
    g.connect(this.foleyBus);
    g.connect(this.reverbSend);
    src.start(now, Math.random() * 1.5, 0.7);
  }

  public playFireplaceStoke(mode: 'warm' | 'roaring' | 'embers' | 'out'): void {
    if (!this.started || !this.ctx) return;
    const now = this.ctx.currentTime;

    if (mode === 'warm') {
      // Match strike + gentle hearth flame catch
      this.playShortNoiseBurst(now, 3100, 0.22, 0.16);
      this.playShortNoiseBurst(now + 0.16, 480, 0.35, 0.14);
      this.playShortNoiseBurst(now + 0.34, 2400, 0.035, 0.09);
    } else if (mode === 'roaring') {
      // Wooden log poke thud + lively flare-up whoosh + bright spark pops
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(118, now);
      osc.frequency.exponentialRampToValueAtTime(52, now + 0.11);
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.22, now + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0008, now + 0.13);
      osc.connect(g);
      g.connect(this.foleyBus);
      osc.start(now);
      osc.stop(now + 0.15);

      this.playShortNoiseBurst(now + 0.08, 420, 0.48, 0.18);
      this.playShortNoiseBurst(now + 0.14, 2800, 0.028, 0.12);
      this.playShortNoiseBurst(now + 0.26, 3400, 0.025, 0.11);
      this.playShortNoiseBurst(now + 0.42, 2100, 0.03, 0.09);
    } else if (mode === 'embers') {
      // Soft log settle + gentle low ember sigh
      this.playShortNoiseBurst(now, 320, 0.28, 0.11);
      this.playShortNoiseBurst(now + 0.12, 1950, 0.03, 0.06);
    } else {
      // Soft muted ash damp
      this.playShortNoiseBurst(now, 260, 0.32, 0.1);
    }
  }

  public playDawnResolution(): void {
    if (!this.started || !this.ctx) return;
    const now = this.ctx.currentTime;
    // Lush warm dawn sunrise resolution: Fmaj9 -> Cmaj9
    this.triggerEtherealChord([174.61, 220.0, 261.63, 329.63, 392.0], now + 0.1, 7.5, 0.22);
    this.triggerEtherealChord([130.81, 196.0, 246.94, 293.66, 329.63], now + 4.8, 8.0, 0.2);
    this.triggerVibraphoneNote(523.25, now + 1.1, 4.5, 0.14, this.reverbSend);
    this.triggerVibraphoneNote(659.25, now + 2.2, 4.8, 0.13, this.reverbSend);
    this.triggerVibraphoneNote(783.99, now + 3.4, 5.2, 0.12, this.reverbSend);
    this.triggerDawnBirdChirp(now + 2.8);
    this.triggerDawnBirdChirp(now + 5.6);
  }

  private triggerDawnBirdChirp(startTime: number): void {
    if (!this.ctx) return;
    const base = 2450 + Math.random() * 950;
    for (let n = 0; n < 2; n++) {
      const t = startTime + n * 0.22;
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(base, t);
      osc.frequency.exponentialRampToValueAtTime(base * (n === 0 ? 1.28 : 0.88), t + 0.12);
      const g = this.ctx.createGain();
      const peak = 0.022 * this.mixer.ambience;
      g.gain.setValueAtTime(0.0002, t);
      g.gain.linearRampToValueAtTime(peak, t + 0.03);
      g.gain.exponentialRampToValueAtTime(0.0002, t + 0.15);
      osc.connect(g);
      g.connect(this.reverbSend);
      osc.start(t);
      osc.stop(t + 0.17);
    }
  }

  public playCorkPop(): void {
    if (!this.started || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(160, now);
    osc.frequency.exponentialRampToValueAtTime(740, now + 0.055);
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.24, now + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0008, now + 0.09);
    osc.connect(g);
    g.connect(this.foleyBus);
    g.connect(this.reverbSend);
    osc.start(now);
    osc.stop(now + 0.11);
  }

  public playStoneSkip(bounceIndex: number): void {
    if (!this.started || !this.ctx) return;
    const now = this.ctx.currentTime;
    // Crisp watery skipping plip rising slightly in pitch with each lighter bounce
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    const base = 310 + bounceIndex * 75;
    osc.frequency.setValueAtTime(base, now);
    osc.frequency.exponentialRampToValueAtTime(base * 2.1, now + 0.055);
    const amp = Math.max(0.04, 0.19 - bounceIndex * 0.025);
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(amp, now + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0008, now + 0.11);
    osc.connect(g);
    g.connect(this.foleyBus);
    g.connect(this.reverbSend);
    osc.start(now);
    osc.stop(now + 0.13);
  }

  public playBeachMemoryChime(): void {
    if (!this.started || !this.ctx) return;
    const now = this.ctx.currentTime;
    // Warm sunlit-twilight major-9 coastal shimmer
    this.triggerEtherealChord([174.61, 220.0, 261.63, 329.63, 392.0], now, 4.2, 0.18);
    this.triggerVibraphoneNote(659.25, now + 0.18, 3.6, 0.14, this.reverbSend);
    this.triggerVibraphoneNote(783.99, now + 0.52, 4.0, 0.12, this.reverbSend);
  }

  public playBambooKnock(): void {
    if (!this.started || !this.ctx) return;
    const now = this.ctx.currentTime;
    // Hollow shishi-odoshi bamboo deer-scarer clack echoing in the foggy courtyard
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(420, now);
    osc.frequency.exponentialRampToValueAtTime(240, now + 0.075);
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.24, now + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0008, now + 0.14);
    osc.connect(g);
    g.connect(this.foleyBus);
    g.connect(this.reverbSend);
    osc.start(now);
    osc.stop(now + 0.16);
  }

  public playRadioTuneStatic(): void {
    if (!this.started || !this.ctx) return;
    const now = this.ctx.currentTime;
    // Authentic vintage AM/FM analog dial static sweep
    const src = this.ctx.createBufferSource();
    src.buffer = this.pinkNoiseBuffer;
    const f = this.ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.setValueAtTime(650, now);
    f.frequency.exponentialRampToValueAtTime(2400, now + 0.18);
    f.frequency.exponentialRampToValueAtTime(950, now + 0.36);
    f.Q.value = 3.2;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.18, now + 0.08);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.38);
    src.connect(f);
    f.connect(g);
    g.connect(this.foleyBus);
    src.start(now, Math.random(), 0.42);
  }

  public playDoorUnlock(): void {
    if (!this.started || !this.ctx) return;
    const now = this.ctx.currentTime;
    // Brass key metallic latch clunk
    this.playShortNoiseBurst(now, 1450, 0.04, 0.22);
    this.playShortNoiseBurst(now + 0.14, 920, 0.06, 0.25);
    this.playDoorCreak(true, now + 0.24);
    // Warm nostalgic major-9 resolution welcoming you inside
    this.triggerEtherealChord([174.61, 220.0, 261.63, 329.63, 392.0], now + 0.3, 4.4, 0.2);
  }

  public playDoorCreak(opening = true, startOffset?: number): void {
    if (!this.started || !this.ctx) return;
    const now = startOffset ?? this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const filter = this.ctx.createBiquadFilter();
    const g = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(opening ? 190 : 280, now);
    osc.frequency.linearRampToValueAtTime(opening ? 310 : 155, now + 0.42);
    filter.type = 'bandpass';
    filter.frequency.value = 520;
    filter.Q.value = 4.5;
    g.gain.setValueAtTime(0.0005, now);
    g.gain.linearRampToValueAtTime(0.055, now + 0.1);
    g.gain.exponentialRampToValueAtTime(0.0005, now + 0.46);
    osc.connect(filter);
    filter.connect(g);
    g.connect(this.foleyBus);
    g.connect(this.reverbSend);
    osc.start(now);
    osc.stop(now + 0.48);
  }

  /**
   * Plays a bespoke haunting sound vignette whenever a Memory Relic is pulled up or replayed.
   */
  public playRelicMemoryCue(id: RelicId): void {
    if (!this.started || !this.ctx) return;
    const now = this.ctx.currentTime;

    switch (id) {
      case 'polaroid': {
        // Faint camera shutter double-click + sunlit nostalgic vibraphone bloom
        this.playShortNoiseBurst(now, 1900, 0.03, 0.16);
        this.playShortNoiseBurst(now + 0.065, 1300, 0.04, 0.12);
        this.triggerVibraphoneNote(523.25, now + 0.18, 3.8, 0.22);
        this.triggerVibraphoneNote(622.25, now + 0.55, 3.6, 0.18);
        this.triggerVibraphoneNote(783.99, now + 0.95, 4.2, 0.2);
        break;
      }
      case 'cassette': {
        // Mechanical cassette deck clunk + pitch-warbled tape rewind glide
        this.playShortNoiseBurst(now, 420, 0.045, 0.22);
        const osc = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        osc.type = 'sawtooth';
        const f = this.ctx.createBiquadFilter();
        f.type = 'bandpass';
        f.frequency.value = 980;
        f.Q.value = 3;
        osc.frequency.setValueAtTime(640, now + 0.1);
        osc.frequency.exponentialRampToValueAtTime(215, now + 0.85);
        osc.frequency.linearRampToValueAtTime(261.63, now + 1.45);
        g.gain.setValueAtTime(0.001, now + 0.1);
        g.gain.linearRampToValueAtTime(0.11, now + 0.35);
        g.gain.exponentialRampToValueAtTime(0.001, now + 2.2);
        osc.connect(f);
        f.connect(g);
        g.connect(this.reverbSend);
        osc.start(now + 0.1);
        osc.stop(now + 2.3);
        this.triggerEtherealChord([174.61, 207.65, 261.63, 392.0], now + 0.9, 3.8, 0.16);
        break;
      }
      case 'motelKey': {
        // Metallic brass key chime + hollow distant latch
        const partials = [1046.5, 1480.0, 2217.5];
        for (const freq of partials) {
          const osc = this.ctx.createOscillator();
          const g = this.ctx.createGain();
          osc.type = 'sine';
          osc.frequency.value = freq;
          g.gain.setValueAtTime(0.001, now);
          g.gain.linearRampToValueAtTime(0.08, now + 0.008);
          g.gain.exponentialRampToValueAtTime(0.0005, now + 1.9);
          osc.connect(g);
          g.connect(this.reverbSend);
          osc.start(now);
          osc.stop(now + 2.0);
        }
        this.triggerEtherealChord([138.59, 207.65, 261.63, 349.23], now + 0.25, 4.2, 0.18);
        break;
      }
      case 'wristwatch': {
        // Four eerie hollow ticks echoing across the dark lake at 2:14
        for (let i = 0; i < 4; i++) {
          const t = now + i * 0.56;
          this.playShortNoiseBurst(t, i % 2 === 0 ? 2200 : 1750, 0.018, 0.16 * (1 - i * 0.15));
        }
        this.triggerEtherealChord([116.54, 174.61, 207.65, 311.13], now + 0.3, 4.0, 0.15);
        break;
      }
      case 'dinerMug': {
        // Soft ceramic clink + warm dreamy chord
        const osc = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(1680, now);
        g.gain.setValueAtTime(0.001, now);
        g.gain.linearRampToValueAtTime(0.14, now + 0.006);
        g.gain.exponentialRampToValueAtTime(0.0005, now + 0.55);
        osc.connect(g);
        g.connect(this.reverbSend);
        osc.start(now);
        osc.stop(now + 0.6);
        this.triggerEtherealChord([174.61, 261.63, 349.23, 392.0], now + 0.2, 4.2, 0.18);
        break;
      }
      case 'matchbook': {
        // Stereo match strike hiss + glowing warm resolve
        this.playShortNoiseBurst(now, 3200, 0.26, 0.2);
        this.triggerEtherealChord([130.81, 196.0, 261.63, 329.63, 392.0], now + 0.32, 4.6, 0.2);
        break;
      }
    }
  }

  public dispose(): void {
    if (this.schedulerTimer !== null) {
      window.clearInterval(this.schedulerTimer);
      this.schedulerTimer = null;
    }
    if (this.fireCrackleTimer !== null) {
      window.clearInterval(this.fireCrackleTimer);
      this.fireCrackleTimer = null;
    }
    if (this.trainClackTimer !== null) {
      window.clearInterval(this.trainClackTimer);
      this.trainClackTimer = null;
    }
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
    this.started = false;
  }

  // -------------------- Internal Graph Setup --------------------

  private buildNoiseBuffers(): void {
    const ctx = this.ctx!;
    const sr = ctx.sampleRate;
    const len = sr * 4;

    // White noise
    this.whiteNoiseBuffer = ctx.createBuffer(2, len, sr);
    for (let ch = 0; ch < 2; ch++) {
      const d = this.whiteNoiseBuffer.getChannelData(ch);
      for (let i = 0; i < len; i++) {
        d[i] = Math.random() * 2 - 1;
      }
    }

    // Pink noise (Paul Kellet filter)
    this.pinkNoiseBuffer = ctx.createBuffer(2, len, sr);
    for (let ch = 0; ch < 2; ch++) {
      const d = this.pinkNoiseBuffer.getChannelData(ch);
      let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
      for (let i = 0; i < len; i++) {
        const w = Math.random() * 2 - 1;
        b0 = 0.99886 * b0 + w * 0.0555179;
        b1 = 0.99332 * b1 + w * 0.0750759;
        b2 = 0.96900 * b2 + w * 0.1538520;
        b3 = 0.86650 * b3 + w * 0.3104856;
        b4 = 0.55000 * b4 + w * 0.5329522;
        b5 = -0.7616 * b5 - w * 0.0168980;
        d[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.045;
        b6 = w * 0.115926;
      }
    }

    // Brown noise (smooth low-end lake swell & rain warmth)
    this.brownNoiseBuffer = ctx.createBuffer(2, len, sr);
    for (let ch = 0; ch < 2; ch++) {
      const d = this.brownNoiseBuffer.getChannelData(ch);
      let last = 0;
      for (let i = 0; i < len; i++) {
        const w = Math.random() * 2 - 1;
        last = (last + 0.022 * w) / 1.022;
        d[i] = last * 2.2;
      }
    }
  }

  private buildMasterBus(): void {
    const ctx = this.ctx!;

    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -14;
    compressor.knee.value = 18;
    compressor.ratio.value = 3.5;
    compressor.attack.value = 0.01;
    compressor.release.value = 0.25;
    compressor.connect(ctx.destination);
    this.compressor = compressor;

    // Subtle analog tape saturation waveshaper
    const saturator = ctx.createWaveShaper();
    const curve = new Float32Array(256);
    for (let i = 0; i < 256; i++) {
      const x = (i / 255) * 2 - 1;
      curve[i] = Math.tanh(x * 1.35) / Math.tanh(1.35);
    }
    saturator.curve = curve;
    saturator.oversample = '2x';

    // Warm master low-pass EQ
    this.masterFilter = ctx.createBiquadFilter();
    this.masterFilter.type = 'lowpass';
    this.masterFilter.frequency.value = 3150;
    this.masterFilter.Q.value = 0.6;

    this.masterFilter.connect(saturator);
    saturator.connect(compressor);

    // Lush dark spring/hall reverb convolution impulse (3.2s stereo tail)
    this.reverbNode = ctx.createConvolver();
    const revLen = Math.floor(ctx.sampleRate * 3.2);
    const revBuf = ctx.createBuffer(2, revLen, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const data = revBuf.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < revLen; i++) {
        const t = i / revLen;
        const env = Math.pow(1 - t, 2.65);
        const n = (Math.random() * 2 - 1) * env;
        lp = lp * 0.72 + n * 0.28; // dark damped highs
        data[i] = lp * 0.45;
      }
    }
    this.reverbNode.buffer = revBuf;

    this.reverbSend = ctx.createGain();
    this.reverbSend.gain.value = 0.62;
    this.reverbSend.connect(this.reverbNode);
    this.reverbNode.connect(this.masterFilter);

    // Individual mixer buses
    this.musicBus = ctx.createGain();
    this.musicBus.connect(this.masterFilter);
    this.musicBus.connect(this.reverbSend);

    this.ambienceBus = ctx.createGain();
    this.ambienceBus.connect(this.masterFilter);

    this.rainBus = ctx.createGain();
    this.rainBus.gain.value = 0;
    this.rainMuffleFilter = ctx.createBiquadFilter();
    this.rainMuffleFilter.type = 'lowpass';
    this.rainMuffleFilter.frequency.value = 6500;
    this.rainBus.connect(this.rainMuffleFilter);
    this.rainMuffleFilter.connect(this.masterFilter);

    this.hissBus = ctx.createGain();
    this.hissBus.connect(compressor);

    this.foleyBus = ctx.createGain();
    this.foleyBus.gain.value = 0.9;
    this.foleyBus.connect(this.masterFilter);
  }

  private buildStemTracks(): void {
    const ctx = this.ctx!;
    const make = (id: StemId, initial: number): StemTrackState => {
      const gainNode = ctx.createGain();
      gainNode.gain.value = initial;
      gainNode.connect(this.musicBus);
      return {
        id,
        label: STEM_LABELS[id],
        unlocked: id === 'padBass',
        targetGain: initial,
        currentGain: initial,
        gainNode,
      };
    };

    this.stems = {
      padBass: make('padBass', 0.95),
      tremoloGuitar: make('tremoloGuitar', 0.22),
      vibraphone: make('vibraphone', 0.0),
      brushedDrums: make('brushedDrums', 0.0),
      memoryTape: make('memoryTape', 0.0),
    };
  }

  private buildContinuousAmbience(anchors: SpatialAnchors): void {
    const ctx = this.ctx!;

    // 1. Spatial Lake Water Lapping under the dock
    this.lakePanner = ctx.createPanner();
    this.lakePanner.panningModel = 'HRTF';
    this.lakePanner.distanceModel = 'inverse';
    this.lakePanner.refDistance = 5;
    this.lakePanner.maxDistance = 40;
    this.lakePanner.positionX.value = anchors.lake.x;
    this.lakePanner.positionY.value = anchors.lake.y;
    this.lakePanner.positionZ.value = anchors.lake.z;

    const lakeSrc = ctx.createBufferSource();
    lakeSrc.buffer = this.brownNoiseBuffer;
    lakeSrc.loop = true;
    const lakeFilter = ctx.createBiquadFilter();
    lakeFilter.type = 'bandpass';
    lakeFilter.frequency.value = 260;
    lakeFilter.Q.value = 0.9;

    const lakeGain = ctx.createGain();
    lakeGain.gain.value = 0.17;
    this.lakeGain = lakeGain;
    // Slow undulating swell LFO mimicking water lapping on pilings
    const lakeLfo = ctx.createOscillator();
    lakeLfo.frequency.value = 0.19;
    const lakeLfoDepth = ctx.createGain();
    lakeLfoDepth.gain.value = 0.085;
    lakeLfo.connect(lakeLfoDepth);
    lakeLfoDepth.connect(lakeGain.gain);
    lakeLfo.start();

    lakeSrc.connect(lakeFilter);
    lakeFilter.connect(lakeGain);
    lakeGain.connect(this.lakePanner);
    this.lakePanner.connect(this.ambienceBus);
    lakeSrc.start();

    // 1b. Rolling Crashing Ocean Surf (Scene 03: Infinite Sunset Beach, ~8.7s hypnotic wave cycle)
    const surfMaster = ctx.createGain();
    surfMaster.gain.value = 0; // Active only in sunset-beach
    this.surfGain = surfMaster;

    // Deep surf rumble bed
    const surfLowSrc = ctx.createBufferSource();
    surfLowSrc.buffer = this.brownNoiseBuffer;
    surfLowSrc.loop = true;
    const surfLowFilter = ctx.createBiquadFilter();
    surfLowFilter.type = 'lowpass';
    surfLowFilter.frequency.value = 340;
    const surfLowGain = ctx.createGain();
    surfLowGain.gain.value = 0.55;

    // Frothy crashing wave crest & receding foam wash
    const surfFoamSrc = ctx.createBufferSource();
    surfFoamSrc.buffer = this.pinkNoiseBuffer;
    surfFoamSrc.loop = true;
    const surfFoamFilter = ctx.createBiquadFilter();
    surfFoamFilter.type = 'bandpass';
    surfFoamFilter.frequency.value = 780;
    surfFoamFilter.Q.value = 0.65;
    const surfFoamGain = ctx.createGain();
    surfFoamGain.gain.value = 0.42;

    // Slow ~8.7s ocean swell LFO modulating both foam brightness and crash surge
    const surfLfo = ctx.createOscillator();
    surfLfo.frequency.value = 0.115;
    const surfAmpDepth = ctx.createGain();
    surfAmpDepth.gain.value = 0.34;
    const surfFreqDepth = ctx.createGain();
    surfFreqDepth.gain.value = 520;
    surfLfo.connect(surfAmpDepth);
    surfAmpDepth.connect(surfFoamGain.gain);
    surfLfo.connect(surfFreqDepth);
    surfFreqDepth.connect(surfFoamFilter.frequency);
    surfLfo.start();

    surfLowSrc.connect(surfLowFilter);
    surfLowFilter.connect(surfLowGain);
    surfLowGain.connect(surfMaster);

    surfFoamSrc.connect(surfFoamFilter);
    surfFoamFilter.connect(surfFoamGain);
    surfFoamGain.connect(surfMaster);

    surfMaster.connect(this.ambienceBus);
    surfLowSrc.start();
    surfFoamSrc.start();

    // 1c. Hushed Midnight Winter Wind & Train Bogie Rumble (Scene 04: Snow Station)
    const winterSrc = ctx.createBufferSource();
    winterSrc.buffer = this.pinkNoiseBuffer;
    winterSrc.loop = true;
    const winterFilter = ctx.createBiquadFilter();
    winterFilter.type = 'bandpass';
    winterFilter.frequency.value = 340;
    winterFilter.Q.value = 1.8;
    const winterLfo = ctx.createOscillator();
    winterLfo.frequency.value = 0.09;
    const winterDepth = ctx.createGain();
    winterDepth.gain.value = 140;
    winterLfo.connect(winterDepth);
    winterDepth.connect(winterFilter.frequency);
    winterLfo.start();
    this.winterWindGain = ctx.createGain();
    this.winterWindGain.gain.value = 0;
    winterSrc.connect(winterFilter);
    winterFilter.connect(this.winterWindGain);
    this.winterWindGain.connect(this.ambienceBus);
    winterSrc.start();

    const rumbleSrc = ctx.createBufferSource();
    rumbleSrc.buffer = this.brownNoiseBuffer;
    rumbleSrc.loop = true;
    const rumbleFilter = ctx.createBiquadFilter();
    rumbleFilter.type = 'lowpass';
    rumbleFilter.frequency.value = 165;
    this.trainRumbleGain = ctx.createGain();
    this.trainRumbleGain.gain.value = 0;
    rumbleSrc.connect(rumbleFilter);
    rumbleFilter.connect(this.trainRumbleGain);
    this.trainRumbleGain.connect(this.ambienceBus);
    rumbleSrc.start();

    // 2. Spatial Pine Wind sighing in the treetops
    this.pinePanner = ctx.createPanner();
    this.pinePanner.panningModel = 'HRTF';
    this.pinePanner.refDistance = 8;
    this.pinePanner.positionX.value = anchors.pines.x;
    this.pinePanner.positionY.value = anchors.pines.y;
    this.pinePanner.positionZ.value = anchors.pines.z;

    const windSrc = ctx.createBufferSource();
    windSrc.buffer = this.pinkNoiseBuffer;
    windSrc.loop = true;
    const windFilter = ctx.createBiquadFilter();
    windFilter.type = 'bandpass';
    windFilter.frequency.value = 460;
    windFilter.Q.value = 2.1;

    const windFreqLfo = ctx.createOscillator();
    windFreqLfo.frequency.value = 0.08;
    const windFreqDepth = ctx.createGain();
    windFreqDepth.gain.value = 180;
    windFreqLfo.connect(windFreqDepth);
    windFreqDepth.connect(windFilter.frequency);
    windFreqLfo.start();

    const windGain = ctx.createGain();
    windGain.gain.value = 0.14;
    windSrc.connect(windFilter);
    windFilter.connect(windGain);
    windGain.connect(this.pinePanner);
    this.pinePanner.connect(this.ambienceBus);
    windSrc.start();

    // 3. Spatial Muffled Cabin Hum / Late-Night Radio inside the single lit window
    this.cabinPanner = ctx.createPanner();
    this.cabinPanner.panningModel = 'HRTF';
    this.cabinPanner.distanceModel = 'exponential';
    this.cabinPanner.refDistance = 3.2;
    this.cabinPanner.rolloffFactor = 1.35;
    this.cabinPanner.positionX.value = anchors.cabin.x;
    this.cabinPanner.positionY.value = anchors.cabin.y;
    this.cabinPanner.positionZ.value = anchors.cabin.z;

    this.cabinFilter = ctx.createBiquadFilter();
    this.cabinFilter.type = 'lowpass';
    this.cabinFilter.frequency.value = 480;
    this.cabinFilter.Q.value = 1.8;

    this.cabinGain = ctx.createGain();
    this.cabinGain.gain.value = 0.16;

    // Warm 60Hz tungsten lamp/radio hum + ghostly distant FM chord drone
    const hum1 = ctx.createOscillator();
    hum1.type = 'sine';
    hum1.frequency.value = 116.54; // Bb2
    const hum2 = ctx.createOscillator();
    hum2.type = 'triangle';
    hum2.frequency.value = 174.61; // F3
    const hum3 = ctx.createOscillator();
    hum3.type = 'sine';
    hum3.frequency.value = 261.63; // C4
    const humMix = ctx.createGain();
    humMix.gain.value = 0.16;
    hum1.connect(humMix);
    hum2.connect(humMix);
    hum3.connect(humMix);
    humMix.connect(this.cabinFilter);

    const radioStatic = ctx.createBufferSource();
    radioStatic.buffer = this.pinkNoiseBuffer;
    radioStatic.loop = true;
    const radioStaticGain = ctx.createGain();
    radioStaticGain.gain.value = 0.08;
    radioStatic.connect(radioStaticGain);
    radioStaticGain.connect(this.cabinFilter);

    this.cabinFilter.connect(this.cabinGain);
    this.cabinGain.connect(this.cabinPanner);
    this.cabinPanner.connect(this.ambienceBus);
    hum1.start();
    hum2.start();
    hum3.start();
    radioStatic.start();

    // 3b. Cozy Cabin Fireplace Low Hearth Rumble (spatialized through cabin panner)
    const fireSrc = ctx.createBufferSource();
    fireSrc.buffer = this.brownNoiseBuffer;
    fireSrc.loop = true;
    const fireFilter = ctx.createBiquadFilter();
    fireFilter.type = 'lowpass';
    fireFilter.frequency.value = 210;
    this.fireGain = ctx.createGain();
    this.fireGain.gain.value = 0.035;
    fireSrc.connect(fireFilter);
    fireFilter.connect(this.fireGain);
    this.fireGain.connect(this.cabinPanner);
    fireSrc.start();

    // 4. Optional Rain on the Lake (dual layer: crisp water patter + soft low rain mist)
    const rainHigh = ctx.createBufferSource();
    rainHigh.buffer = this.whiteNoiseBuffer;
    rainHigh.loop = true;
    const rainHighF = ctx.createBiquadFilter();
    rainHighF.type = 'bandpass';
    rainHighF.frequency.value = 2400;
    rainHighF.Q.value = 0.65;
    const rainHighG = ctx.createGain();
    rainHighG.gain.value = 0.085;
    rainHigh.connect(rainHighF);
    rainHighF.connect(rainHighG);
    rainHighG.connect(this.rainBus);
    rainHigh.start();

    const rainBody = ctx.createBufferSource();
    rainBody.buffer = this.pinkNoiseBuffer;
    rainBody.loop = true;
    const rainBodyF = ctx.createBiquadFilter();
    rainBodyF.type = 'lowpass';
    rainBodyF.frequency.value = 950;
    const rainBodyG = ctx.createGain();
    rainBodyG.gain.value = 0.34;
    rainBody.connect(rainBodyF);
    rainBodyF.connect(rainBodyG);
    rainBodyG.connect(this.rainBus);
    rainBody.start();

    // 5. Continuous Analog Tape Hiss & Vinyl Warmth Floor
    const hissSrc = ctx.createBufferSource();
    hissSrc.buffer = this.pinkNoiseBuffer;
    hissSrc.loop = true;
    const hissFilter = ctx.createBiquadFilter();
    hissFilter.type = 'bandpass';
    hissFilter.frequency.value = 3400;
    hissFilter.Q.value = 0.7;
    const hissBase = ctx.createGain();
    hissBase.gain.value = 0.042;
    hissSrc.connect(hissFilter);
    hissFilter.connect(hissBase);
    hissBase.connect(this.hissBus);
    hissSrc.start();
  }

  private applyMixer(): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const builtinVol = this.builtinEnabled ? this.mixer.music * 0.62 : 0;
    this.musicBus.gain.setTargetAtTime(builtinVol, now, 0.2);
    if (this.localGainNode) {
      this.localGainNode.gain.setTargetAtTime(this.mixer.music * 0.85, now, 0.15);
    }
    this.ambienceBus.gain.setTargetAtTime(this.mixer.ambience * 0.95, now, 0.2);
    this.rainBus.gain.setTargetAtTime(this.rainTarget * this.mixer.rain * 0.95, now, 0.85);
    this.hissBus.gain.setTargetAtTime(this.mixer.hiss * 0.85, now, 0.25);
  }

  // -------------------- Musical Dream-Jazz Scheduler --------------------

  private tickTrainRailClack(): void {
    if (
      !this.started ||
      !this.ctx ||
      this.activeSceneId !== 'snow-station' ||
      this.trainSpeedRatio < 0.12 ||
      this.ctx.state !== 'running'
    ) {
      return;
    }
    // Iconic hypnotic train rail pattern: clack-clack ... pause ... clack-clack
    this.trainClackPhase = (this.trainClackPhase + 1) % 6;
    if (this.trainClackPhase !== 0 && this.trainClackPhase !== 1) return;

    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(this.trainClackPhase === 0 ? 118 : 102, now);
    osc.frequency.exponentialRampToValueAtTime(46, now + 0.07);
    const amp = 0.14 * this.trainSpeedRatio * this.mixer.ambience;
    g.gain.setValueAtTime(0.0005, now);
    g.gain.linearRampToValueAtTime(amp, now + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0005, now + 0.09);
    osc.connect(g);
    g.connect(this.foleyBus);
    osc.start(now);
    osc.stop(now + 0.11);
  }

  private maybePlayFireCrackle(): void {
    if (!this.started || !this.ctx || this.ctx.state !== 'running') {
      return;
    }
    if (this.activeSceneId === 'dark-lake' && this.worldShift.dawnActive && !this.indoors) {
      if (Math.random() < 0.05) {
        this.triggerDawnBirdChirp(this.ctx.currentTime + 0.08);
      }
      return;
    }
    if (this.activeSceneId !== 'dark-lake' || !this.indoors || this.fireLevel < 0.05) {
      return;
    }
    const crackleChance = Math.min(0.82, 0.32 + this.fireLevel * 0.26);
    if (Math.random() > crackleChance) return;
    const now = this.ctx.currentTime + Math.random() * 0.15;
    const src = this.ctx.createBufferSource();
    src.buffer = this.whiteNoiseBuffer;
    const f = this.ctx.createBiquadFilter();
    f.type = 'bandpass';
    const isDeepLogPop = this.fireLevel >= 1.2 && Math.random() < 0.25;
    f.frequency.value = isDeepLogPop ? 620 + Math.random() * 480 : 1800 + Math.random() * 2400;
    f.Q.value = isDeepLogPop ? 2.2 : 3.5;
    const g = this.ctx.createGain();
    const levelScale = 0.45 + this.fireLevel * 0.58;
    const peak = (0.045 + Math.random() * 0.065) * levelScale * this.mixer.ambience;
    g.gain.setValueAtTime(0.0005, now);
    g.gain.linearRampToValueAtTime(peak, now + 0.003);
    g.gain.exponentialRampToValueAtTime(
      0.0004,
      now + (isDeepLogPop ? 0.045 : 0.018) + Math.random() * 0.025
    );
    src.connect(f);
    f.connect(g);
    g.connect(this.cabinPanner);
    src.start(now, Math.random() * 2, 0.08);
  }

  private scheduleAhead(): void {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const lookahead = 0.24;
    while (this.nextStepTime < this.ctx.currentTime + lookahead) {
      this.scheduleStep(this.currentStep, this.nextStepTime);
      this.nextStepTime += this.eighthSec;
      this.currentStep = (this.currentStep + 1) % 64; // 8 bars * 8 eighth-notes
    }
  }

  private scheduleStep(step: number, time: number): void {
    if (!this.builtinEnabled) return;
    const barIndex = Math.floor(step / 8);
    const stepInBar = step % 8;
    const preset = TAPE_PRESETS[this.activePreset];
    const bar = preset.bars[barIndex];

    // 1. Dark Analog Synth Pad (re-attacks softly every 2 bars on step 0)
    if (stepInBar === 0 && barIndex % 2 === 0) {
      this.triggerDarkPad(bar.pad, time, this.eighthSec * 16.5);
    }

    // 2. Upright Bass (slow nocturnal pulse: beat 1 and syncopated beat 3.5)
    if (stepInBar === 0) {
      this.triggerUprightBass(bar.bass[0], time, this.eighthSec * 4.8, 0.42);
    } else if (stepInBar === 5) {
      this.triggerUprightBass(bar.bass[1], time, this.eighthSec * 3.1, 0.31);
    }

    // 3. Twin Peaks Reverb Tremolo Guitar (slow sparse arpeggio)
    const guitarFreq = bar.guitar[stepInBar];
    if (guitarFreq && (stepInBar === 0 || stepInBar === 2 || stepInBar === 3 || stepInBar === 5 || stepInBar === 6)) {
      const humanize = (Math.random() - 0.5) * 0.014;
      this.triggerTremoloGuitar(guitarFreq, time + humanize, this.eighthSec * 3.2);
    }

    // 4. Haunted Vibraphone (unlocked by Polaroid)
    if (this.stems.vibraphone.targetGain > 0.01) {
      if (stepInBar === 1 || stepInBar === 4 || (barIndex % 2 === 1 && stepInBar === 7)) {
        const note = bar.vibes[(stepInBar + barIndex) % bar.vibes.length];
        this.triggerVibraphoneNote(note, time + 0.01, this.eighthSec * 5.2, 0.15, this.stems.vibraphone.gainNode);
      }
    }

    // 5. Brushed Jazz Snare & Ride (unlocked by Wristwatch)
    if (this.stems.brushedDrums.targetGain > 0.01) {
      // Soft ride shimmer on beats 1, 2, 3, 4 (+ gentle jazz skip on step 5)
      if (stepInBar % 2 === 0) {
        this.triggerBrushRide(time, stepInBar === 0 ? 0.11 : 0.075);
      } else if (stepInBar === 5) {
        this.triggerBrushRide(time + 0.028, 0.055); // subtle jazz swing skip
      }
      // Warm brushed snare sweep on beats 2 & 4 (steps 2 and 6)
      if (stepInBar === 2 || stepInBar === 6) {
        this.triggerBrushSnare(time, 0.16);
      }
    }

    // 6. Detuned Memory Tape Loop (unlocked by Key / Mug / 3+ Relics)
    if (this.stems.memoryTape.targetGain > 0.01 && (stepInBar === 0 || stepInBar === 4)) {
      const note = bar.tape[(barIndex + (stepInBar === 4 ? 2 : 0)) % bar.tape.length];
      this.triggerMemoryTapeNote(note, time, this.eighthSec * 4.5);
    }
  }

  private triggerDarkPad(freqs: number[], startTime: number, duration: number): void {
    const ctx = this.ctx!;
    const bus = this.stems.padBass.gainNode;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(340, startTime);
    filter.frequency.linearRampToValueAtTime(640 - this.fishingFocus * 120, startTime + duration * 0.45);
    filter.frequency.linearRampToValueAtTime(300, startTime + duration);
    filter.Q.value = 1.2;

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, startTime);
    env.gain.linearRampToValueAtTime(0.055, startTime + duration * 0.28);
    env.gain.linearRampToValueAtTime(0.042, startTime + duration * 0.72);
    env.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    filter.connect(env);
    env.connect(bus);

    for (const f of freqs) {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.value = f;
      osc.detune.value = (Math.random() - 0.5) * 14; // analog drift
      osc.connect(filter);
      osc.start(startTime);
      osc.stop(startTime + duration + 0.05);
    }
  }

  private triggerUprightBass(freq: number, startTime: number, duration: number, level: number): void {
    const ctx = this.ctx!;
    const bus = this.stems.padBass.gainNode;

    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq * 1.008, startTime);
    osc.frequency.exponentialRampToValueAtTime(freq, startTime + 0.05);

    const sub = ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.value = freq;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(520, startTime);
    filter.frequency.exponentialRampToValueAtTime(155, startTime + duration * 0.7);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, startTime);
    env.gain.linearRampToValueAtTime(level, startTime + 0.022);
    env.gain.exponentialRampToValueAtTime(0.0008, startTime + duration);

    osc.connect(filter);
    sub.connect(filter);
    filter.connect(env);
    env.connect(bus);

    osc.start(startTime);
    sub.start(startTime);
    osc.stop(startTime + duration + 0.04);
    sub.stop(startTime + duration + 0.04);
  }

  private triggerTremoloGuitar(freq: number, startTime: number, duration: number): void {
    const ctx = this.ctx!;
    const bus = this.stems.tremoloGuitar.gainNode;

    const osc1 = ctx.createOscillator();
    osc1.type = 'triangle';
    osc1.frequency.value = freq;

    const osc2 = ctx.createOscillator();
    osc2.type = 'sawtooth';
    osc2.frequency.value = freq * 2;
    const harmGain = ctx.createGain();
    harmGain.gain.value = 0.22;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(1650, startTime);
    filter.frequency.exponentialRampToValueAtTime(520, startTime + duration * 0.65);

    // Classic Angelo Badalamenti / Twin Peaks 4.5Hz tremolo amp shimmer
    const tremoloGain = ctx.createGain();
    tremoloGain.gain.value = 0.72;
    const tremLfo = ctx.createOscillator();
    tremLfo.frequency.value = 4.6;
    const tremDepth = ctx.createGain();
    tremDepth.gain.value = 0.26;
    tremLfo.connect(tremDepth);
    tremDepth.connect(tremoloGain.gain);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, startTime);
    env.gain.linearRampToValueAtTime(0.145, startTime + 0.014);
    env.gain.exponentialRampToValueAtTime(0.0006, startTime + duration);

    osc1.connect(filter);
    osc2.connect(harmGain);
    harmGain.connect(filter);
    filter.connect(tremoloGain);
    tremoloGain.connect(env);
    env.connect(bus);

    osc1.start(startTime);
    osc2.start(startTime);
    tremLfo.start(startTime);
    osc1.stop(startTime + duration + 0.05);
    osc2.stop(startTime + duration + 0.05);
    tremLfo.stop(startTime + duration + 0.05);
  }

  private triggerVibraphoneNote(
    freq: number,
    startTime: number,
    duration: number,
    level: number,
    dest?: AudioNode
  ): void {
    const ctx = this.ctx!;
    const target = dest ?? this.reverbSend;

    const fund = ctx.createOscillator();
    fund.type = 'sine';
    fund.frequency.value = freq;

    const overtone = ctx.createOscillator();
    overtone.type = 'sine';
    overtone.frequency.value = freq * 3.98;
    const overEnv = ctx.createGain();
    overEnv.gain.setValueAtTime(0.06 * level, startTime);
    overEnv.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.18);

    // Vibraphone motor fan vibrato
    const vibGain = ctx.createGain();
    vibGain.gain.value = 0.8;
    const motor = ctx.createOscillator();
    motor.frequency.value = 5.1;
    const motorDepth = ctx.createGain();
    motorDepth.gain.value = 0.2;
    motor.connect(motorDepth);
    motorDepth.connect(vibGain.gain);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, startTime);
    env.gain.linearRampToValueAtTime(level, startTime + 0.012);
    env.gain.exponentialRampToValueAtTime(0.0004, startTime + duration);

    fund.connect(vibGain);
    overtone.connect(overEnv);
    overEnv.connect(vibGain);
    vibGain.connect(env);
    env.connect(target);

    fund.start(startTime);
    overtone.start(startTime);
    motor.start(startTime);
    fund.stop(startTime + duration + 0.05);
    overtone.stop(startTime + 0.25);
    motor.stop(startTime + duration + 0.05);
  }

  private triggerBrushSnare(startTime: number, level: number): void {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.pinkNoiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 1850;
    filter.Q.value = 1.1;

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, startTime);
    env.gain.linearRampToValueAtTime(level, startTime + 0.045);
    env.gain.exponentialRampToValueAtTime(0.0008, startTime + 0.26);

    src.connect(filter);
    filter.connect(env);
    env.connect(this.stems.brushedDrums.gainNode);
    src.start(startTime, Math.random() * 1.8, 0.3);
  }

  private triggerBrushRide(startTime: number, level: number): void {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.whiteNoiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.value = 5200;

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, startTime);
    env.gain.linearRampToValueAtTime(level * 0.45, startTime + 0.008);
    env.gain.exponentialRampToValueAtTime(0.0005, startTime + 0.14);

    src.connect(filter);
    filter.connect(env);
    env.connect(this.stems.brushedDrums.gainNode);
    src.start(startTime, Math.random() * 1.8, 0.18);
  }

  private triggerMemoryTapeNote(freq: number, startTime: number, duration: number): void {
    const ctx = this.ctx!;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, startTime);

    // Subtle nostalgic tape wow-and-flutter pitch drift
    const wow = ctx.createOscillator();
    wow.frequency.value = 1.4;
    const wowDepth = ctx.createGain();
    wowDepth.gain.value = 3.2;
    wow.connect(wowDepth);
    wowDepth.connect(osc.frequency);

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 1100;
    filter.Q.value = 1.6;

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, startTime);
    env.gain.linearRampToValueAtTime(0.068, startTime + 0.42);
    env.gain.exponentialRampToValueAtTime(0.0005, startTime + duration);

    osc.connect(filter);
    filter.connect(env);
    env.connect(this.stems.memoryTape.gainNode);

    osc.start(startTime);
    wow.start(startTime);
    osc.stop(startTime + duration + 0.05);
    wow.stop(startTime + duration + 0.05);
  }

  private triggerEtherealChord(freqs: number[], startTime: number, duration: number, level: number): void {
    const ctx = this.ctx!;
    for (const f of freqs) {
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.value = f;
      osc.detune.value = (Math.random() - 0.5) * 16;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, startTime);
      g.gain.linearRampToValueAtTime(level / freqs.length, startTime + 0.35);
      g.gain.exponentialRampToValueAtTime(0.0004, startTime + duration);
      osc.connect(g);
      g.connect(this.reverbSend);
      osc.start(startTime);
      osc.stop(startTime + duration + 0.05);
    }
  }

  private playShortNoiseBurst(startTime: number, freq: number, duration: number, level: number): void {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.whiteNoiseBuffer;
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = freq;
    f.Q.value = 2.5;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, startTime);
    g.gain.linearRampToValueAtTime(level, startTime + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0004, startTime + duration);
    src.connect(f);
    f.connect(g);
    g.connect(this.foleyBus);
    g.connect(this.reverbSend);
    src.start(startTime, Math.random(), duration + 0.02);
  }
}
