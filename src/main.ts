import './styles.css';
import * as THREE from 'three';
import { AdaptiveAudioEngine } from './audio/AdaptiveAudioEngine';
import { SpotifyPlayerService } from './audio/SpotifyPlayerService';
import { AmbientCameraDrift } from './core/AmbientCameraDrift';
import { FirstPersonController } from './core/FirstPersonController';
import { MemoryStore } from './core/MemoryStore';
import type { InteractableTarget, LiminalScene, SceneId } from './core/types';
import { FishingSystem } from './fishing/FishingSystem';
import { StoneSkippingSystem } from './beach/StoneSkippingSystem';
import { DesktopInputProvider } from './input/DesktopInputProvider';
import { InputManager } from './input/InputManager';
import { TouchInputProvider } from './input/TouchInputProvider';
import { PS1Pipeline } from './rendering/PS1Pipeline';
import { DarkLakeScene } from './scenes/DarkLakeScene';
import { SnowStationScene } from './scenes/SnowStationScene';
import { SunsetBeachScene } from './scenes/SunsetBeachScene';
import { ZenGardenScene } from './scenes/ZenGardenScene';
import { PocketTapeDeckUI } from './ui/PocketTapeDeckUI';
import {
  ENDING_WHISPER,
  KEEPSAKE_BY_RELIC,
  KEEPSAKES,
  TRACKS_PER_SIDE,
  keepsakeWhisperLine,
  type KeepsakeDefinition,
} from './story/keepsakes';
import { getLockedTrackHint, getSceneGuidePages } from './story/fieldGuides';
import { SandRakingSystem } from './zen/SandRakingSystem';

class StillwaterApp {
  private readonly canvas = document.getElementById('scene-canvas') as HTMLCanvasElement;
  private readonly titleOverlay = document.getElementById('title-overlay')!;
  private readonly titleTapeCodeEl = document.getElementById('title-tape-code');
  private readonly titleDescEl = document.getElementById('title-desc');
  private readonly enterBtn = document.getElementById('enter-btn') as HTMLButtonElement;
  private readonly reticleEl = document.getElementById('reticle')!;
  private readonly vhsHudEl = document.getElementById('vhs-hud')!;
  private readonly vhsClockEl = document.getElementById('vhs-clock')!;
  private readonly vhsMetaEl = document.getElementById('vhs-meta')!;
  private readonly cornerHintsEl = document.getElementById('corner-hints')!;
  private readonly hintRodEl = document.getElementById('hint-rod')!;
  private readonly hintRainEl = document.getElementById('hint-rain')!;
  private readonly hintCamEl = document.getElementById('hint-cam');
  private readonly hintDriftEl = document.getElementById('hint-drift')!;
  private readonly hintFsEl = document.getElementById('hint-fs');
  private readonly promptBarEl = document.getElementById('prompt-bar')!;
  private readonly inspectBarEl = document.getElementById('inspect-bar')!;
  private readonly inspectNameEl = document.getElementById('inspect-name')!;
  private readonly inspectSubEl = document.getElementById('inspect-sub')!;
  private readonly inspectActionsEl = document.getElementById('inspect-actions')!;

  private readonly renderer: THREE.WebGLRenderer;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly pipeline: PS1Pipeline;
  private readonly memory: MemoryStore;
  private readonly audio: AdaptiveAudioEngine;
  private readonly spotify: SpotifyPlayerService;
  private spotifyDuckTimer: number | null = null;
  private spotifyVolumeBeforeDuck = 0.85;
  private readonly inputManager: InputManager;
  private readonly touchInput: TouchInputProvider | null;
  private readonly lakeScene: DarkLakeScene;
  private readonly zenScene: ZenGardenScene;
  private readonly beachScene: SunsetBeachScene;
  private readonly snowScene: SnowStationScene;
  private activeSceneId: SceneId = 'dark-lake';
  private payphoneIndex = 0;
  private readonly player: FirstPersonController;
  private readonly cameraDrift: AmbientCameraDrift;
  private readonly fishing: FishingSystem;
  private readonly raking: SandRakingSystem;
  private readonly stoneSkipping: StoneSkippingSystem;
  private readonly tapeDeck: PocketTapeDeckUI;

  private hasEntered = false;
  private cabinUnlockedOnce = false;
  private noteIndex = 0;
  private radioIndex = 0;
  private guidePageIndex: Record<SceneId, number> = {
    'dark-lake': 0,
    'zen-garden': 0,
    'sunset-beach': 0,
    'snow-station': 0,
  };
  private cabinTapeQueue: KeepsakeDefinition[] = [];
  private cabinTapeIndex = 0;
  private cabinTapeTimer = 0;
  private cabinTapePlaying = false;
  private dawnClockProgress = 0;
  private driftActive = false;
  private noticeText = '';
  private noticeTimer = 0;
  private lastTime = performance.now();
  private elapsed = 0;
  private readonly windowRaycaster = new THREE.Raycaster();
  private readonly centerNdc = new THREE.Vector2(0, 0);
  private frostWipeSoundAccum = 0;

  constructor() {
    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: false,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(1);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    this.camera = new THREE.PerspectiveCamera(
      66,
      window.innerWidth / Math.max(1, window.innerHeight),
      0.08,
      190
    );

    this.pipeline = new PS1Pipeline(this.renderer);
    this.memory = new MemoryStore();
    this.audio = new AdaptiveAudioEngine();
    this.spotify = new SpotifyPlayerService();

    // Swappable InputManager: Desktop now, TouchInputProvider ready to add for mobile
    this.inputManager = new InputManager();
    this.inputManager.addProvider(new DesktopInputProvider());
    // Phones/tablets (touch is the only pointer): add the touch provider + on-screen buttons.
    // Hybrid touch laptops keep pure desktop input so pointer-lock behaviour is unchanged.
    this.touchInput = isTouchOnlyDevice() ? new TouchInputProvider() : null;
    if (this.touchInput) {
      this.inputManager.addProvider(this.touchInput);
      document.body.classList.add('touch-mode');
    }
    this.inputManager.attach(this.canvas);
    this.inputManager.setSuspended(true);

    // Scene 01: The Dark Lake at Night (with hollow walkable Cabin Interior)
    this.lakeScene = new DarkLakeScene({
      onInteractSit: () => this.handleSitOnDock(),
      onInteractBucket: () => this.handleInspectBucket(),
      onInteractCabinWindow: () => this.handleListenAtCabinWindow(),
      onInteractCabinDoor: () => this.handleCabinDoor(),
      onInteractLantern: () => {
        this.audio.playUiClick();
        this.showNotice('Adjusted the dim dock lantern.');
      },
      onInteractCabinChair: (seatPos, facingYaw) => {
        const sat = this.player.toggleSit(seatPos, facingYaw);
        this.audio.playUiClick();
        if (sat) {
          this.showNotice('Sitting in the cabin armchair. Press [ESC] to free mouse for side-monitor view.');
        }
      },
      onInteractFiresideSit: (seatPos, facingYaw, facingPitch) => {
        const sat = this.player.toggleSit(seatPos, facingYaw, facingPitch);
        this.audio.playUiClick();
        if (sat) {
          this.showNotice(
            'Seated by the fireplace. [E] on the fire to stoke it · [ESC] free mouse · [H] hide HUD.'
          );
        }
      },
      onInteractFireplace: (mode, level) => {
        this.audio.setFireLevel(level);
        this.audio.playFireplaceStoke(mode);
        const notices = {
          warm: 'Lit the cabin hearth — warm crackling flames settle over the logs.',
          roaring: 'Stoked the firewood — a bright roaring fire warms the cabin.',
          embers: 'Banked the fire down to quiet, glowing late-night embers.',
          out: 'Damped the hearth down to warm ash. Press [E] anytime to light it again.',
        };
        this.showNotice(notices[mode]);
      },
      onInteractCabinRadio: () => this.handleCabinRadio(),
      onInteractCabinNote: () => this.handleCabinNote(),
      onInteractCabinLamp: (lit) => {
        this.audio.playUiClick();
        this.showNotice(lit ? 'Switched on the warm cabin table lamp.' : 'Dimmed the cabin lamp to fireplace embers.');
      },
      onReadFieldGuide: () => this.handleReadFieldGuide('dark-lake'),
      onBoardRowboat: () => {
        this.fishing.forceStow();
        this.stopCabinTapePlayback();
        const eyePos = this.lakeScene.boardRowboat();
        this.player.yaw = 0;
        this.player.pitch = -0.02;
        this.player.position.copy(eyePos);
        this.audio.playOarSplash();
        this.showNotice('The dark water is glassy and still. Hold [W] or [Click] to row toward the far-shore lantern.');
      },
      onLetMorningCome: () => {
        this.dawnClockProgress = 0;
        this.memory.completeEnding();
        this.duckMusicForMemoryCue(9.0);
        this.audio.playDawnResolution();
        this.pipeline.pulseMemoryGlitch(0.65);
        this.tapeDeck.showWhisper(ENDING_WHISPER.title, ENDING_WHISPER.line, 10500);
      },
    });
    this.lakeScene.scene.add(this.camera);

    // Scene 02: The Liminal Zen Garden (live raked sand courtyard + veranda + bamboo basin)
    this.zenScene = new ZenGardenScene({
      onInteractVerandaSit: (seatPos, facingYaw) => {
        const sat = this.player.toggleSit(seatPos, facingYaw);
        this.audio.playUiClick();
        if (sat) {
          this.showNotice('Sitting on the cedar veranda. Press [ESC] to free mouse or [C] for Drift Cam.');
        }
      },
      onInteractWindChime: () => {
        this.audio.playZenChime();
        this.showNotice('A pale bronze chime echoes softly into the mist.');
      },
      onInteractBambooFountain: () => {
        this.audio.playBambooKnock();
        this.showNotice('Water spills over mossy stone. A hollow bamboo knock lingers in the fog.');
      },
      onInteractResetSand: () => {
        this.audio.playSandRakeStroke(0.9);
        this.audio.playZenChime(0);
        this.showNotice('Smoothed the white gravel back to fresh calm waves.');
      },
      onAutoBambooKnock: () => {
        if (this.activeSceneId === 'zen-garden' && this.hasEntered) {
          this.audio.playBambooKnock();
        }
      },
      onReadSketchPad: () => {
        this.handleReadFieldGuide('zen-garden');
      },
      onLightStoneLantern: (side) => {
        const newlyLit = this.memory.lightZenLantern(side);
        if (newlyLit) {
          this.audio.playRelicMemoryCue('matchbook');
        }
        const keepsakeId = side === 'west' ? 'garden-teacup' : 'garden-chime-clapper';
        this.awardKeepsake(keepsakeId, 'zen');
      },
      onPatternSurfaced: (patternId) => {
        this.audio.playZenChime(patternId === 'waves' ? 1 : patternId === 'circle' ? 3 : 5);
        this.pipeline.pulseMemoryGlitch(0.42);
        this.showNotice('Your rake catches something buried — a small keepsake glints in the gravel.');
      },
      onCollectBuriedKeepsake: (patternId) => {
        const map = {
          waves: 'garden-sketch-waves',
          circle: 'garden-maple-leaf',
          sweep: 'garden-wristband',
        } as const;
        this.awardKeepsake(map[patternId], 'zen');
      },
      onInspectCedarGate: (bothLanternsLit) => {
        if (!bothLanternsLit && !this.memory.hasKeepsakeById('garden-route-map')) {
          this.audio.playUiClick();
          this.tapeDeck.showWhisper(
            'NORTH CEDAR GATE',
            'A folded paper is tucked beside the gate latch—too dim to make out in the fog until both stone lanterns are lit.',
            6800
          );
          return;
        }
        this.awardKeepsake('garden-route-map', 'zen');
      },
    });

    // Scene 03: The Infinite Sunset Beach (endless twilight shoreline + crashing foam waves)
    this.beachScene = new SunsetBeachScene({
      onInteractDriftwoodSit: (seatPos, facingYaw) => {
        const sat = this.player.toggleSit(seatPos, facingYaw);
        this.audio.playUiClick();
        if (sat) {
          this.showNotice('Sitting on weathered driftwood. Press [ESC] for side-monitor view or [F] to skip stones.');
        }
      },
      onUncorkBottle: () => {
        this.awardKeepsake('shore-bottle', 'cork');
      },
      onBeachcombTideFind: () => {
        const tidePoolIds = [
          'shore-sand-dollar',
          'shore-cassette-case',
          'shore-compass',
          'shore-polaroid-strip',
        ];
        const nextId = tidePoolIds.find((id) => !this.memory.hasKeepsakeById(id));
        if (nextId) {
          this.awardKeepsake(nextId, 'beach');
        } else {
          this.audio.playBeachMemoryChime();
          this.showNotice('Only smooth sea glass and wet pebbles left in the receding surf.');
        }
      },
      onSandWritingWashedAway: () => {
        if (!this.memory.hasKeepsakeById('shore-sand-words')) {
          this.awardKeepsake('shore-sand-words', 'beach');
        } else {
          this.audio.playBeachMemoryChime();
          this.showNotice('The warm sunset tide washes your letters gently out to sea.');
        }
      },
      onReadFieldGuide: () => this.handleReadFieldGuide('sunset-beach'),
    });

    // Scene 04: Midnight Snowbound Train Stop + Boardable Moving Vintage Train
    this.snowScene = new SnowStationScene({
      onInteractBenchSit: (seatPos, facingYaw) => {
        const sat = this.player.toggleSit(seatPos, facingYaw);
        this.audio.playUiClick();
        if (sat) {
          this.showNotice('Sitting on the frosted bench. Watch the snowfall or wait for the train.');
        }
      },
      onInteractTrainSeat: (seatPos, facingYaw) => {
        const sat = this.player.toggleSit(seatPos, facingYaw);
        this.audio.playUiClick();
        if (sat) {
          this.showNotice('Seated by the train window. Press [ESC] for side-monitor view or [E] at door to exit.');
        }
      },
      onPickupTicket: () => {
        this.audio.playBeachMemoryChime();
        this.pipeline.pulseMemoryGlitch(0.55);
        this.syncAtmosphereAndWorld();
        this.showNotice('Picked up the 02:14 AM one-way ticket. Step up to the open train door ([E]) when it arrives.');
      },
      onBoardTrain: (aboardPos, facingYaw) => {
        this.audio.playDoorUnlock();
        this.pipeline.pulseMemoryGlitch(0.5);
        this.player.spawn(aboardPos, facingYaw, 0, this.snowScene);
        this.refreshDriftWaypoints();
        this.syncAtmosphereAndWorld();
        this.showNotice('Aboard the midnight train. Sit by a window ([E]), wipe the frosted pane, or pull the stop cord at the door.');
      },
      onExitTrain: (platformPos, facingYaw) => {
        this.audio.playDoorCreak(true);
        this.player.spawn(platformPos, facingYaw, 0, this.snowScene);
        this.refreshDriftWaypoints();
        this.syncAtmosphereAndWorld();
        this.showNotice('Stepped back out onto the snowy Stillwater Station platform.');
      },
      onNeedTicket: () => {
        this.audio.playUiClick();
        this.showNotice('You need a Train Ticket to board — check the glowing ticket ledge inside the shelter!');
      },
      onRequestTrainStop: () => {
        this.audio.playStationBell();
        this.showNotice('Stop cord pulled — slowing through the snowy pines for Stillwater Station...');
      },
      onRingStationBell: (summoned, unlockedSecondCall) => {
        this.audio.playStationBell();
        if (unlockedSecondCall) {
          this.showNotice(
            'The brass bell rings across the snowy pines. Down at the platform edge, the payphone begins to answer...'
          );
        } else {
          this.showNotice(
            summoned
              ? 'The brass bell rings across the snowy pines. A distant headlight answers down the tracks...'
              : 'The frosted brass bell echoes softly into the snowfall.'
          );
        }
      },
      onPayphoneAutoRing: () => {
        if (this.activeSceneId === 'snow-station' && this.hasEntered) {
          this.audio.playDistantPayphoneRing();
          this.showNotice('The snowy payphone at the far end of the platform is ringing...');
        }
      },
      onAnswerPayphone: (stage) => {
        if (stage === 'first') {
          this.awardKeepsake('station-voicemail-1', 'voicemail');
          return;
        }
        if (stage === 'second') {
          this.awardKeepsake('station-voicemail-2', 'voicemail');
          if (
            this.memory.hasKeepsakeById('station-ticket-stub') &&
            this.memory.hasKeepsakeById('station-spectacles') &&
            this.memory.hasKeepsakeById('station-frosted-glass') &&
            !this.memory.hasKeepsakeById('station-final-note')
          ) {
            this.showNotice('A folded note has appeared on the north-east table aboard the midnight train.');
          }
          return;
        }
        this.audio.playPayphoneRing();
        this.pipeline.pulseMemoryGlitch(0.45);
        const lines = [
          'Cold plastic against your ear. Only snow static and the quiet click of an answering tape rewinding.',
          'Dead air on the north line—just wind humming through the frosted wires down the tracks.',
          'A faint tone, then silence. You already have every message they left on this line.',
        ];
        const line = lines[this.payphoneIndex % lines.length];
        this.payphoneIndex++;
        this.tapeDeck.showWhisper('PAYPHONE · 02:14 AM', line, 6200);
      },
      onCollectTrainKeepsake: (id) => {
        this.awardKeepsake(id, id === 'station-final-note' ? 'bell' : 'beach');
      },
      onWindowFrostCleared: () => {
        this.awardKeepsake('station-frosted-glass', 'beach');
      },
      onReadFieldGuide: () => this.handleReadFieldGuide('snow-station'),
      onTrainHorn: (distant) => {
        if (this.activeSceneId === 'snow-station' && this.hasEntered) {
          this.audio.playTrainHorn(distant);
        }
      },
      onTrainBrake: () => {
        if (this.activeSceneId === 'snow-station' && this.hasEntered) {
          this.audio.playTrainAirBrake();
        }
      },
      onTrainMotionAudio: (speedRatio, aboard) => {
        if (this.activeSceneId === 'snow-station') {
          this.audio.setTrainMotionAudio(speedRatio, aboard);
        }
      },
      onTrainNotice: (text) => {
        if (this.activeSceneId === 'snow-station' && this.hasEntered) {
          this.showNotice(text);
        }
      },
    });

    // Hands-off cinematic Ambient Camera Drift controller
    this.cameraDrift = new AmbientCameraDrift();
    this.cameraDrift.setWaypoints(this.lakeScene.getDriftWaypoints(false), 74);

    // First-person controller consuming ONLY normalized InputState
    this.player = new FirstPersonController(this.camera, (step) => {
      this.audio.playFootstep(step.surface);
      if (this.activeSceneId === 'snow-station' && step.surface === 'snow') {
        this.snowScene.leaveSnowFootprint(step.position, this.player.yaw);
      } else if (this.activeSceneId === 'sunset-beach') {
        this.beachScene.leaveSandFootprint(step.position, this.player.yaw);
      }
    });
    const spawn = this.lakeScene.getSpawnPoint();
    this.player.spawn(spawn.position, spawn.yaw, spawn.pitch, this.lakeScene);

    // Scene 01 Fishing & Memory Relic System
    this.fishing = new FishingSystem(
      this.camera,
      this.lakeScene,
      this.audio,
      this.memory,
      this.pipeline,
      {
        onRelicSurfaced: (relic, isNew) => {
          const keepsake = KEEPSAKE_BY_RELIC[relic.id];
          this.duckMusicForMemoryCue();
          this.tapeDeck.showWhisper(
            isNew ? `${relic.tag} · NEW MEMORY` : `${relic.tag} · ECHO`,
            keepsake ? keepsakeWhisperLine(keepsake) : `"${relic.whisper}"`,
            8000
          );
        },
        onNotice: (msg) => this.showNotice(msg),
      }
    );

    // Scene 02 Tactile Wooden Zen Rake System
    this.raking = new SandRakingSystem(this.camera, this.zenScene, this.audio, {});

    // Scene 03 Tactile Flat-Stone Skipping System
    this.stoneSkipping = new StoneSkippingSystem(this.camera, this.beachScene, this.audio, {
      onGoodSkip: (bounces) => {
        this.beachScene.triggerTidePullback(this.player.position.x);
        this.showNotice(
          `${bounces} clean skips — the sunset tide draws back, exposing glistening wet sand.`
        );
      },
    });

    // Pocket Tape Deck Sanctuary UI
    this.tapeDeck = new PocketTapeDeckUI(this.memory, this.audio, this.spotify, {
      onClose: () => this.closeTapeDeck(),
      onReplayKeepsake: (keepsake) => {
        this.pipeline.pulseMemoryGlitch(0.85);
        this.duckMusicForMemoryCue();
        if (keepsake.relicId) {
          this.audio.playRelicMemoryCue(keepsake.relicId);
        } else {
          this.audio.playBeachMemoryChime();
        }
        this.tapeDeck.showWhisper(keepsake.tag, keepsakeWhisperLine(keepsake), 7200);
      },
      onHintLockedTrack: (track) => {
        this.audio.playUiClick();
        const hint = getLockedTrackHint(track, Boolean(this.touchInput));
        this.tapeDeck.showWhisper(hint.title, hint.body, 8200, 'guide');
      },
    });

    // Complete returning Spotify OAuth PKCE redirect or restore saved Spotify session
    const returningFromSpotify = new URLSearchParams(window.location.search).has('code');
    this.spotify.subscribe((snap) => {
      this.audio.setExternalMusicPlaying(snap.playing);
      if (snap.playing && this.cabinTapePlaying) {
        this.stopCabinTapePlayback();
      }
      this.lakeScene.updateCabinRadioPrompt(
        this.cabinTapePlaying,
        this.memory.getFoundTrackCount(),
        snap.connected && snap.deviceReady && snap.playing
      );
    });
    void this.spotify.init().then((connected) => {
      if (connected && returningFromSpotify) {
        this.tapeDeck.selectSpotifyTab();
      }
    });

    // React to persisted Memory & Atmosphere updates
    this.dawnClockProgress = this.memory.isDawnActive() ? 1 : 0;
    this.memory.subscribe(() => this.syncAtmosphereAndWorld());
    this.syncAtmosphereAndWorld();

    // Re-populate bucket visual silhouettes for previously caught fish
    const prevFish = Math.min(4, this.memory.getFishCaught());
    for (let i = 0; i < prevFish; i++) {
      this.lakeScene.addFishToBucket?.(0x55666e);
    }

    this.bindAppEvents();
    this.handleResize();
    requestAnimationFrame(this.loop);
  }

  private bindAppEvents(): void {
    window.addEventListener('resize', this.handleResize);
    window.addEventListener('pagehide', () => {
      this.audio.dispose();
      void this.spotify.pause();
    });
    window.addEventListener('beforeunload', () => {
      this.audio.dispose();
    });
    // pagehide tears the audio graph down; if the browser restores this page from the
    // back/forward cache the world would come back silent, so reload it cleanly instead.
    window.addEventListener('pageshow', (e) => {
      if (e.persisted) window.location.reload();
    });
    this.bindTouchControls();
    document.addEventListener('fullscreenchange', () => {
      this.hintFsEl?.classList.toggle('lit', Boolean(document.fullscreenElement));
      this.handleResize();
    });

    this.enterBtn.addEventListener('click', () => {
      void this.enterWorld();
    });

    // Clicking the canvas directly when HUD is active re-captures pointer lock
    this.canvas.addEventListener('click', () => {
      if (this.hasEntered && !this.tapeDeck.isOpen() && !this.inputManager.isCaptureActive()) {
        this.titleOverlay.classList.add('hidden');
        this.inputManager.setSuspended(false);
        this.inputManager.requestCapture();
      }
    });

    this.inputManager.onCaptureChange((locked) => {
      if (!this.hasEntered) return;
      if (locked) {
        this.titleOverlay.classList.add('hidden');
        this.inputManager.setSuspended(false);
        this.reticleEl.classList.remove('hidden');
      } else if (!this.tapeDeck.isOpen()) {
        // Multi-monitor companion mode: keep the dark lake, rain, bobber & audio running live
        // with no blocking pause screen while your mouse is free on other monitors!
        this.reticleEl.classList.add('hidden');
        this.inputManager.setSuspended(false);
      }
    });
  }

  private bindTouchControls(): void {
    const touch = this.touchInput;
    if (!touch) return;
    const bindTap = (id: string, action: () => void) => {
      document.getElementById(id)?.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        action();
      });
    };
    bindTap('touch-use', () => touch.triggerInteract());
    bindTap('touch-tool', () => touch.triggerToggleRod());
    bindTap('touch-deck', () => touch.triggerToggleDeck());

    const actionBtn = document.getElementById('touch-action');
    if (actionBtn) {
      const release = (e: Event) => {
        e.preventDefault();
        touch.setPrimaryHeld(false);
        actionBtn.classList.remove('held');
      };
      actionBtn.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        // Register the hold before anything that can throw: setPointerCapture raises
        // InvalidStateError for some touch pointers, which used to abort this handler
        // so HOLD never reached the cast / rake / skip systems.
        touch.setPrimaryHeld(true);
        actionBtn.classList.add('held');
        try {
          actionBtn.setPointerCapture(e.pointerId);
        } catch {
          // Capture is only a nicety (keeps the hold if the finger slides off).
        }
      });
      actionBtn.addEventListener('pointerup', release);
      actionBtn.addEventListener('pointercancel', release);
      actionBtn.addEventListener('lostpointercapture', release);
    }
    // Long-presses must not open the browser's context menu / callout (that cancels the hold).
    document.getElementById('touch-controls')?.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('blur', () => touch.setPrimaryHeld(false));
  }

  private async enterWorld(): Promise<void> {
    await this.audio.start(this.getActiveScene().getSpatialAnchors());
    this.syncAtmosphereAndWorld();

    const firstTime = !this.hasEntered;
    this.hasEntered = true;
    this.titleOverlay.classList.add('hidden');
    this.reticleEl.classList.remove('hidden');
    this.vhsHudEl.classList.remove('hidden');
    this.cornerHintsEl.classList.remove('hidden');
    if (this.touchInput) document.getElementById('touch-controls')?.classList.remove('hidden');

    this.tapeDeck.setOpen(false);
    this.inputManager.setSuspended(false);
    this.inputManager.requestCapture();

    if (firstTime) {
      if (this.activeSceneId === 'zen-garden') {
        this.showNotice('Autumn · Zen Garden — Press [F] or click the gravel to rake calm lines.');
      } else if (this.activeSceneId === 'sunset-beach') {
        this.showNotice('Late Summer · Sunset Shore — Press [F] to ready a skipping stone, or walk the tide line.');
      } else if (this.activeSceneId === 'snow-station') {
        this.showNotice('Winter · Snow Station — Take the ticket from the shelter counter and board the midnight train.');
      } else {
        this.showNotice('Summer · Dark Lake — Walk out to the dock, press [F] to ready your rod, and cast into the fog.');
      }
    }
  }

  private getActiveScene(): LiminalScene {
    if (this.activeSceneId === 'zen-garden') return this.zenScene;
    if (this.activeSceneId === 'sunset-beach') return this.beachScene;
    if (this.activeSceneId === 'snow-station') return this.snowScene;
    return this.lakeScene;
  }

  private switchActiveScene(nextSceneId: SceneId): void {
    const prevScene = this.getActiveScene();
    prevScene.scene.remove(this.camera);

    this.fishing.forceStow();
    this.raking.setActive(false);
    this.stoneSkipping.setActive(false);
    this.stopCabinTapePlayback();
    this.noticeText = '';
    this.noticeTimer = 0;
    if (this.lakeScene.isInRowboat()) {
      this.lakeScene.exitRowboatToDock();
    }

    this.activeSceneId = nextSceneId;
    const nextScene = this.getActiveScene();
    nextScene.scene.add(this.camera);

    const spawn = nextScene.getSpawnPoint();
    this.player.spawn(spawn.position, spawn.yaw, spawn.pitch, nextScene);
    this.player.setMovementLocked(false);
    this.player.setCameraSway(0);

    this.audio.setActiveSceneProfile(nextSceneId);
    this.pipeline.pulseMemoryGlitch(0.65);

    // Refresh Ambient Camera Drift waypoints for the newly loaded scene
    this.refreshDriftWaypoints();

    if (this.hasEntered) {
      if (nextSceneId === 'zen-garden') {
        this.showNotice('Side B · Autumn — Zen Garden. Press [F] or click the gravel to rake.');
      } else if (nextSceneId === 'sunset-beach') {
        this.showNotice('Side A · Late Summer — Sunset Shore. Press [F] for a skipping stone.');
      } else if (nextSceneId === 'snow-station') {
        this.showNotice('Side B · Winter — Snowbound Station. Check the shelter for the 02:14 ticket.');
      } else {
        this.showNotice('Side A · Summer — Dark Lake. One warm light still burns in the cabin.');
      }
    }
  }

  private refreshDriftWaypoints(): void {
    if (this.activeSceneId === 'zen-garden') {
      this.cameraDrift.setWaypoints(this.zenScene.getDriftWaypoints(), 68);
    } else if (this.activeSceneId === 'sunset-beach') {
      this.cameraDrift.setWaypoints(this.beachScene.getDriftWaypoints(this.player.position.x), 76);
    } else if (this.activeSceneId === 'snow-station') {
      this.cameraDrift.setWaypoints(
        this.snowScene.getDriftWaypoints(),
        this.snowScene.isAboardTrain() ? 52 : 76
      );
    } else {
      const canEnterCabin = this.memory.hasRelic('motelKey') || this.lakeScene.isCabinDoorOpen();
      if (canEnterCabin && this.driftActive && !this.lakeScene.isCabinDoorOpen()) {
        this.lakeScene.setCabinDoorOpen(true);
        this.lakeScene.updateCabinDoorPrompt(true);
      }
      this.cameraDrift.setWaypoints(
        this.lakeScene.getDriftWaypoints(canEnterCabin),
        canEnterCabin ? 105 : 74
      );
    }
  }

  private openTapeDeck(): void {
    this.tapeDeck.setOpen(true);
    this.titleOverlay.classList.add('hidden');
    this.inputManager.setSuspended(true);
    this.inputManager.releaseCapture();
    this.audio.playUiClick();
  }

  private closeTapeDeck(): void {
    this.tapeDeck.setOpen(false);
    this.inputManager.setSuspended(false);
    this.inputManager.requestCapture();
  }

  private syncAtmosphereAndWorld(): void {
    const atmo = this.memory.getAtmosphere();
    const shift = this.memory.getWorldShift();

    // Handle Location Scene switching cleanly while keeping music uninterrupted
    if (atmo.activeScene !== this.activeSceneId) {
      this.switchActiveScene(atmo.activeScene);
    }

    this.pipeline.setResolutionPreset(atmo.resolutionPreset);
    this.lakeScene.setRainEnabled(atmo.rainEnabled);
    this.zenScene.setRainEnabled(atmo.rainEnabled);
    this.beachScene.setRainEnabled(atmo.rainEnabled);
    this.snowScene.setRainEnabled(atmo.rainEnabled);
    this.lakeScene.applyWorldShift(shift);
    this.lakeScene.syncRelicDisplay(this.memory.getDiscoveredRelics());
    this.lakeScene.updateCabinDoorPrompt(this.memory.hasRelic('motelKey'));
    const spSnap = this.spotify.getSnapshot();
    this.lakeScene.updateCabinRadioPrompt(
      this.cabinTapePlaying,
      shift.totalTracksFound,
      spSnap.connected && spSnap.deviceReady && spSnap.playing
    );
    const discoveredIds = new Set(
      KEEPSAKES.filter((k) => this.memory.hasKeepsake(k)).map((k) => k.id)
    );
    this.zenScene.syncStoryState({
      westLanternLit: this.memory.isZenLanternLit('west'),
      eastLanternLit: this.memory.isZenLanternLit('east'),
      discoveredIds,
    });
    this.snowScene.applyWorldShift(shift);
    this.snowScene.syncStoryState(discoveredIds);

    this.audio.setActiveSceneProfile(this.activeSceneId);
    this.audio.setRainEnabled(atmo.rainEnabled);
    this.audio.setTapePreset(atmo.tapePreset);
    this.audio.setLocalTapeFx(atmo.localTapeFx);
    this.audio.setMixer(atmo.mixer);
    this.audio.applyWorldShift(shift);
    this.spotify.setVolume(atmo.mixer.music);

    // Sync Ambient Camera Drift toggle
    if (atmo.cameraDrift !== this.driftActive) {
      this.driftActive = atmo.cameraDrift;
      if (this.driftActive) {
        this.refreshDriftWaypoints();
        this.cameraDrift.syncFromCamera(this.camera);
        this.inputManager.releaseCapture();
      }
    }

    document.body.classList.toggle('drift-mode', atmo.driftMode);
    if (this.activeSceneId === 'snow-station') {
      if (this.snowScene.hasTrainTicket()) {
        this.hintRodEl.textContent = 'Ticket ✓';
        this.hintRodEl.classList.remove('hidden');
        this.hintRodEl.classList.add('lit');
      } else {
        this.hintRodEl.classList.add('hidden');
        this.hintRodEl.classList.remove('lit');
      }
    } else {
      this.hintRodEl.classList.remove('hidden');
      this.hintRodEl.textContent =
        this.activeSceneId === 'zen-garden'
          ? '[F] Rake'
          : this.activeSceneId === 'sunset-beach'
            ? '[F] Stone'
            : '[F] Rod';
    }

    // Keep mobile touch buttons diegetic and context-aware per scene
    if (this.touchInput) {
      const toolBtn = document.getElementById('touch-tool');
      const actionBtn = document.getElementById('touch-action');
      if (toolBtn) {
        const isStation = this.activeSceneId === 'snow-station';
        toolBtn.classList.toggle('hidden', isStation);
        if (!isStation) {
          toolBtn.textContent =
            this.activeSceneId === 'zen-garden'
              ? 'RAKE'
              : this.activeSceneId === 'sunset-beach'
                ? 'STONE'
                : 'ROD';
        }
      }
      if (actionBtn) {
        if (this.activeSceneId === 'snow-station') {
          actionBtn.classList.toggle('hidden', !this.snowScene.isAboardTrain());
          actionBtn.textContent = 'WIPE';
        } else {
          actionBtn.classList.remove('hidden');
          actionBtn.textContent =
            this.activeSceneId === 'zen-garden'
              ? 'RAKE'
              : this.activeSceneId === 'sunset-beach'
                ? 'SKIP'
                : 'CAST';
        }
      }
    }

    this.hintRainEl.textContent = this.activeSceneId === 'snow-station' ? '[R] Blizzard' : '[R] Rain';
    this.hintRainEl.classList.toggle('lit', atmo.rainEnabled);
    this.hintCamEl?.classList.toggle('lit', atmo.cameraDrift);
    this.hintDriftEl.classList.toggle('lit', atmo.driftMode);

    const sceneTag =
      this.activeSceneId === 'zen-garden'
        ? 'SIDE B · AUTUMN · ZEN GARDEN'
        : this.activeSceneId === 'sunset-beach'
          ? 'SIDE A · LATE SUMMER · SHORE'
          : this.activeSceneId === 'snow-station'
            ? 'SIDE B · WINTER · SNOW STATION'
            : shift.dawnActive
              ? 'DAWN · DARK LAKE'
              : 'SIDE A · SUMMER · DARK LAKE';
    const rainTag = atmo.rainEnabled
      ? this.activeSceneId === 'snow-station'
        ? ' · BLIZZARD'
        : ' · RAIN'
      : '';
    const camTag = atmo.cameraDrift ? ' · DRIFT CAM' : '';
    const memTag =
      shift.totalTracksFound > 0
        ? ` · ${shift.totalTracksFound}/${KEEPSAKES.length} TRACKS`
        : '';
    this.vhsMetaEl.textContent = `${sceneTag}${rainTag}${camTag}${memTag}`;

    // Keep browser tab title & opening screen synced to the active scene (in seasonal order)
    if (this.activeSceneId === 'zen-garden') {
      document.title = 'STILLWATER TAPE — Autumn · Zen Garden';
      if (this.titleTapeCodeEl) this.titleTapeCodeEl.textContent = 'SIDE B · AUTUMN · 02:14 AM';
      if (this.titleDescEl) {
        this.titleDescEl.textContent =
          'A moonlit stone courtyard wrapped in cedar walls and fog. Rake calm lines through white gravel and listen to the bamboo fountain.';
      }
    } else if (this.activeSceneId === 'sunset-beach') {
      document.title = 'STILLWATER TAPE — Late Summer · Sunset Shore';
      if (this.titleTapeCodeEl) this.titleTapeCodeEl.textContent = 'SIDE A · LATE SUMMER · DUSK';
      if (this.titleDescEl) {
        this.titleDescEl.textContent =
          'An endless twilight shoreline where the sun never finishes setting. Walk along the foaming surf or skip flat stones into the horizon.';
      }
    } else if (this.activeSceneId === 'snow-station') {
      document.title = 'STILLWATER TAPE — Winter · Snowbound Station';
      if (this.titleTapeCodeEl) this.titleTapeCodeEl.textContent = 'SIDE B · WINTER · 02:14 AM';
      if (this.titleDescEl) {
        this.titleDescEl.textContent =
          'A quiet snow-drifted timber train stop under sodium-amber lamps. Find the ticket and ride the midnight train through the winter valley.';
      }
    } else {
      document.title = 'STILLWATER TAPE — Summer · Dark Lake';
      if (this.titleTapeCodeEl) this.titleTapeCodeEl.textContent = 'SIDE A · SUMMER · 02:14 AM';
      if (this.titleDescEl) {
        this.titleDescEl.textContent =
          'A dark lake at night. An old wooden dock. One light still burning in the cabin. Cast into the fog and see what surfaces.';
      }
    }
  }

  private handleSitOnDock(): void {
    const nowSitting = this.player.toggleSit(new THREE.Vector3(0, 0.76, -12.18), 0);
    this.audio.playUiClick();
    if (nowSitting) {
      this.showNotice('Sitting at the edge of the dock. Press [F] to fish or move to stand.');
    }
  }

  private handleInspectBucket(): void {
    const count = this.memory.getFishCaught();
    this.audio.playUiClick();
    if (count === 0) {
      this.showNotice('An old galvanized bucket half-full of black lake water. Empty for now.');
    } else {
      this.showNotice(
        `Dark water ripples gently in the bucket. ${count} nocturnal ${count === 1 ? 'catch' : 'catches'} so far.`
      );
    }
  }

  private handleListenAtCabinWindow(): void {
    this.audio.playCabinKnock();
    this.pipeline.pulseMemoryGlitch(0.45);
    const hasKey = this.memory.hasRelic('motelKey');
    const hasCassette = this.memory.hasRelic('cassette');
    const line = hasKey
      ? 'The window glass is warm. Your rusted brass key (#4) should open the front door.'
      : hasCassette
        ? 'A faint, familiar guitar melody drifts from behind the half-drawn burgundy curtains.'
        : 'Only a low tungsten hum and distant static behind the warm glass. Nobody answers.';
    this.tapeDeck.showWhisper('THE CABIN WINDOW', line, 6200);
  }

  private handleCabinDoor(): void {
    const hasKey = this.memory.hasRelic('motelKey');
    if (!hasKey) {
      this.audio.playCabinKnock();
      this.pipeline.pulseMemoryGlitch(0.35);
      this.tapeDeck.showWhisper(
        'LOCKED CABIN DOOR',
        'Locked from the inside. Keep fishing off the dock—something resting on the lakebed will open it.',
        6400,
        'guide'
      );
      return;
    }

    const nextOpen = !this.lakeScene.isCabinDoorOpen();
    this.lakeScene.setCabinDoorOpen(nextOpen);
    this.lakeScene.updateCabinDoorPrompt(true);

    if (nextOpen && !this.cabinUnlockedOnce) {
      this.cabinUnlockedOnce = true;
      this.audio.playDoorUnlock();
      this.pipeline.pulseMemoryGlitch(0.75);
      this.tapeDeck.showWhisper(
        'CABIN UNLOCKED · KEY #4',
        'The rusted brass key turns cleanly. Warm cedar air and vinyl static spill out onto the porch.',
        6800
      );
    } else {
      this.audio.playDoorCreak(nextOpen);
    }
  }

  private handleCabinRadio(): void {
    this.audio.playRadioTuneStatic();
    this.pipeline.pulseMemoryGlitch(0.38);

    const sp = this.spotify.getSnapshot();
    if (sp.connected && sp.deviceReady && sp.playing) {
      // Collaborate with Spotify: turning the vintage cabin radio dial skips to the next track!
      void this.spotify.nextTrack();
      this.showNotice('Tuned the cabin radio dial — skipping to the next Spotify track.');
      return;
    }

    // If the cabin tape playback is currently rolling, stop it and switch over to the FM radio dial
    if (this.cabinTapePlaying) {
      this.stopCabinTapePlayback();
      this.cycleCabinFmStation();
      return;
    }

    // Play the recovered Side A or Side B cassette tracks in calm sequence inside the cabin!
    const preferredSide = this.tapeDeck.getSelectedSide();
    const sideTracks = (side: 'A' | 'B') =>
      KEEPSAKES.filter((k) =>
        side === 'A' ? k.track <= TRACKS_PER_SIDE : k.track > TRACKS_PER_SIDE
      ).filter((k) => this.memory.hasKeepsake(k));

    let queue = sideTracks(preferredSide);
    let sideLabel = preferredSide;
    if (queue.length === 0) {
      const otherSide = preferredSide === 'A' ? 'B' : 'A';
      queue = sideTracks(otherSide);
      sideLabel = otherSide;
    }

    if (queue.length > 0) {
      this.cabinTapeQueue = queue;
      this.cabinTapeIndex = 0;
      this.cabinTapeTimer = 7.8;
      this.cabinTapePlaying = true;
      this.lakeScene.updateCabinRadioPrompt(true, this.memory.getFoundTrackCount(), false);
      this.showNotice(
        `Playing Side ${sideLabel} on the cabin deck (${queue.length} recovered ${queue.length === 1 ? 'track' : 'tracks'}). Press [E] again for FM.`
      );
      this.playCurrentCabinTapeTrack();
      return;
    }

    this.cycleCabinFmStation();
  }

  private cycleCabinFmStation(): void {
    const order = ['noir', 'lofiRhodes', 'liminalDrone', 'dinerJazz'] as const;
    const cur = this.memory.getAtmosphere().tapePreset;
    const next = order[(order.indexOf(cur) + 1) % order.length];
    this.memory.setTapePreset(next);

    const broadcasts = [
      '88.7 FM — Slow midnight strings through soft static.',
      '91.3 FM — Warm electric piano drifting out of the fog.',
      '94.1 FM — Open carrier hum across the dark water.',
      '102.9 FM — Late-night highway diner radio.',
    ];
    const line = broadcasts[order.indexOf(next)];
    this.radioIndex++;
    this.showNotice(`Cabin radio · ${line}`);
  }

  private playCurrentCabinTapeTrack(): void {
    const keepsake = this.cabinTapeQueue[this.cabinTapeIndex];
    if (!keepsake) {
      this.stopCabinTapePlayback();
      return;
    }
    this.pipeline.pulseMemoryGlitch(0.45);
    this.duckMusicForMemoryCue(4.5);
    if (keepsake.relicId) {
      this.audio.playRelicMemoryCue(keepsake.relicId);
    } else {
      this.audio.playBeachMemoryChime();
    }
    const num = String(keepsake.track).padStart(2, '0');
    this.tapeDeck.showWhisper(
      `CABIN TAPE · TRACK ${num} · ${keepsake.name.toUpperCase()}`,
      keepsakeWhisperLine(keepsake),
      7200
    );
  }

  private stopCabinTapePlayback(): void {
    if (!this.cabinTapePlaying) return;
    this.cabinTapePlaying = false;
    this.cabinTapeQueue = [];
    this.cabinTapeIndex = 0;
    this.cabinTapeTimer = 0;
    const sp = this.spotify.getSnapshot();
    this.lakeScene.updateCabinRadioPrompt(
      false,
      this.memory.getFoundTrackCount(),
      sp.connected && sp.deviceReady && sp.playing
    );
  }

  private handleReadFieldGuide(sceneId: SceneId): void {
    this.audio.playUiClick();
    const pages = getSceneGuidePages(sceneId, this.memory, Boolean(this.touchInput));
    if (pages.length === 0) return;
    const idx = this.guidePageIndex[sceneId] % pages.length;
    const page = pages[idx];
    this.guidePageIndex[sceneId] = (idx + 1) % pages.length;

    const useKey = this.touchInput ? '[USE]' : '[E]';
    const suffix =
      pages.length > 1 ? `  ·  (${idx + 1}/${pages.length} — ${useKey} for next note)` : '';
    this.tapeDeck.showWhisper(page.title, `${page.body}${suffix}`, 8800, 'guide');
  }

  private handleCabinNote(): void {
    this.audio.playUiClick();
    const notes = [
      'Notebook margin (July): "Left the porch lamp on so the dock can find its way back. Put whatever surfaces on the desk." Beside the date, a tiny crooked bird.',
      'Postcard from August: "We drove west until the highway ran out of pavement. Still owe you half a cherry pie."',
      'Folded receipt (October): "Kept the gravel sketch from the waiting room wall. Four slow passes when your hands won\'t stay still."',
      'Winter timetable scrap: "02:14 northbound from Stillwater. Left a ticket under the shelter lamp—bring your coat."',
    ];
    const line = notes[this.noteIndex % notes.length];
    this.noteIndex++;
    this.tapeDeck.showWhisper('DESK NOTEBOOK', line, 7600);
  }

  private rainNotice(on: boolean): string {
    switch (this.activeSceneId) {
      case 'zen-garden':
        return on ? 'Soft rain patters on the cedar roof and gravel.' : 'The rain clears into quiet courtyard mist.';
      case 'sunset-beach':
        return on ? 'A warm drizzle drifts in over the surf.' : 'The drizzle passes. The sunset glows on.';
      case 'snow-station':
        return on ? 'The snowfall thickens into a hushed blizzard.' : 'The blizzard eases back to gentle flurries.';
      default:
        return on ? 'Soft rain begins to fall across the lake.' : 'The rain clears into quiet mist.';
    }
  }

  /** On touch devices, swap keyboard/mouse hints for the on-screen button names. */
  private localizePrompt(text: string): string {
    if (!this.touchInput) return text;
    return text
      // Smoothing needs a second held button that touch doesn't have; TOOL would stow the rake.
      .replace(/\s+·\s+Hold \[Right-Click \/ Q\] Smooth flat/g, '')
      .replace(/\[(?:Click|Left-Click)(?: \(Hold\))?(?: \/ E)?\]/g, '[HOLD]')
      .replace(/\[(?:Right-Click(?: \/ Q)?|Q)\]/g, '[TOOL]')
      .replace(/\[F\]/g, '[TOOL]')
      .replace(/\[E\]/g, '[USE]')
      .replace(/\[TAB\]/g, '[DECK]');
  }

  /**
   * Keepsake memory cues play over whatever music is on. Spotify and local files
   * dip for a few seconds so the cue is heard, then come back on their own.
   */
  private duckMusicForMemoryCue(seconds = 4.5): void {
    this.audio.duckLocalMusic(seconds);
    if (!this.spotify.getSnapshot().playing) return;
    if (this.spotifyDuckTimer === null) {
      this.spotifyVolumeBeforeDuck = this.spotify.getVolume();
      this.spotify.setVolume(this.spotifyVolumeBeforeDuck * 0.35);
    } else {
      window.clearTimeout(this.spotifyDuckTimer);
    }
    this.spotifyDuckTimer = window.setTimeout(() => {
      this.spotify.setVolume(this.spotifyVolumeBeforeDuck);
      this.spotifyDuckTimer = null;
    }, seconds * 1000);
  }

  /**
   * Shared keepsake recovery helper across all four places: ducks active music gently,
   * plays an atmospheric cue, displays the keepsake whisper, and logs tape progress.
   */
  private awardKeepsake(
    id: string,
    cue: 'beach' | 'zen' | 'cork' | 'bell' | 'voicemail' = 'beach'
  ): boolean {
    const result = this.memory.discoverKeepsakeById(id);
    if (!result) return false;
    const { keepsake, isNew } = result;

    this.duckMusicForMemoryCue(4.8);
    this.pipeline.pulseMemoryGlitch(isNew ? 0.8 : 0.45);

    if (cue === 'cork') {
      this.audio.playCorkPop();
      this.audio.playBeachMemoryChime();
    } else if (cue === 'zen') {
      this.audio.playZenChime(keepsake.track);
    } else if (cue === 'bell') {
      this.audio.playStationBell();
      this.audio.playBeachMemoryChime();
    } else if (cue === 'voicemail') {
      this.audio.playPayphoneRing();
      this.audio.playBeachMemoryChime();
    } else {
      this.audio.playBeachMemoryChime();
    }

    const trackNum = String(keepsake.track).padStart(2, '0');
    this.tapeDeck.showWhisper(
      isNew ? `${keepsake.tag} · TRACK ${trackNum}` : `${keepsake.tag} · ECHO`,
      keepsakeWhisperLine(keepsake),
      8400
    );

    if (isNew) {
      if (this.memory.isTapeComplete()) {
        this.showNotice(
          `All ${KEEPSAKES.length} tracks recovered. Something waits beside the dock at Dark Lake.`
        );
      } else {
        this.showNotice(
          `Track ${trackNum} added to your tape (${this.memory.getFoundTrackCount()}/${KEEPSAKES.length}).`
        );
      }
    }
    return isNew;
  }

  private showNotice(text: string): void {
    this.noticeText = text;
    this.noticeTimer = 3.8;
  }

  private findNearestInteractable(): InteractableTarget | null {
    if (this.activeSceneId === 'dark-lake' && this.fishing.isBusy()) return null;
    const forward = this.player.getForwardDirection(new THREE.Vector3());
    let best: InteractableTarget | null = null;
    let bestScore = Infinity;

    for (const item of this.getActiveScene().getInteractables()) {
      const toItem = item.position.clone().sub(this.camera.position);
      const dist = toItem.length();
      if (dist > item.radius) continue;
      toItem.normalize();
      const align = forward.dot(toItem);
      if (align < 0.45) continue;
      const score = dist - align * 0.8;
      if (score < bestScore) {
        bestScore = score;
        best = item;
      }
    }
    return best;
  }

  private updateVhsClock(dt: number): void {
    const pad = (n: number) => String(n).padStart(2, '0');

    // After letting morning come on Dark Lake, the clock finally moves past 02:14 into sunrise!
    if (this.memory.isDawnActive()) {
      this.dawnClockProgress = Math.min(1, this.dawnClockProgress + dt * 0.12);
      const startSec = 2 * 3600 + 14 * 60;
      const dawnSec = 6 * 3600;
      const eased = this.dawnClockProgress * this.dawnClockProgress * (3 - 2 * this.dawnClockProgress);
      const curSec =
        this.dawnClockProgress < 1
          ? Math.floor(THREE.MathUtils.lerp(startSec, dawnSec, eased))
          : (dawnSec + Math.floor(this.elapsed)) % 86400;
      const h24 = Math.floor(curSec / 3600);
      const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
      const m = Math.floor((curSec % 3600) / 60);
      const s = curSec % 60;
      this.vhsClockEl.textContent = `${pad(h12)}:${pad(m)}:${pad(s)} ${h24 < 12 ? 'AM' : 'PM'}`;
      return;
    }
    this.dawnClockProgress = 0;

    // Liminal quirk: once you dredge up the Stopped Wristwatch, time freezes at 02:14 AM!
    if (this.memory.hasRelic('wristwatch')) {
      const flick = Math.floor(this.elapsed * 2) % 2 === 0 ? ':' : ' ';
      this.vhsClockEl.textContent = `02${flick}14${flick}00 AM`;
      return;
    }
    const baseSeconds = (2 * 3600 + 14 * 60 + Math.floor(this.elapsed)) % 86400;
    const h24 = Math.floor(baseSeconds / 3600);
    const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
    const m = Math.floor((baseSeconds % 3600) / 60);
    const s = baseSeconds % 60;
    // Long side-monitor sessions roll past noon/midnight, so derive AM/PM instead of hardcoding it.
    this.vhsClockEl.textContent = `${pad(h12)}:${pad(m)}:${pad(s)} ${h24 < 12 ? 'AM' : 'PM'}`;
  }

  private handleResize = (): void => {
    const w = window.innerWidth;
    const h = Math.max(1, window.innerHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.pipeline.resize(w, h);
  };

  private loop = (now: number): void => {
    requestAnimationFrame(this.loop);

    const dt = Math.min(0.05, (now - this.lastTime) / 1000);
    this.lastTime = now;
    this.elapsed += dt;

    const input = this.inputManager.poll();

    // Global hotkeys (active once player has entered)
    if (this.hasEntered) {
      if (input.toggleDeckPressed) {
        if (this.tapeDeck.isOpen()) {
          this.closeTapeDeck();
        } else {
          this.openTapeDeck();
        }
      }
      if (input.toggleRainPressed) {
        const next = !this.memory.getAtmosphere().rainEnabled;
        this.memory.setRainEnabled(next);
        this.showNotice(this.rainNotice(next));
      }
      if (input.toggleDriftPressed) {
        const next = !this.memory.getAtmosphere().driftMode;
        this.memory.setDriftMode(next);
      }
      if (input.toggleCameraDriftPressed) {
        const next = !this.memory.getAtmosphere().cameraDrift;
        this.memory.setCameraDrift(next);
        this.showNotice(
          next
            ? 'Ambient Camera Drift ON — hands-off side-monitor view ([C] to resume control).'
            : 'Returned to first-person control.'
        );
      }
      if (input.toggleFullscreenPressed) {
        if (document.fullscreenElement) {
          void document.exitFullscreen().catch(() => {});
        } else {
          void document.documentElement.requestFullscreen().catch(() => {});
        }
      }
    }

    const activeScene = this.getActiveScene();

    if (!this.hasEntered) {
      // Gentle atmospheric camera sway looking out over the active scene on title screen
      const spawn = activeScene.getSpawnPoint();
      this.player.yaw = spawn.yaw + Math.sin(this.elapsed * 0.18) * 0.09;
      this.player.pitch = spawn.pitch + Math.cos(this.elapsed * 0.14) * 0.02;
      this.camera.position.set(spawn.position.x, spawn.position.y + 1.62, spawn.position.z);
      this.camera.rotation.set(this.player.pitch, this.player.yaw, 0, 'YXZ');
    } else if (!this.inputManager.isSuspended()) {
      // If player moves WASD while Ambient Camera Drift is active, smoothly hand control back
      if (this.driftActive && (Math.abs(input.moveX) > 0.2 || Math.abs(input.moveY) > 0.2)) {
        this.memory.setCameraDrift(false);
      }

      if (this.driftActive) {
        // Hands-off cinematic side-monitor drift mode (audio dynamically crossfades indoor/outdoor!)
        this.cameraDrift.update(dt, this.elapsed, this.camera);
        if (this.activeSceneId === 'dark-lake') {
          this.audio.setIndoors(this.lakeScene.isPositionInsideCabin(this.camera.position));
        }
        this.reticleEl.classList.add('hidden');
        this.inspectBarEl.classList.add('hidden');
        if (!this.memory.getAtmosphere().driftMode) {
          this.promptBarEl.textContent =
            this.noticeTimer > 0
              ? this.noticeText
              : 'Ambient Camera Drift  ·  [C] Resume Control  ·  [H] Hide HUD';
          this.promptBarEl.classList.remove('hidden');
        } else {
          this.promptBarEl.classList.add('hidden');
        }
        if (this.noticeTimer > 0) this.noticeTimer -= dt;
      } else if (this.activeSceneId === 'dark-lake' && this.lakeScene.isInRowboat()) {
        // Calm wooden rowboat glide across Dark Lake toward the far shore
        this.inspectBarEl.classList.add('hidden');
        this.audio.setIndoors(false);
        const rowing = input.moveY > 0.2 || input.primaryHeld;
        const step = this.lakeScene.stepRowboat(dt, this.elapsed, rowing);
        this.player.rideSeat(step.seatEyePos, input, step.rollTilt);

        if (step.oarSplashed) {
          this.audio.playOarSplash();
        }
        if (step.arrivedJustNow) {
          this.showNotice('The wooden bow touches the quiet far shore.');
        }

        const nearestInteract = this.findNearestInteractable();
        this.reticleEl.classList.toggle('active', Boolean(nearestInteract));
        if (input.interactPressed) {
          if (nearestInteract) {
            nearestInteract.onInteract();
          } else {
            const ret = this.lakeScene.exitRowboatToDock();
            this.player.spawn(ret.position, ret.yaw, -0.02, this.lakeScene);
            this.audio.playOarSplash();
            this.showNotice('Stepped back onto the weathered wooden dock.');
          }
        }

        if (this.noticeTimer > 0) this.noticeTimer -= dt;
        const boatPrompt =
          this.noticeTimer > 0
            ? this.noticeText
            : nearestInteract
              ? nearestInteract.label
              : this.lakeScene.hasReachedFarShore()
                ? this.memory.isDawnActive()
                  ? '[E] Return to the wooden dock'
                  : 'Look at the glowing far-shore lantern  ·  [E] Return to dock'
                : 'Hold [W] or [Click] to row across the lake  ·  [E] Return to dock';

        if (boatPrompt && !this.memory.getAtmosphere().driftMode) {
          this.promptBarEl.textContent = this.localizePrompt(boatPrompt);
          this.promptBarEl.classList.remove('hidden');
        } else {
          this.promptBarEl.classList.add('hidden');
        }
      } else {
        // First-person exploration & scene-specific activity step
        this.player.update(dt, this.elapsed, input, activeScene);
        if (this.activeSceneId === 'dark-lake') {
          this.audio.setIndoors(Boolean(this.player.lastWalkable.insideCabin));
          this.lakeScene.setFiresideSeatAvailable(!this.player.isSitting());
        }

        const nearestInteract = this.findNearestInteractable();
        if (nearestInteract && input.interactPressed) {
          nearestInteract.onInteract();
        }

        this.reticleEl.classList.toggle('active', Boolean(nearestInteract));
        if (this.noticeTimer > 0) {
          this.noticeTimer -= dt;
        }

        if (this.activeSceneId === 'dark-lake') {
          const fishHud = this.fishing.update(dt, this.elapsed, input, this.player);
          this.hintRodEl.classList.toggle('lit', this.fishing.phase !== 'stowed');

          if (fishHud.phase === 'inspecting' && fishHud.activeCatch) {
            this.inspectBarEl.classList.remove('hidden');
            this.promptBarEl.classList.add('hidden');
            if (fishHud.activeCatch.kind === 'fish') {
              const f = fishHud.activeCatch.fish;
              this.inspectNameEl.textContent = `${f.name} · ${f.weightLabel}`;
              this.inspectSubEl.textContent = f.subtitle;
              this.inspectActionsEl.textContent = this.touchInput
                ? '[HOLD / USE] Place in bucket'
                : '[Click / E] Place in bucket   ·   [Right-Click / Q] Release into dark water';
            } else {
              const r = fishHud.activeCatch.relic;
              this.inspectNameEl.textContent = r.name;
              this.inspectSubEl.textContent = `${r.description} (${r.shiftNote})`;
              this.inspectActionsEl.textContent = this.localizePrompt('[Click / E] Keep memory in Pocket Tape Deck');
            }
          } else {
            this.inspectBarEl.classList.add('hidden');
            const mouseFreeHint =
              !this.inputManager.isCaptureActive() && !this.fishing.isBusy()
                ? 'Mouse free for other monitors  ·  Click to look around'
                : '';
            const promptText =
              this.noticeTimer > 0
                ? this.noticeText
                : nearestInteract
                  ? nearestInteract.label
                  : fishHud.statusPrompt || mouseFreeHint;

            if (promptText && !this.memory.getAtmosphere().driftMode) {
              this.promptBarEl.textContent = this.localizePrompt(promptText);
              this.promptBarEl.classList.remove('hidden');
            } else if (
              promptText &&
              (fishHud.phase === 'biting' || fishHud.phase === 'reeling' || fishHud.phase === 'casting')
            ) {
              this.promptBarEl.textContent = this.localizePrompt(promptText);
              this.promptBarEl.classList.remove('hidden');
            } else {
              this.promptBarEl.classList.add('hidden');
            }
          }
        } else if (this.activeSceneId === 'zen-garden') {
          // Scene 02: Zen Garden sand raking loop
          this.inspectBarEl.classList.add('hidden');
          const rakeHud = this.raking.update(dt, this.elapsed, input, this.player);
          this.hintRodEl.classList.toggle('lit', rakeHud.equipped);

          const mouseFreeHint = !this.inputManager.isCaptureActive()
            ? 'Mouse free for other monitors  ·  Click courtyard to look & rake'
            : '';
          const promptText =
            this.noticeTimer > 0
              ? this.noticeText
              : nearestInteract
                ? nearestInteract.label
                : rakeHud.statusPrompt || mouseFreeHint;

          if (promptText && !this.memory.getAtmosphere().driftMode) {
            this.promptBarEl.textContent = this.localizePrompt(promptText);
            this.promptBarEl.classList.remove('hidden');
          } else {
            this.promptBarEl.classList.add('hidden');
          }
        } else if (this.activeSceneId === 'sunset-beach') {
          // Scene 03: Infinite Sunset Beach stone skipping & exploration loop
          this.inspectBarEl.classList.add('hidden');
          const stoneHud = this.stoneSkipping.update(dt, this.elapsed, input, this.player);
          this.hintRodEl.classList.toggle('lit', stoneHud.equipped);

          const mouseFreeHint = !this.inputManager.isCaptureActive()
            ? 'Mouse free for other monitors  ·  Click beach to look around'
            : '';
          const promptText =
            this.noticeTimer > 0
              ? this.noticeText
              : nearestInteract
                ? nearestInteract.label
                : stoneHud.statusPrompt || mouseFreeHint;

          if (promptText && !this.memory.getAtmosphere().driftMode) {
            this.promptBarEl.textContent = this.localizePrompt(promptText);
            this.promptBarEl.classList.remove('hidden');
          } else if (promptText && stoneHud.charging) {
            this.promptBarEl.textContent = this.localizePrompt(promptText);
            this.promptBarEl.classList.remove('hidden');
          } else {
            this.promptBarEl.classList.add('hidden');
          }
        } else {
          // Scene 04: Midnight Snowbound Train Stop & Riding Train loop
          this.inspectBarEl.classList.add('hidden');

          let frostPrompt = '';
          if (this.snowScene.isAboardTrain()) {
            this.windowRaycaster.setFromCamera(this.centerNdc, this.camera);
            const hits = this.windowRaycaster.intersectObject(this.snowScene.foggedWindowMesh, false);
            if (hits.length > 0 && hits[0].distance < 3.4) {
              if (input.primaryHeld) {
                this.snowScene.wipeWindowFrost(hits[0].point);
                this.frostWipeSoundAccum += dt;
                if (this.frostWipeSoundAccum > 0.22) {
                  this.frostWipeSoundAccum = 0;
                  this.audio.playSandRakeStroke(0.2);
                }
                frostPrompt = 'Wiping a clear track through the frosted train window...';
              } else {
                frostPrompt = 'Hold [Click] Draw on the frosted train window';
              }
            }
          }

          const trainHint = frostPrompt
            ? frostPrompt
            : this.snowScene.isAboardTrain()
              ? 'Riding the midnight train  ·  [E] Window seat or Stop cord at door'
              : !this.inputManager.isCaptureActive()
                ? 'Mouse free for other monitors  ·  Click station to look around'
                : '';

          const promptText =
            this.noticeTimer > 0
              ? this.noticeText
              : nearestInteract
                ? nearestInteract.label
                : trainHint;

          if (promptText && !this.memory.getAtmosphere().driftMode) {
            this.promptBarEl.textContent = this.localizePrompt(promptText);
            this.promptBarEl.classList.remove('hidden');
          } else {
            this.promptBarEl.classList.add('hidden');
          }
        }
      }
    }

    // Step sequential cabin tape playback when rolling in Dark Lake
    if (this.cabinTapePlaying && this.activeSceneId === 'dark-lake') {
      this.cabinTapeTimer -= dt;
      if (this.cabinTapeTimer <= 0) {
        this.cabinTapeIndex += 1;
        if (this.cabinTapeIndex >= this.cabinTapeQueue.length) {
          this.stopCabinTapePlayback();
          this.audio.playUiClick();
          this.showNotice('Side finished — the cassette clicks softly to a stop.');
        } else {
          this.cabinTapeTimer = 7.8;
          this.playCurrentCabinTapeTrack();
        }
      }
    }

    // Update active world visuals, spatial audio listener, and VHS clock
    activeScene.update(dt, this.elapsed, this.camera.position);
    this.audio.updateListener(this.camera, activeScene.getSpatialAnchors());
    this.updateVhsClock(dt);

    // Render active scene through PS1 low-res + VHS faded-memory pipeline
    this.pipeline.render(activeScene.scene, this.camera, dt, this.elapsed);
  };
}

function isTouchOnlyDevice(): boolean {
  return (
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(pointer: coarse)').matches &&
    !window.matchMedia('(any-pointer: fine)').matches
  );
}

function showStartupError(): void {
  const desc = document.getElementById('title-desc');
  const btn = document.getElementById('enter-btn');
  if (desc) {
    desc.textContent =
      'This tape needs WebGL to play. Try a recent desktop Chrome, Firefox, Edge or Safari with hardware acceleration turned on.';
  }
  btn?.classList.add('hidden');
}

try {
  new StillwaterApp();
} catch (err) {
  console.error('[Stillwater Tape] failed to start', err);
  showStartupError();
}

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    void navigator.serviceWorker.register('/sw.js').catch(() => {});
  });
}
