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
  createDistantMountainRing,
  createGroundLightPool,
  createLightHalo,
  createVolumetricCone,
} from '../rendering/AtmosphereProps';
import { applyPS1VertexSnap } from '../rendering/PS1Material';
import { createProceduralTextures, type TextureBundle } from '../rendering/ProceduralTextures';

const WINTER_SKY_VERTEX = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const WINTER_SKY_FRAGMENT = /* glsl */ `
precision highp float;
uniform vec3 uFogColor;
varying vec3 vDir;

void main() {
  vec3 d = normalize(vDir);
  float h = clamp(d.y, 0.0, 1.0);
  // Overcast snowy midnight sky: slightly luminous blue-slate snow-cloud bounce near horizon
  vec3 horizon = uFogColor * 1.25;
  vec3 zenith = vec3(0.012, 0.018, 0.036);
  vec3 sky = mix(horizon, zenith, pow(h, 0.6));

  // Faint veiled winter moon behind snow clouds
  vec3 moonDir = normalize(vec3(-0.32, 0.36, -0.87));
  float mDot = max(dot(d, moonDir), 0.0);
  sky += vec3(0.42, 0.52, 0.72) * (pow(mDot, 12.0) * 0.06 + pow(mDot, 90.0) * 0.08);

  gl_FragColor = vec4(sky, 1.0);
}
`;

export type TrainCycleState =
  | 'away'
  | 'approaching'
  | 'stopped'
  | 'departing'
  | 'riding_departing'
  | 'riding_cruising'
  | 'riding_returning';

export interface SnowStationCallbacks {
  onInteractBenchSit: (seatPos: THREE.Vector3, facingYaw: number) => void;
  onInteractTrainSeat: (seatPos: THREE.Vector3, facingYaw: number) => void;
  onPickupTicket: () => void;
  onBoardTrain: (aboardPos: THREE.Vector3, facingYaw: number) => void;
  onExitTrain: (platformPos: THREE.Vector3, facingYaw: number) => void;
  onNeedTicket: () => void;
  onRequestTrainStop: () => void;
  onRingStationBell: (summoned: boolean, unlockedSecondCall: boolean) => void;
  onPayphoneAutoRing: () => void;
  onAnswerPayphone: (stage: 'first' | 'second' | 'ambient') => void;
  onCollectTrainKeepsake: (id: 'station-ticket-stub' | 'station-spectacles' | 'station-final-note') => void;
  onWindowFrostCleared: () => void;
  onReadFieldGuide: () => void;
  onTrainHorn: (distant: boolean) => void;
  onTrainBrake: () => void;
  onTrainMotionAudio: (speedRatio: number, aboard: boolean) => void;
  onTrainNotice: (text: string) => void;
}

interface SceneryProp {
  obj: THREE.Object3D;
  baseX: number;
  side: 'north' | 'south';
  /** 1.0 for trackside props; lower values create slow-gliding distant valley parallax. */
  parallax?: number;
  /** Optional exterior light signature that gently sweeps across the coach interior as it passes. */
  sweepColor?: number;
}

/**
 * Scene 04: The Midnight Snowbound Train Stop
 * Features a snow-drifted timber platform under flickering sodium-amber lamps,
 * crunchy snow footprints, frosted bench, snowy payphone, collectible Train Ticket,
 * brass signal bell, and a live 3-car vintage PS1 passenger train that comes and goes.
 * Board with your ticket to ride inside the warm swaying velvet coach while an endless
 * snowy pine wilderness scrolls past both windows—and pull the stop cord whenever you want to exit!
 */
export class SnowStationScene implements LiminalScene {
  public readonly id = 'snow-station';
  public readonly title = '04 · SNOWBOUND STATION';
  public readonly scene: THREE.Scene;

  private readonly textures: TextureBundle;
  private readonly callbacks: SnowStationCallbacks;
  private readonly fog: THREE.FogExp2;

  // World root groups for seamless Platform vs. Riding Train transition
  private readonly stationGroup = new THREE.Group();
  private readonly trainGroup = new THREE.Group();
  private readonly ridingSceneryGroup = new THREE.Group();
  private readonly footprintGroup = new THREE.Group();

  // Dynamic train & station elements
  private readonly trainDoorMesh: THREE.Mesh;
  private readonly trainLamps: THREE.PointLight[] = [];
  private readonly stationLampLights: THREE.PointLight[] = [];
  private readonly crossingLights: THREE.MeshBasicMaterial[] = [];
  private readonly ticketMesh: THREE.Mesh;
  private readonly payphoneBoothLight: THREE.PointLight;
  private readonly payphoneGlowMat: THREE.MeshBasicMaterial;
  private readonly payphoneHalo: THREE.Sprite;
  private readonly lampHalos: THREE.Sprite[] = [];
  private readonly locoSteam: { mesh: THREE.Mesh; life: number; maxLife: number }[] = [];
  private readonly trainStubMesh: THREE.Group;
  private readonly trainSpectaclesMesh: THREE.Group;
  private readonly trainFinalNoteMesh: THREE.Group;
  private readonly zenEchoLanterns: THREE.Group[] = [];
  private readonly ridingProps: SceneryProp[] = [];
  private tunnelProp: THREE.Object3D | null = null;
  private passingWindowLight: THREE.PointLight | null = null;

  // Interactive frosted train window pane (wipe clear tracks while riding!)
  public readonly foggedWindowMesh: THREE.Mesh;
  private readonly frostCanvas: HTMLCanvasElement;
  private readonly frostCtx: CanvasRenderingContext2D;
  private readonly frostTexture: THREE.CanvasTexture;
  private frostClearedSteps = 0;
  private frostAwardedThisRide = false;
  private frostRefogTimer = 0;

  // Story progression flags (synced from MemoryStore)
  private hasVoicemail1 = false;
  private hasVoicemail2 = false;
  private hasTicketStub = false;
  private hasSpectacles = false;
  private hasFrostedGlass = false;
  private hasFinalNote = false;
  private bellRung = false;
  private rodeTrainOnce = false;
  private payphoneRingTimer = 9.0;
  private payphoneRingPulse = 0;

  // Persistent fresh snow bootprints ring buffer
  private readonly footprints: THREE.Mesh[] = [];
  private footprintCursor = 0;
  private footprintLeftToggle = false;

  // Falling snow particles (gentle snowfall by default; [R] boosts into heavy blizzard!)
  private readonly snowLines: THREE.LineSegments;
  private readonly snowMaterial: THREE.LineBasicMaterial;
  private readonly snowPositions: Float32Array;
  private readonly snowFlakes: { x: number; y: number; z: number; vy: number; phase: number }[] = [];
  private blizzardTarget = 0;
  private blizzardCurrent = 0;

  // Train state machine
  private trainState: TrainCycleState = 'approaching';
  private stateTimer = 0;
  private trainWorldX = -72; // Starts approaching shortly after entering so player sees it arrive!
  private trainSpeed = 0;    // Current speed in m/s (0..18)
  private doorOpenRatio = 0; // 0 closed -> 1 open
  private hornPlayedForCycle = false;
  private brakePlayedForCycle = false;

  // Player progression & state in Scene 04
  private hasTicket = false;
  private aboardTrain = false;

  // Contextual interactables
  private readonly interactables: InteractableTarget[] = [];
  private readonly ticketInteractable: InteractableTarget;
  private readonly boardInteractable: InteractableTarget;
  private readonly coachDoorInteractable: InteractableTarget;
  private readonly trainStubInteractable: InteractableTarget;
  private readonly trainSpectaclesInteractable: InteractableTarget;
  private readonly trainFinalNoteInteractable: InteractableTarget;

  private readonly spatialAnchors: SpatialAnchors = {
    lake: new THREE.Vector3(0, 1.2, -4.2),
    cabin: new THREE.Vector3(0, 2.0, 1.8),
    pines: new THREE.Vector3(0, 4.5, -12),
  };

  constructor(callbacks: SnowStationCallbacks) {
    this.callbacks = callbacks;
    this.scene = new THREE.Scene();

    // Cold deep blue-slate snowy midnight mist
    const fogColor = new THREE.Color(0x162232);
    this.scene.background = fogColor;
    this.fog = new THREE.FogExp2(fogColor.getHex(), 0.029);
    this.scene.fog = this.fog;

    this.textures = createProceduralTextures();

    // 1. Crisp snowy moonlit fill lighting
    const hemi = new THREE.HemisphereLight(0x7d9cc4, 0x263140, 0.72);
    this.scene.add(hemi);

    const moonLight = new THREE.DirectionalLight(0xa8c2e8, 0.42);
    moonLight.position.set(-14, 24, -18);
    this.scene.add(moonLight);

    // 2. Overcast snow-cloud sky dome
    const skyMat = new THREE.ShaderMaterial({
      vertexShader: WINTER_SKY_VERTEX,
      fragmentShader: WINTER_SKY_FRAGMENT,
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        uFogColor: { value: fogColor.clone() },
      },
    });
    this.scene.add(new THREE.Mesh(new THREE.SphereGeometry(150, 18, 12), skyMat));

    // 3. Endless snow-blanketed ground, frosted steel railroad tracks & distant winter mountains
    this.scene.add(createDistantMountainRing(115, 24, 0x1b293b, 2.7));
    this.buildSnowGroundAndTracks();

    // 4. Snowbound timber station platform, waiting shelter, lamps, payphone, bell & ticket
    const stationRefs = this.buildStationPlatform();
    this.ticketMesh = stationRefs.ticketMesh;
    this.payphoneBoothLight = stationRefs.payphoneBoothLight;
    this.payphoneGlowMat = stationRefs.payphoneGlowMat;
    this.payphoneHalo = stationRefs.payphoneHalo;
    this.stationGroup.add(this.footprintGroup);
    this.scene.add(this.stationGroup);

    // 5. Build 3-car vintage PS1 passenger train with hollow walkable center coach + frosted window
    this.frostCanvas = document.createElement('canvas');
    this.frostCanvas.width = 256;
    this.frostCanvas.height = 128;
    this.frostCtx = this.frostCanvas.getContext('2d')!;
    this.frostTexture = new THREE.CanvasTexture(this.frostCanvas);
    this.frostTexture.magFilter = THREE.NearestFilter;
    this.frostTexture.minFilter = THREE.NearestFilter;
    this.fillWindowFrost(1.0);

    const trainRefs = this.buildVintageTrain();
    this.trainDoorMesh = trainRefs.doorMesh;
    this.foggedWindowMesh = trainRefs.foggedWindowMesh;
    this.trainStubMesh = trainRefs.stubMesh;
    this.trainSpectaclesMesh = trainRefs.spectaclesMesh;
    this.trainFinalNoteMesh = trainRefs.finalNoteMesh;
    this.trainGroup.position.set(this.trainWorldX, 0, -4.2);
    this.scene.add(this.trainGroup);

    // 6. Infinite scrolling snowy pine wilderness + telegraph poles + crossing signals (for riding!)
    this.buildRidingScenery();
    this.ridingSceneryGroup.visible = false;
    this.scene.add(this.ridingSceneryGroup);

    // 7. Soft falling snowflakes (always gently snowing; [R] turns up heavy winter blizzard!)
    const flakeCount = 720;
    this.snowPositions = new Float32Array(flakeCount * 6);
    for (let i = 0; i < flakeCount; i++) {
      this.snowFlakes.push({
        x: (Math.random() - 0.5) * 34,
        y: Math.random() * 14,
        z: (Math.random() - 0.5) * 30,
        vy: 1.3 + Math.random() * 1.4,
        phase: Math.random() * Math.PI * 2,
      });
    }
    const snowGeo = new THREE.BufferGeometry();
    snowGeo.setAttribute('position', new THREE.BufferAttribute(this.snowPositions, 3));
    this.snowMaterial = new THREE.LineBasicMaterial({
      color: 0xd8e5f5,
      transparent: true,
      opacity: 0.68,
      depthWrite: false,
    });
    this.snowLines = new THREE.LineSegments(snowGeo, this.snowMaterial);
    this.snowLines.frustumCulled = false;
    this.scene.add(this.snowLines);

    // 8. Build interactables (platform + train boarding + train interior)
    this.ticketInteractable = {
      id: 'snow-ticket',
      label: '[E] Pick up frosted Train Ticket',
      sublabel: 'Stillwater Line · 02:14 AM · One Way',
      position: new THREE.Vector3(1.8, 1.45, 1.55),
      radius: 2.3,
      onInteract: () => {
        if (this.hasTicket) return;
        this.hasTicket = true;
        this.ticketMesh.visible = false;
        this.ticketInteractable.radius = 0; // Hide prompt once collected
        this.updateBoardPrompt();
        callbacks.onPickupTicket();
      },
    };

    this.boardInteractable = {
      id: 'snow-board-train',
      label: '[E] Board midnight train (Need Ticket)',
      sublabel: 'Vintage passenger coach',
      position: new THREE.Vector3(0, 1.55, -2.35),
      radius: 0, // Active only when train is stopped at platform and player is outside
      onInteract: () => this.tryBoardTrain(),
    };

    this.coachDoorInteractable = {
      id: 'snow-coach-door',
      label: '[E] Pull stop cord — Return to Stillwater Station',
      sublabel: 'Passenger coach exit',
      position: new THREE.Vector3(0, 1.65, -2.9),
      radius: 0, // Active only when player is aboard the train
      onInteract: () => this.handleCoachDoorInteract(),
    };

    this.trainStubInteractable = {
      id: 'train-keepsake-stub',
      label: '[E] Pick up punched ticket stub',
      sublabel: 'Resting beside the south-east window lamp',
      position: new THREE.Vector3(4.06, 1.44, -3.32),
      radius: 0,
      onInteract: () => {
        if (!this.aboardTrain || this.hasTicketStub) return;
        this.hasTicketStub = true;
        this.refreshTrainKeepsakeInteractables();
        callbacks.onCollectTrainKeepsake('station-ticket-stub');
      },
    };

    this.trainSpectaclesInteractable = {
      id: 'train-keepsake-spectacles',
      label: '[E] Pick up folded spectacles',
      sublabel: 'Left neatly beside the north-west window lamp',
      position: new THREE.Vector3(-4.06, 1.44, -5.08),
      radius: 0,
      onInteract: () => {
        if (!this.aboardTrain || this.hasSpectacles) return;
        this.hasSpectacles = true;
        this.refreshTrainKeepsakeInteractables();
        callbacks.onCollectTrainKeepsake('station-spectacles');
      },
    };

    this.trainFinalNoteInteractable = {
      id: 'train-keepsake-final',
      label: '[E] Read folded note on the train table',
      sublabel: 'Warm paper waiting beside the amber lamp',
      position: new THREE.Vector3(4.06, 1.44, -5.08),
      radius: 0,
      onInteract: () => {
        if (!this.aboardTrain) return;
        this.hasFinalNote = true;
        this.refreshTrainKeepsakeInteractables();
        callbacks.onCollectTrainKeepsake('station-final-note');
      },
    };

    this.interactables.push(
      this.ticketInteractable,
      this.boardInteractable,
      this.coachDoorInteractable,
      this.trainStubInteractable,
      this.trainSpectaclesInteractable,
      this.trainFinalNoteInteractable,
      {
        id: 'snow-bench',
        label: '[E] Sit on frosted station bench',
        sublabel: 'Wait for the midnight train in the snowfall',
        position: new THREE.Vector3(-1.85, 1.15, 1.45),
        radius: 2.1,
        onInteract: () => {
          callbacks.onInteractBenchSit(new THREE.Vector3(-1.85, 0.72, 1.38), 0);
        },
      },
      {
        id: 'snow-field-guide',
        label: '[E] Read station notice board',
        sublabel: 'Pinned timetables & winter notes inside the shelter',
        position: new THREE.Vector3(0.0, 1.85, 2.15),
        radius: 2.6,
        onInteract: () => callbacks.onReadFieldGuide(),
      },
      {
        id: 'snow-bell',
        label: '[E] Ring brass station bell',
        sublabel: 'Signal the midnight train down the line',
        position: new THREE.Vector3(3.6, 1.65, -1.45),
        radius: 2.2,
        onInteract: () => {
          const summoned = this.trainState === 'away';
          if (summoned) {
            this.startTrainApproach();
          }
          const newlyUnlockedCall = !this.bellRung && this.hasVoicemail1 && !this.hasVoicemail2;
          this.bellRung = true;
          if (newlyUnlockedCall) {
            this.payphoneRingTimer = 2.8;
          }
          callbacks.onRingStationBell(summoned, newlyUnlockedCall);
        },
      },
      {
        id: 'snow-payphone',
        label: '[E] Answer snowy payphone',
        sublabel: 'Frost-rimmed booth at the edge of the platform',
        position: new THREE.Vector3(-7.4, 1.65, 1.45),
        radius: 2.2,
        onInteract: () => {
          this.payphoneRingPulse = 0;
          if (!this.hasVoicemail1) {
            this.hasVoicemail1 = true;
            callbacks.onAnswerPayphone('first');
          } else if (!this.hasVoicemail2 && (this.bellRung || this.rodeTrainOnce)) {
            this.hasVoicemail2 = true;
            callbacks.onAnswerPayphone('second');
          } else {
            callbacks.onAnswerPayphone('ambient');
          }
        },
      },
      {
        id: 'train-seat-north',
        label: '[E] Sit by north train window',
        sublabel: 'Watch snow-laden pines rush past in the dark',
        position: new THREE.Vector3(2.4, 1.25, -4.95),
        radius: 2.0,
        onInteract: () => {
          if (!this.aboardTrain) return;
          callbacks.onInteractTrainSeat(new THREE.Vector3(2.4, 0.92, -4.85), 0);
        },
      },
      {
        id: 'train-seat-south',
        label: '[E] Sit by south train window',
        sublabel: 'Plush burgundy velvet window booth',
        position: new THREE.Vector3(-2.4, 1.25, -3.45),
        radius: 2.0,
        onInteract: () => {
          if (!this.aboardTrain) return;
          callbacks.onInteractTrainSeat(new THREE.Vector3(-2.4, 0.92, -3.55), Math.PI);
        },
      }
    );
  }

  public isAboardTrain(): boolean {
    return this.aboardTrain;
  }

  public hasTrainTicket(): boolean {
    return this.hasTicket;
  }

  public getTrainStatusLabel(): string {
    if (this.aboardTrain) {
      if (this.trainState === 'riding_returning') return 'ARRIVING AT STATION';
      if (this.trainState === 'stopped') return 'STOPPED AT PLATFORM';
      return 'RIDING MIDNIGHT TRAIN';
    }
    if (this.trainState === 'approaching') return 'TRAIN APPROACHING';
    if (this.trainState === 'stopped') return 'TRAIN AT PLATFORM';
    return 'SNOWFALL';
  }

  public getSpawnPoint(): { position: THREE.Vector3; yaw: number; pitch: number } {
    // Spawn on the snow-drifted approach facing the east timber steps, glowing shelter & frosted tracks
    return {
      position: new THREE.Vector3(4.9, 0.06, 5.4),
      yaw: 0.24,
      pitch: 0.02,
    };
  }

  public getWaterLevel(): number {
    return -10;
  }

  public isPointOverWater(): boolean {
    return false;
  }

  public spawnWaterRipple(): void {
    // No water surface
  }

  public getSpatialAnchors(): SpatialAnchors {
    return this.spatialAnchors;
  }

  public getInteractables(): InteractableTarget[] {
    return this.interactables;
  }

  public setRainEnabled(enabled: boolean): void {
    // In Scene 04, [R] intensifies gentle midnight snowfall into a heavy wind-swept blizzard!
    this.blizzardTarget = enabled ? 1 : 0;
  }

  public applyWorldShift(shift: WorldShiftState): void {
    // Cross-scene echo: lighting stone Toro lanterns in the Zen Garden causes warm amber lanterns
    // to glow among the dark snowy pines outside the midnight train windows!
    for (let i = 0; i < this.zenEchoLanterns.length; i++) {
      this.zenEchoLanterns[i].visible = shift.litZenLanternCount > i;
    }
  }

  public syncStoryState(discoveredIds: ReadonlySet<string>): void {
    this.hasVoicemail1 = discoveredIds.has('station-voicemail-1');
    this.hasVoicemail2 = discoveredIds.has('station-voicemail-2');
    this.hasTicketStub = discoveredIds.has('station-ticket-stub');
    this.hasSpectacles = discoveredIds.has('station-spectacles');
    this.hasFrostedGlass = discoveredIds.has('station-frosted-glass');
    this.hasFinalNote = discoveredIds.has('station-final-note');
    this.refreshTrainKeepsakeInteractables();
  }

  private isFinalNoteReady(): boolean {
    return (
      !this.hasFinalNote &&
      this.hasVoicemail1 &&
      this.hasVoicemail2 &&
      this.hasTicketStub &&
      this.hasSpectacles &&
      this.hasFrostedGlass
    );
  }

  private refreshTrainKeepsakeInteractables(): void {
    const showStub = !this.hasTicketStub;
    const showSpec = !this.hasSpectacles;
    const showFinal = this.isFinalNoteReady();

    this.trainStubMesh.visible = showStub;
    this.trainSpectaclesMesh.visible = showSpec;
    this.trainFinalNoteMesh.visible = showFinal;

    this.trainStubInteractable.radius = this.aboardTrain && showStub ? 2.4 : 0;
    this.trainSpectaclesInteractable.radius = this.aboardTrain && showSpec ? 2.4 : 0;
    this.trainFinalNoteInteractable.radius = this.aboardTrain && showFinal ? 2.6 : 0;
  }

  /**
   * Wipes a clear warm finger track through the condensation on the north coach window.
   */
  public wipeWindowFrost(worldHit: THREE.Vector3): void {
    if (!this.aboardTrain) return;
    const local = this.foggedWindowMesh.worldToLocal(worldHit.clone());
    const w = 1.68;
    const h = 1.12;
    const u = (local.x / w + 0.5) * this.frostCanvas.width;
    const v = (0.5 - local.y / h) * this.frostCanvas.height;

    const ctx = this.frostCtx;
    ctx.save();
    ctx.globalCompositeOperation = 'destination-out';
    const grad = ctx.createRadialGradient(u, v, 3, u, v, 15);
    grad.addColorStop(0, 'rgba(0, 0, 0, 0.92)');
    grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(u, v, 15, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    this.frostTexture.needsUpdate = true;
    this.frostClearedSteps += 1;

    if (!this.frostAwardedThisRide && this.frostClearedSteps >= 16) {
      this.frostAwardedThisRide = true;
      this.hasFrostedGlass = true;
      this.refreshTrainKeepsakeInteractables();
      this.callbacks.onWindowFrostCleared();
    }
  }

  private fillWindowFrost(alpha: number): void {
    const ctx = this.frostCtx;
    ctx.save();
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = `rgba(196, 218, 240, ${alpha * 0.72})`;
    ctx.fillRect(0, 0, this.frostCanvas.width, this.frostCanvas.height);
    // Subtle crystalline frost border stipple
    ctx.fillStyle = `rgba(225, 238, 250, ${alpha * 0.25})`;
    for (let i = 0; i < 42; i++) {
      const fx = ((i * 53) % 248) + 4;
      const fy = ((i * 37) % 120) + 4;
      ctx.fillRect(fx, fy, 4, 2);
    }
    ctx.restore();
    this.frostTexture.needsUpdate = true;
  }

  /**
   * Stamps a crisp dark-indigo bootprint pair into the fresh snow behind the player.
   */
  public leaveSnowFootprint(pos: THREE.Vector3, yaw: number): void {
    if (this.aboardTrain) return;
    this.footprintLeftToggle = !this.footprintLeftToggle;
    const sideOffset = this.footprintLeftToggle ? -0.15 : 0.15;
    const fx = pos.x + Math.cos(yaw) * sideOffset;
    const fz = pos.z - Math.sin(yaw) * sideOffset;
    const fy = pos.y + 0.015;

    let print = this.footprints[this.footprintCursor];
    if (!print) {
      const geo = new THREE.PlaneGeometry(0.14, 0.3);
      geo.rotateX(-Math.PI / 2);
      const mat = new THREE.MeshBasicMaterial({
        color: 0x3a4d66,
        transparent: true,
        opacity: 0.55,
        depthWrite: false,
      });
      print = new THREE.Mesh(geo, mat);
      this.footprints[this.footprintCursor] = print;
      this.footprintGroup.add(print);
    }
    print.position.set(fx, fy, fz);
    print.rotation.y = yaw;
    this.footprintCursor = (this.footprintCursor + 1) % 64;
  }

  public getDriftWaypoints(): DriftWaypoint[] {
    if (this.aboardTrain) {
      // Cozy slow gliding window/aisle tour inside the warm moving midnight train!
      return [
        { position: new THREE.Vector3(-4.2, 2.0, -4.2), lookAt: new THREE.Vector3(2.8, 1.8, -5.8) },
        { position: new THREE.Vector3(1.5, 1.95, -4.3), lookAt: new THREE.Vector3(4.5, 1.9, -12.0) },
        { position: new THREE.Vector3(4.4, 2.0, -4.1), lookAt: new THREE.Vector3(-2.5, 1.75, -3.0) },
        { position: new THREE.Vector3(-1.4, 1.95, -4.0), lookAt: new THREE.Vector3(-5.0, 1.8, 6.0) },
      ];
    }

    return [
      { position: new THREE.Vector3(-5.8, 2.2, 4.6), lookAt: new THREE.Vector3(1.0, 1.6, -3.5) },
      { position: new THREE.Vector3(5.6, 2.3, 2.8), lookAt: new THREE.Vector3(-1.5, 1.5, -4.2) },
      { position: new THREE.Vector3(7.4, 2.1, -1.2), lookAt: new THREE.Vector3(-4.0, 1.6, -4.2) },
      { position: new THREE.Vector3(-6.8, 2.0, -1.4), lookAt: new THREE.Vector3(2.5, 1.7, 0.8) },
      { position: new THREE.Vector3(0.2, 2.4, 7.2), lookAt: new THREE.Vector3(0.0, 1.8, -2.5) },
    ];
  }

  public constrainPosition(desired: THREE.Vector3): WalkableResult {
    if (this.aboardTrain) {
      // Walk freely up and down the warm vintage passenger coach aisle & booths
      const x = Math.max(-5.8, Math.min(5.8, desired.x));
      const z = Math.max(-4.95, Math.min(-3.45, desired.z));
      return {
        position: new THREE.Vector3(x, 0.76, z),
        surface: 'wood',
        onDock: false,
        nearWater: false,
        insideCabin: true,
        elevation: 0.76,
      };
    }

    // Platform + snowy pine approach yard (keep safely back from live steel tracks at z = -4.2!)
    let x = Math.max(-9.2, Math.min(9.2, desired.x));
    let z = Math.max(-2.05, Math.min(8.6, desired.z));

    // Solid architectural collision: waiting shelter back & side walls + snowy payphone booth
    const resolveBox = (minX: number, maxX: number, minZ: number, maxZ: number) => {
      if (x > minX && x < maxX && z > minZ && z < maxZ) {
        const dLeft = x - minX;
        const dRight = maxX - x;
        const dBack = z - minZ;
        const dFront = maxZ - z;
        const minPen = Math.min(dLeft, dRight, dBack, dFront);
        if (minPen === dLeft) x = minX;
        else if (minPen === dRight) x = maxX;
        else if (minPen === dBack) z = minZ;
        else z = maxZ;
      }
    };

    for (let pass = 0; pass < 2; pass++) {
      // Shelter back wall (prevents walking through the back of the station!)
      resolveBox(-3.46, 3.46, 2.06, 2.78);
      // Shelter west & east timber side walls
      resolveBox(-3.46, -2.76, 0.16, 2.15);
      resolveBox(2.76, 3.46, 0.16, 2.15);
      // Snowy payphone booth enclosure
      resolveBox(-8.1, -6.7, 0.76, 2.14);
    }

    let surface: SurfaceType = 'snow';
    let elevation = 0.06;

    if (z <= 2.45) {
      // Snow-dusted timber station platform
      surface = Math.abs(x) < 4.2 && z > 0.2 ? 'wood' : 'snow';
      elevation = 0.62;
    } else if (z < 3.55 && ((x >= 3.45 && x <= 6.85) || (x <= -3.45 && x >= -6.45))) {
      // Wide snow-banked wooden stairs flanking the shelter up onto the open platform
      surface = 'wood';
      const t = (z - 2.45) / 1.1;
      elevation = THREE.MathUtils.lerp(0.62, 0.06, t);
    } else if (z < 3.45) {
      // Gently sloped snowdrift bank along the far platform edge
      surface = 'snow';
      const t = (z - 2.45) / 1.0;
      elevation = THREE.MathUtils.lerp(0.62, 0.06, t);
    }

    return {
      position: new THREE.Vector3(x, elevation, z),
      surface,
      onDock: false,
      nearWater: false,
      insideCabin: false,
      elevation,
    };
  }

  public update(dt: number, elapsed: number, playerPos: THREE.Vector3): void {
    this.blizzardCurrent += (this.blizzardTarget - this.blizzardCurrent) * Math.min(1, dt * 1.2);

    // 1. Flicker sodium-amber station streetlamps & warm train interior globes
    for (let i = 0; i < this.stationLampLights.length; i++) {
      const flick = 0.91 + Math.sin(elapsed * 3.8 + i * 2.2) * 0.05 + Math.cos(elapsed * 14.5 + i) * 0.025;
      this.stationLampLights[i].intensity = 5.2 * flick;
      if (this.lampHalos[i]) {
        this.lampHalos[i].material.opacity = 0.52 * flick;
      }
    }
    for (let i = 0; i < this.trainLamps.length; i++) {
      const f = 0.94 + Math.sin(elapsed * 2.4 + i) * 0.04;
      this.trainLamps[i].intensity = 4.2 * f;
    }

    // Flash red/amber railroad crossing beacons along the endless snowy riding wilderness
    const flashA = Math.sin(elapsed * 5.0) > 0;
    for (let i = 0; i < this.crossingLights.length; i++) {
      const lit = i % 2 === 0 ? flashA : !flashA;
      this.crossingLights[i].color.setHex(lit ? 0xff4528 : 0x3b120c);
    }

    // Gentle glint hover on collectible frosted train ticket & aboard train keepsakes
    if (this.ticketMesh.visible) {
      this.ticketMesh.rotation.y = elapsed * 0.9;
      this.ticketMesh.position.y = 1.38 + Math.sin(elapsed * 2.5) * 0.02;
    }
    if (this.trainStubMesh.visible) {
      this.trainStubMesh.rotation.y = elapsed * 0.85;
      this.trainStubMesh.position.y = 1.43 + Math.sin(elapsed * 2.4) * 0.014;
    }
    if (this.trainSpectaclesMesh.visible) {
      this.trainSpectaclesMesh.rotation.y = elapsed * 0.7 + 1.0;
      this.trainSpectaclesMesh.position.y = 1.43 + Math.sin(elapsed * 2.1 + 0.8) * 0.012;
    }
    if (this.trainFinalNoteMesh.visible) {
      this.trainFinalNoteMesh.position.y = 1.43 + Math.sin(elapsed * 2.4) * 0.016;
    }

    // Quiet-moment payphone ringing when an undiscovered voicemail is waiting on the platform
    const hasPendingCall = !this.hasVoicemail1 || (!this.hasVoicemail2 && (this.bellRung || this.rodeTrainOnce));
    if (!this.aboardTrain && hasPendingCall) {
      this.payphoneRingTimer -= dt;
      if (this.payphoneRingTimer <= 0) {
        this.payphoneRingTimer = 22.0;
        this.payphoneRingPulse = 3.2;
        this.callbacks.onPayphoneAutoRing();
      }
    }
    if (this.payphoneRingPulse > 0) {
      this.payphoneRingPulse = Math.max(0, this.payphoneRingPulse - dt);
      const blink = 0.5 + 0.5 * Math.sin(elapsed * 14.0);
      this.payphoneBoothLight.intensity = 1.6 + blink * 2.8;
      this.payphoneGlowMat.color.setHex(blink > 0.5 ? 0xffd288 : 0x9ec4d8);
      this.payphoneHalo.material.color.setHex(blink > 0.5 ? 0xffd288 : 0x9ec8e2);
      this.payphoneHalo.material.opacity = 0.36 + blink * 0.28;
    } else {
      this.payphoneBoothLight.intensity = 1.6;
      this.payphoneGlowMat.color.setHex(0x9ec4d8);
      this.payphoneHalo.material.color.setHex(0x9ec8e2);
      this.payphoneHalo.material.opacity = 0.32;
    }

    // Billowing vintage locomotive steam puffs rising into the snowy dark (streams back while moving!)
    const speedRatioNow = Math.min(1, this.trainSpeed / 18.0);
    for (const puff of this.locoSteam) {
      puff.life += dt;
      if (puff.life >= puff.maxLife) {
        puff.life = 0;
        puff.mesh.position.set(16.0 + (Math.random() - 0.5) * 0.25, 3.55, (Math.random() - 0.5) * 0.22);
      }
      const p = puff.life / puff.maxLife;
      puff.mesh.position.y += dt * (1.25 - speedRatioNow * 0.45);
      puff.mesh.position.x -= dt * (0.45 + speedRatioNow * 11.5);
      puff.mesh.position.z += Math.sin(elapsed * 1.6 + puff.maxLife * 5) * 0.14 * dt;
      puff.mesh.scale.setScalar(0.45 + p * 2.4);
      (puff.mesh.material as THREE.MeshBasicMaterial).opacity = Math.sin(p * Math.PI) * 0.24;
    }

    // Gently re-fog the cleared train window over time while riding through the winter dark
    if (this.aboardTrain && this.frostClearedSteps > 0) {
      this.frostRefogTimer += dt;
      if (this.frostRefogTimer >= 1.2) {
        this.frostRefogTimer = 0;
        this.fillWindowFrost(0.06);
      }
    }

    // 2. Step the Live Midnight Train State Machine
    this.updateTrainCycle(dt, elapsed);

    // 3. Subtle rhythmic suspension sway on the train when moving
    const speedRatio = Math.min(1, this.trainSpeed / 18.0);
    if (speedRatio > 0.01) {
      this.trainGroup.rotation.z = Math.sin(elapsed * 3.6) * 0.011 * speedRatio;
      this.trainGroup.position.y = Math.sin(elapsed * 7.2) * 0.016 * speedRatio;
    } else {
      this.trainGroup.rotation.z *= 0.92;
      this.trainGroup.position.y *= 0.92;
    }
    this.callbacks.onTrainMotionAudio(speedRatio, this.aboardTrain);

    // Smooth sliding passenger coach door animation
    const wantDoorOpen = this.trainState === 'stopped';
    this.doorOpenRatio += ((wantDoorOpen ? 1 : 0) - this.doorOpenRatio) * Math.min(1, dt * 3.4);
    this.trainDoorMesh.position.x = this.doorOpenRatio * 1.18;

    // 4. Update falling snowflakes (switches to fast wind-swept snow streaks while train is moving;
    // dims gently while passing through the mountain snow-tunnel!)
    const insideTunnel =
      this.aboardTrain &&
      this.tunnelProp !== null &&
      Math.abs(this.tunnelProp.position.x) < 13.0;
    const posAttr = this.snowLines.geometry.getAttribute('position') as THREE.BufferAttribute;
    const windSpeedX = this.aboardTrain
      ? -(2.2 + this.trainSpeed * 1.15)
      : -(1.1 + this.blizzardCurrent * 4.5);
    const fallMult = 1.0 + this.blizzardCurrent * 1.25;
    const targetSnowOpacity = insideTunnel ? 0.06 : 0.56 + this.blizzardCurrent * 0.3;
    this.snowMaterial.opacity += (targetSnowOpacity - this.snowMaterial.opacity) * Math.min(1, dt * 8);

    // Subtle passing exterior light sweep inside the coach when passing crossings, diner, bridge, or lanterns
    if (this.passingWindowLight) {
      let sweepIntensity = 0;
      let sweepHex = 0xffb860;
      if (this.aboardTrain && this.ridingSceneryGroup.visible) {
        for (const prop of this.ridingProps) {
          if (!prop.sweepColor || !prop.obj.visible) continue;
          const dist = Math.abs(prop.obj.position.x);
          if (dist < 14) {
            const strength = (1 - dist / 14) * (1 - dist / 14);
            if (strength > sweepIntensity) {
              sweepIntensity = strength;
              sweepHex = prop.sweepColor;
            }
          }
        }
      }
      this.passingWindowLight.color.setHex(sweepHex);
      this.passingWindowLight.intensity = sweepIntensity * 2.6;
    }

    for (let i = 0; i < this.snowFlakes.length; i++) {
      const f = this.snowFlakes[i];
      f.y -= f.vy * fallMult * dt;
      f.x += (windSpeedX + Math.sin(elapsed * 1.6 + f.phase) * 0.55) * dt;

      if (f.y < 0.05 || f.x < playerPos.x - 19 || f.x > playerPos.x + 19) {
        f.y = 9.5 + Math.random() * 5.0;
        f.x = playerPos.x + (Math.random() - 0.5) * 32;
        if (this.aboardTrain && this.trainSpeed > 3) {
          // Spawn snow slightly ahead of the moving train so it sweeps past both windows
          f.x = playerPos.x + 14 + Math.random() * 8;
        }
        f.z = playerPos.z + (Math.random() - 0.5) * 26;
      }

      // Keep snowflakes cleanly outside the warm passenger train interior!
      const insideCoach =
        this.aboardTrain &&
        Math.abs(f.x) < 7.2 &&
        f.z > -5.85 &&
        f.z < -2.55 &&
        f.y < 3.6;

      const idx = i * 6;
      if (insideCoach) {
        this.snowPositions[idx + 1] = -25;
        this.snowPositions[idx + 4] = -25;
      } else {
        const streakX = this.aboardTrain ? -0.18 - speedRatio * 0.72 : -0.04 - this.blizzardCurrent * 0.14;
        const streakY = this.aboardTrain ? -0.07 : -0.09 - this.blizzardCurrent * 0.08;
        this.snowPositions[idx] = f.x;
        this.snowPositions[idx + 1] = f.y;
        this.snowPositions[idx + 2] = f.z;
        this.snowPositions[idx + 3] = f.x + streakX;
        this.snowPositions[idx + 4] = f.y + streakY;
        this.snowPositions[idx + 5] = f.z;
      }
    }
    posAttr.needsUpdate = true;
  }

  public dispose(): void {
    this.textures.dispose();
    this.frostTexture.dispose();
    this.snowMaterial.dispose();
  }

  // -------------------- Live Train Cycle & Boarding --------------------

  private startTrainApproach(): void {
    this.trainState = 'approaching';
    this.trainWorldX = -96;
    this.trainSpeed = 16;
    this.stateTimer = 0;
    this.hornPlayedForCycle = false;
    this.brakePlayedForCycle = false;
  }

  private tryBoardTrain(): void {
    if (this.aboardTrain || this.trainState !== 'stopped') return;
    if (!this.hasTicket) {
      this.callbacks.onNeedTicket();
      return;
    }

    this.aboardTrain = true;
    this.rodeTrainOnce = true;
    this.frostAwardedThisRide = this.hasFrostedGlass;
    this.boardInteractable.radius = 0;
    this.coachDoorInteractable.radius = 2.6;
    this.coachDoorInteractable.label = '[E] Pull stop cord — Return to Stillwater Station';
    this.refreshTrainKeepsakeInteractables();

    // Keep train centered at x = 0 while riding; begin pulling away smoothly after a 2s beat!
    this.trainGroup.position.x = 0;
    this.ridingSceneryGroup.visible = true;
    this.trainState = 'riding_departing';
    this.stateTimer = 0;
    this.trainSpeed = 0;

    // Step player cleanly inside the warm glowing passenger coach
    this.callbacks.onBoardTrain(new THREE.Vector3(0.0, 0.76, -4.2), 0);
  }

  private handleCoachDoorInteract(): void {
    if (!this.aboardTrain) return;

    if (this.trainState === 'stopped') {
      // Train has stopped back at the snowy platform — step cleanly back outside!
      this.aboardTrain = false;
      this.ridingSceneryGroup.visible = false;
      this.stationGroup.position.x = 0;
      this.trainWorldX = 0;
      this.trainGroup.position.x = 0;
      this.coachDoorInteractable.radius = 0;
      this.boardInteractable.radius = 2.7;
      this.updateBoardPrompt();
      this.refreshTrainKeepsakeInteractables();
      if (this.hasVoicemail1 && !this.hasVoicemail2) {
        this.payphoneRingTimer = 3.5;
      }
      this.stateTimer = 0; // Fresh dwell time so you can watch it pull away or re-board
      this.callbacks.onExitTrain(new THREE.Vector3(0, 0.62, -1.65), 0);
      return;
    }

    if (this.trainState === 'riding_departing' || this.trainState === 'riding_cruising') {
      // Pull the stop cord: gently pull back into the sodium-lit snowy station!
      this.trainState = 'riding_returning';
      this.stateTimer = 0;
      this.brakePlayedForCycle = false;
      // Bring the snowy station gliding smoothly in from ahead (+92m -> 0)
      this.stationGroup.position.x = 88;
      this.callbacks.onRequestTrainStop();
    }
  }

  private updateBoardPrompt(): void {
    this.boardInteractable.label = this.hasTicket
      ? '[E] Board midnight train (Use Ticket)'
      : '[E] Midnight train door (Find Train Ticket on shelter ledge)';
  }

  private updateTrainCycle(dt: number, _elapsed: number): void {
    this.stateTimer += dt;

    switch (this.trainState) {
      case 'away':
        this.trainSpeed = 0;
        this.trainGroup.position.x = -140;
        this.boardInteractable.radius = 0;
        if (this.stateTimer > 20) {
          this.startTrainApproach();
        }
        break;

      case 'approaching': {
        if (!this.hornPlayedForCycle && this.trainWorldX > -85) {
          this.hornPlayedForCycle = true;
          this.callbacks.onTrainHorn(true);
        }
        const distRemaining = Math.max(0, 0 - this.trainWorldX);
        this.trainSpeed = Math.max(1.4, Math.min(17.5, distRemaining * 0.34));
        this.trainWorldX += this.trainSpeed * dt;

        if (!this.brakePlayedForCycle && distRemaining < 18) {
          this.brakePlayedForCycle = true;
          this.callbacks.onTrainBrake();
        }

        if (this.trainWorldX >= -0.05) {
          this.trainWorldX = 0;
          this.trainSpeed = 0;
          this.trainState = 'stopped';
          this.stateTimer = 0;
          this.boardInteractable.radius = 2.7;
          this.updateBoardPrompt();
          this.callbacks.onTrainNotice(
            this.hasTicket
              ? 'The midnight train has arrived. Step up to the open door ([E]) to board.'
              : 'The midnight train has arrived. Find the frosted ticket in the shelter to board.'
          );
        }
        this.trainGroup.position.x = this.trainWorldX;
        break;
      }

      case 'stopped':
        this.trainSpeed = 0;
        this.trainGroup.position.x = 0;
        if (this.aboardTrain) {
          this.coachDoorInteractable.label = '[E] Step out onto Stillwater Station platform';
          this.coachDoorInteractable.radius = 2.6;
        } else {
          this.boardInteractable.radius = 2.7;
          if (this.stateTimer > 22) {
            this.trainState = 'departing';
            this.stateTimer = 0;
            this.boardInteractable.radius = 0;
            this.callbacks.onTrainHorn(false);
          }
        }
        break;

      case 'departing':
        this.trainSpeed = Math.min(18.5, this.trainSpeed + dt * 3.8);
        this.trainWorldX += this.trainSpeed * dt;
        this.trainGroup.position.x = this.trainWorldX;
        if (this.trainWorldX > 125) {
          this.trainState = 'away';
          this.stateTimer = 0;
          this.trainSpeed = 0;
        }
        break;

      case 'riding_departing':
        // Pause 1.8s for door to close, sound horn, then pull smoothly out of Stillwater Station!
        if (this.stateTimer < 1.8) {
          this.trainSpeed = 0;
        } else {
          if (this.trainSpeed === 0) {
            this.callbacks.onTrainHorn(false);
          }
          this.trainSpeed = Math.min(18.0, this.trainSpeed + dt * 3.4);
          this.stationGroup.position.x -= this.trainSpeed * dt;
          this.scrollWilderness(this.trainSpeed * dt);
          if (this.stationGroup.position.x < -115) {
            this.trainState = 'riding_cruising';
            this.stateTimer = 0;
          }
        }
        break;

      case 'riding_cruising':
        // Endless hypnotic midnight snow train ride!
        this.trainSpeed = 18.0;
        this.stationGroup.position.x = -140;
        this.scrollWilderness(this.trainSpeed * dt);
        break;

      case 'riding_returning': {
        // Decelerate gracefully as Stillwater Station's warm sodium lamps glide back alongside the windows!
        const dist = Math.max(0, this.stationGroup.position.x);
        this.trainSpeed = Math.max(1.5, Math.min(18.0, dist * 0.28));
        this.stationGroup.position.x -= this.trainSpeed * dt;
        this.scrollWilderness(this.trainSpeed * dt);

        if (!this.brakePlayedForCycle && dist < 20) {
          this.brakePlayedForCycle = true;
          this.callbacks.onTrainBrake();
        }

        if (this.stationGroup.position.x <= 0.05) {
          this.stationGroup.position.x = 0;
          this.trainSpeed = 0;
          this.trainState = 'stopped';
          this.stateTimer = 0;
          this.coachDoorInteractable.label = '[E] Step out onto Stillwater Station platform';
          this.callbacks.onTrainNotice('Arrived back at Stillwater Station. Press [E] at the door to step out.');
        }
        break;
      }
    }
  }

  private scrollWilderness(deltaX: number): void {
    const span = 300;
    const half = span * 0.5;
    for (const prop of this.ridingProps) {
      const rate = prop.parallax ?? 1.0;
      prop.obj.position.x -= deltaX * rate;
      if (prop.obj.position.x < -half) {
        prop.obj.position.x += span;
      }
    }
  }

  // -------------------- World & Train Builders --------------------

  private buildSnowGroundAndTracks(): void {
    const snowMat = applyPS1VertexSnap(
      new THREE.MeshLambertMaterial({ map: this.textures.snowGround, color: 0xc2d2e4 })
    );
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(240, 140, 28, 20), snowMat);
    ground.rotation.x = -Math.PI / 2;
    ground.position.set(0, 0, -5);
    this.scene.add(ground);

    // Ballast gravel bed beneath rails
    const ballastMat = applyPS1VertexSnap(
      new THREE.MeshLambertMaterial({ color: 0x2d3440 })
    );
    const ballast = new THREE.Mesh(new THREE.BoxGeometry(240, 0.08, 3.0), ballastMat);
    ballast.position.set(0, 0.03, -4.2);
    this.scene.add(ballast);

    // Two gleaming frosted steel rails stretching infinitely into the snowy fog
    const railMat = applyPS1VertexSnap(
      new THREE.MeshLambertMaterial({ color: 0x6f7d8d })
    );
    for (const rz of [-3.48, -4.92]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(240, 0.11, 0.09), railMat);
      rail.position.set(0, 0.12, rz);
      this.scene.add(rail);
    }

    // Frosted wooden railroad ties
    const tieMat = applyPS1VertexSnap(
      new THREE.MeshLambertMaterial({ map: this.textures.pilingWood, color: 0x5c5552 })
    );
    const tieGeo = new THREE.BoxGeometry(0.24, 0.08, 2.25);
    for (let tx = -80; tx <= 80; tx += 1.05) {
      const tie = new THREE.Mesh(tieGeo, tieMat);
      tie.position.set(tx, 0.07, -4.2);
      this.scene.add(tie);
    }
  }

  private buildStationPlatform(): {
    ticketMesh: THREE.Mesh;
    payphoneBoothLight: THREE.PointLight;
    payphoneGlowMat: THREE.MeshBasicMaterial;
    payphoneHalo: THREE.Sprite;
  } {
    const timberMat = applyPS1VertexSnap(
      new THREE.MeshLambertMaterial({ map: this.textures.dockWood, color: 0x8f857d })
    );
    const darkWoodMat = applyPS1VertexSnap(
      new THREE.MeshLambertMaterial({ map: this.textures.pilingWood, color: 0x695f58 })
    );
    const snowCapMat = applyPS1VertexSnap(
      new THREE.MeshLambertMaterial({ color: 0xb4c7de })
    );
    const metalMat = applyPS1VertexSnap(
      new THREE.MeshLambertMaterial({ map: this.textures.rustMetal, color: 0x5c646c })
    );
    const lampGlowMat = new THREE.MeshBasicMaterial({ color: 0xffc66e });

    // Raised wooden station platform deck
    const deck = new THREE.Mesh(new THREE.BoxGeometry(19.0, 0.62, 4.8), timberMat);
    deck.position.set(0, 0.31, 0.2);
    this.stationGroup.add(deck);

    // Subtle snow drifts dusting the platform outer edges
    const snowEdge = new THREE.Mesh(new THREE.BoxGeometry(19.1, 0.05, 0.9), snowCapMat);
    snowEdge.position.set(0, 0.635, 2.15);
    this.stationGroup.add(snowEdge);

    // Two wide wooden stairways flanking the waiting shelter up onto the open platform
    for (const [stairX, stairW] of [[5.1, 3.2], [-4.9, 2.8]] as const) {
      for (let s = 0; s < 3; s++) {
        const step = new THREE.Mesh(new THREE.BoxGeometry(stairW, 0.18, 0.42), darkWoodMat);
        step.position.set(stairX, 0.45 - s * 0.19, 2.75 + s * 0.34);
        this.stationGroup.add(step);
      }
    }

    // ---- Glowing Timber Waiting Shelter & Ticket Window ----
    const shelterBack = new THREE.Mesh(new THREE.BoxGeometry(6.4, 2.8, 0.22), darkWoodMat);
    shelterBack.position.set(0, 2.0, 2.38);
    this.stationGroup.add(shelterBack);

    for (const sx of [-3.1, 3.1]) {
      const sideWall = new THREE.Mesh(new THREE.BoxGeometry(0.22, 2.8, 2.1), darkWoodMat);
      sideWall.position.set(sx, 2.0, 1.4);
      this.stationGroup.add(sideWall);
    }

    // Slanted snow-piled roof over the shelter
    const shelterRoof = new THREE.Mesh(new THREE.BoxGeometry(7.2, 0.22, 3.1), darkWoodMat);
    shelterRoof.position.set(0, 3.45, 1.3);
    shelterRoof.rotation.x = 0.14;
    this.stationGroup.add(shelterRoof);

    const roofSnow = new THREE.Mesh(new THREE.BoxGeometry(7.25, 0.16, 3.0), snowCapMat);
    roofSnow.position.set(0, 3.6, 1.3);
    roofSnow.rotation.x = 0.14;
    this.stationGroup.add(roofSnow);

    // Painted weathered timber station sign above eaves ("STILLWATER")
    const signBoard = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.52, 0.1), darkWoodMat);
    signBoard.position.set(0, 3.22, -0.18);
    const signFace = new THREE.Mesh(
      new THREE.PlaneGeometry(2.68, 0.44),
      new THREE.MeshBasicMaterial({ map: this.textures.stationSign })
    );
    signFace.position.set(0, 3.22, -0.24);
    signFace.rotation.y = Math.PI;
    const signFaceBack = new THREE.Mesh(
      new THREE.PlaneGeometry(2.68, 0.44),
      new THREE.MeshBasicMaterial({ map: this.textures.stationSign })
    );
    signFaceBack.position.set(0, 3.22, -0.12);
    this.stationGroup.add(signBoard, signFace, signFaceBack);

    // Warm glowing shelter ceiling bulb + soft mist halo + floor glow pool
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.11, 6, 5), lampGlowMat);
    bulb.position.set(0, 3.15, 1.15);
    const bulbHalo = createLightHalo(0xffbd68, 1.85, 0.42);
    bulbHalo.position.set(0, 3.12, 1.15);
    const shelterPool = createGroundLightPool(0xffa44a, 2.9, 2.2, 0.22);
    shelterPool.position.set(0, 0.64, 1.15);
    this.stationGroup.add(bulb, bulbHalo, shelterPool);
    const shelterLight = new THREE.PointLight(0xffa44a, 4.8, 13, 1.45);
    shelterLight.position.set(0, 2.95, 1.1);
    this.stationGroup.add(shelterLight);

    // Frosted Wooden Waiting Bench (left side of shelter) + grounded shadow
    const benchSeat = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.1, 0.58), timberMat);
    benchSeat.position.set(-1.75, 1.08, 1.5);
    const benchBack = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.45, 0.08), timberMat);
    benchBack.position.set(-1.75, 1.36, 1.76);
    const benchShadow = createContactShadow(1.3, 0.55, 0.48);
    benchShadow.position.set(-1.75, 0.635, 1.52);
    this.stationGroup.add(benchSeat, benchBack, benchShadow);

    // Framed Station Notice Board mounted on the center inner shelter wall (in-world field guide!)
    const boardFrame = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.74, 0.06), darkWoodMat);
    boardFrame.position.set(0.0, 1.85, 2.24);
    const boardBack = new THREE.Mesh(
      new THREE.PlaneGeometry(0.92, 0.6),
      new THREE.MeshLambertMaterial({ color: 0x3b2f26 })
    );
    boardBack.position.set(0.0, 1.85, 2.205);
    boardBack.rotation.y = Math.PI;
    const noticeCardA = new THREE.Mesh(
      new THREE.PlaneGeometry(0.32, 0.38),
      new THREE.MeshBasicMaterial({ color: 0xf0e4c8 })
    );
    noticeCardA.position.set(-0.22, 1.87, 2.195);
    noticeCardA.rotation.y = Math.PI;
    noticeCardA.rotation.z = 0.05;
    const noticeCardB = new THREE.Mesh(
      new THREE.PlaneGeometry(0.34, 0.32),
      new THREE.MeshBasicMaterial({ color: 0xffe2a8 })
    );
    noticeCardB.position.set(0.2, 1.82, 2.195);
    noticeCardB.rotation.y = Math.PI;
    noticeCardB.rotation.z = -0.06;
    const boardHalo = createLightHalo(0xffd692, 1.05, 0.3);
    boardHalo.position.set(0.0, 1.85, 2.1);
    this.stationGroup.add(boardFrame, boardBack, noticeCardA, noticeCardB, boardHalo);

    // Ticket Counter Ledge + Glinting Frosted Train Ticket (right side of shelter)
    const ledge = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.1, 0.5), timberMat);
    ledge.position.set(1.8, 1.28, 1.75);
    this.stationGroup.add(ledge);

    const ticketWindow = new THREE.Mesh(
      new THREE.PlaneGeometry(1.1, 0.85),
      new THREE.MeshBasicMaterial({ color: 0xffcf82 })
    );
    ticketWindow.position.set(1.8, 1.95, 2.25);
    ticketWindow.rotation.y = Math.PI;
    this.stationGroup.add(ticketWindow);

    const ticketMat = new THREE.MeshBasicMaterial({ color: 0xffe4a8 });
    const ticketMesh = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.015, 0.12), ticketMat);
    ticketMesh.position.set(1.8, 1.38, 1.65);
    this.stationGroup.add(ticketMesh);

    // ---- Two Flickering Sodium-Amber Platform Streetlamps + Volumetric Fog Light Cones ----
    for (const lx of [-6.2, 6.2]) {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.1, 3.8, 6), metalMat);
      pole.position.set(lx, 2.5, -1.65);
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 0.72), metalMat);
      arm.position.set(lx, 4.35, -1.35);
      const housing = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.18, 0.36), lampGlowMat);
      housing.position.set(lx, 4.24, -1.05);
      const light = new THREE.PointLight(0xffa042, 5.2, 18, 1.45);
      light.position.set(lx, 4.05, -1.05);
      const halo = createLightHalo(0xffb458, 2.6, 0.52);
      halo.position.set(lx, 4.18, -1.05);
      const cone = createVolumetricCone(0xffa64a, 0.34, 2.55, 3.65, 0.27);
      cone.position.set(lx, 2.42, -1.05);
      const pool = createGroundLightPool(0xffa448, 2.8, 2.6, 0.22);
      pool.position.set(lx, 0.64, -1.05);
      this.stationLampLights.push(light);
      this.lampHalos.push(halo);
      this.stationGroup.add(pole, arm, housing, light, halo, cone, pool);
    }

    // ---- Brass Station Signal Bell Post ----
    const bellPost = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.6, 0.14), darkWoodMat);
    bellPost.position.set(3.6, 1.42, -1.45);
    const bellCone = new THREE.Mesh(
      new THREE.ConeGeometry(0.15, 0.24, 7),
      applyPS1VertexSnap(new THREE.MeshLambertMaterial({ color: 0xd4aa5a }))
    );
    bellCone.position.set(3.6, 2.02, -1.25);
    this.stationGroup.add(bellPost, bellCone);

    // ---- Snowy Vintage Payphone Booth ----
    const boothGroup = new THREE.Group();
    boothGroup.position.set(-7.4, 0.62, 1.45);
    const boothBox = new THREE.Mesh(new THREE.BoxGeometry(1.05, 2.25, 1.05), metalMat);
    boothBox.position.y = 1.12;
    const payphoneGlowMat = new THREE.MeshBasicMaterial({
      color: 0x9ec4d8,
      transparent: true,
      opacity: 0.45,
    });
    const boothGlow = new THREE.Mesh(new THREE.PlaneGeometry(0.74, 1.35), payphoneGlowMat);
    boothGlow.position.set(0, 1.3, -0.54);
    boothGlow.rotation.y = Math.PI;
    const boothSnow = new THREE.Mesh(new THREE.BoxGeometry(1.12, 0.12, 1.12), snowCapMat);
    boothSnow.position.y = 2.3;
    const payphoneBoothLight = new THREE.PointLight(0x88b8d6, 1.6, 5.5, 1.8);
    payphoneBoothLight.position.set(0, 1.8, -0.4);
    const payphoneHalo = createLightHalo(0x9ec8e2, 1.75, 0.32);
    payphoneHalo.position.set(0, 1.45, -0.62);
    const boothShadow = createContactShadow(0.85, 0.85, 0.5);
    boothShadow.position.y = 0.02;
    boothGroup.add(boothBox, boothGlow, boothSnow, payphoneBoothLight, payphoneHalo, boothShadow);
    this.stationGroup.add(boothGroup);

    // ---- Snow-Laden Pines framing the station clearing (kept cleanly outside the rail corridor!) ----
    const stationPineCoords: [number, number, number][] = [
      [-13, 6.2, 1.2], [-9, 10.5, 1.35], [-4, 11.8, 1.15], [4.5, 11.2, 1.3],
      [10, 9.5, 1.25], [14, 5.6, 1.35], [-14, -11.2, 1.4], [-6, -11.8, 1.3],
      [3, -12.2, 1.25], [11, -11.2, 1.4], [-18, 4.8, 1.2], [18, 5.0, 1.25],
    ];
    for (const [px, pz, sc] of stationPineCoords) {
      const tree = this.createSnowyPine(sc);
      tree.position.set(px, 0, pz);
      this.stationGroup.add(tree);
    }

    return { ticketMesh, payphoneBoothLight, payphoneGlowMat, payphoneHalo };
  }

  private buildVintageTrain(): {
    doorMesh: THREE.Mesh;
    foggedWindowMesh: THREE.Mesh;
    stubMesh: THREE.Group;
    spectaclesMesh: THREE.Group;
    finalNoteMesh: THREE.Group;
  } {
    const hullMat = applyPS1VertexSnap(
      new THREE.MeshLambertMaterial({ map: this.textures.trainSteel, color: 0x8ea49c })
    );
    const trimMat = applyPS1VertexSnap(
      new THREE.MeshLambertMaterial({ color: 0x9e7d45 }) // Warm brass stripe
    );
    const woodInteriorMat = applyPS1VertexSnap(
      new THREE.MeshLambertMaterial({ map: this.textures.cabinLogs, color: 0x9b795c })
    );
    const floorMat = applyPS1VertexSnap(
      new THREE.MeshLambertMaterial({ map: this.textures.dockWood, color: 0x6f3430 })
    );
    const velvetMat = applyPS1VertexSnap(
      new THREE.MeshLambertMaterial({ map: this.textures.velvetFabric, color: 0xb65258 })
    );
    const roofSnowMat = applyPS1VertexSnap(
      new THREE.MeshLambertMaterial({ color: 0xb8cae0 })
    );
    const darkMetalMat = applyPS1VertexSnap(
      new THREE.MeshLambertMaterial({ color: 0x1a1e24 })
    );
    const warmGlassMat = new THREE.MeshBasicMaterial({
      color: 0xffd596,
      transparent: true,
      opacity: 0.16,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const bulbMat = new THREE.MeshBasicMaterial({ color: 0xffe09c });

    // ======== 1. Center Walkable Vintage Passenger Coach (x: -6.8..+6.8, z: -1.45..+1.45 local) ========
    const coach = new THREE.Group();

    // Undercarriage & floor (top flush at y = 0.76)
    const underframe = new THREE.Mesh(new THREE.BoxGeometry(13.8, 0.55, 2.9), darkMetalMat);
    underframe.position.set(0, 0.44, 0);
    coach.add(underframe);

    const floor = new THREE.Mesh(new THREE.BoxGeometry(13.5, 0.1, 2.75), floorMat);
    floor.position.set(0, 0.72, 0);
    coach.add(floor);

    // Cream-wood ceiling + snow-dusted curved roof
    const ceiling = new THREE.Mesh(new THREE.BoxGeometry(13.6, 0.14, 2.95), woodInteriorMat);
    ceiling.position.set(0, 3.12, 0);
    const roof = new THREE.Mesh(new THREE.BoxGeometry(13.8, 0.26, 2.85), roofSnowMat);
    roof.position.set(0, 3.3, 0);
    coach.add(ceiling, roof);

    // Front & Back end bulkheads of the center coach
    for (const ex of [-6.75, 6.75]) {
      const bulkhead = new THREE.Mesh(new THREE.BoxGeometry(0.18, 2.4, 2.9), woodInteriorMat);
      bulkhead.position.set(ex, 1.92, 0);
      coach.add(bulkhead);
    }

    // Build BOTH North (-1.42) and South (+1.42) side walls with REAL see-through panoramic windows!
    const buildWindowWall = (zSide: number, hasCenterDoor: boolean) => {
      // Lower skirt below windows (skip center doorway on south platform side!)
      if (hasCenterDoor) {
        for (const sx of [-3.95, 3.95]) {
          const lower = new THREE.Mesh(new THREE.BoxGeometry(5.6, 0.85, 0.14), hullMat);
          lower.position.set(sx, 1.15, zSide);
          coach.add(lower);
        }
      } else {
        const lower = new THREE.Mesh(new THREE.BoxGeometry(13.6, 0.85, 0.14), hullMat);
        lower.position.set(0, 1.15, zSide);
        coach.add(lower);
      }

      // Upper header above windows
      const upper = new THREE.Mesh(new THREE.BoxGeometry(13.6, 0.45, 0.14), hullMat);
      upper.position.set(0, 2.9, zSide);
      coach.add(upper);

      // Vertical mullions framing panoramic windows
      const pillars = hasCenterDoor
        ? [-6.65, -4.3, -1.9, -1.05, 1.05, 1.9, 4.3, 6.65]
        : [-6.65, -4.3, -1.9, 0.0, 1.9, 4.3, 6.65];
      for (const px of pillars) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.28, 1.35, 0.16), hullMat);
        post.position.set(px, 2.08, zSide);
        coach.add(post);
      }

      // Continuous subtle frosted warm glass sheet across windows
      const glassLeft = new THREE.Mesh(new THREE.PlaneGeometry(5.4, 1.15), warmGlassMat);
      glassLeft.position.set(-3.9, 2.08, zSide);
      const glassRight = new THREE.Mesh(new THREE.PlaneGeometry(5.4, 1.15), warmGlassMat);
      glassRight.position.set(3.9, 2.08, zSide);
      coach.add(glassLeft, glassRight);
    };

    buildWindowWall(-1.42, false); // North wall (deep snowy forest view)
    buildWindowWall(1.42, true);   // South wall (platform & sliding door!)

    // Sliding Center Passenger Door on platform side (z = +1.42)
    const doorMesh = new THREE.Mesh(new THREE.BoxGeometry(1.85, 2.08, 0.12), trimMat);
    doorMesh.position.set(0, 1.78, 1.46);
    coach.add(doorMesh);

    // ---- Plush Burgundy Velvet Window Booths & Swaying Warm Brass Globes ----
    const boothXs = [-5.3, -3.1, 3.1, 5.3];
    for (const bx of boothXs) {
      for (const zSide of [-0.95, 0.95]) {
        const bench = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.42, 0.72), velvetMat);
        bench.position.set(bx, 0.94, zSide);
        const back = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.85, 0.72), velvetMat);
        back.position.set(bx + (bx > 0 ? 0.38 : -0.38), 1.32, zSide);
        coach.add(bench, back);
      }
    }

    // Small wooden window tables between facing booths (lamps tucked near the glass so tabletops stay open!)
    for (const tx of [-4.2, 4.2]) {
      for (const zSide of [-1.05, 1.05]) {
        const table = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.06, 0.56), woodInteriorMat);
        table.position.set(tx, 1.35, zSide);
        const lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.07, 0.16, 6), bulbMat);
        lamp.position.set(tx + (tx > 0 ? 0.18 : -0.18), 1.46, zSide * 1.14);
        coach.add(table, lamp);
      }
    }

    // Interactive Frosted Condensation Pane on the center-north panoramic window (wipe clear tracks!)
    const foggedWindowMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(1.68, 1.12),
      new THREE.MeshBasicMaterial({
        map: this.frostTexture,
        transparent: true,
        depthWrite: false,
      })
    );
    foggedWindowMesh.position.set(0.95, 2.08, -1.32);
    coach.add(foggedWindowMesh);

    // Keepsake props resting clearly beside the warm lamps on the wooden window tables
    const tableHaloMat = new THREE.MeshBasicMaterial({
      color: 0xffd288,
      transparent: true,
      opacity: 0.42,
      side: THREE.DoubleSide,
      depthWrite: false,
    });

    const stubMesh = new THREE.Group();
    const stubCard = new THREE.Mesh(
      new THREE.BoxGeometry(0.24, 0.018, 0.12),
      new THREE.MeshBasicMaterial({ color: 0xffe9b5 })
    );
    stubCard.rotation.x = 0.14;
    const stubStripe = new THREE.Mesh(
      new THREE.BoxGeometry(0.245, 0.02, 0.026),
      new THREE.MeshBasicMaterial({ color: 0xb85038 })
    );
    stubStripe.position.z = -0.02;
    stubStripe.rotation.x = 0.14;
    const stubHalo = new THREE.Mesh(new THREE.RingGeometry(0.11, 0.16, 12), tableHaloMat);
    stubHalo.rotation.x = -Math.PI / 2;
    stubHalo.position.y = -0.035;
    stubMesh.add(stubCard, stubStripe, stubHalo);
    stubMesh.position.set(4.06, 1.43, 0.88);
    coach.add(stubMesh);

    const spectaclesMesh = new THREE.Group();
    const rimMat = new THREE.MeshBasicMaterial({ color: 0xe6c47c });
    const lensGlassMat = new THREE.MeshBasicMaterial({
      color: 0xbfe2ff,
      transparent: true,
      opacity: 0.55,
      side: THREE.DoubleSide,
    });
    for (const sx of [-0.062, 0.062]) {
      const rim = new THREE.Mesh(new THREE.TorusGeometry(0.052, 0.009, 5, 10), rimMat);
      rim.rotation.x = Math.PI / 2;
      rim.position.x = sx;
      const lens = new THREE.Mesh(new THREE.CircleGeometry(0.046, 10), lensGlassMat);
      lens.rotation.x = -Math.PI / 2;
      lens.position.x = sx;
      spectaclesMesh.add(rim, lens);
    }
    const bridge = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.01, 0.01), rimMat);
    const specHalo = new THREE.Mesh(new THREE.RingGeometry(0.11, 0.16, 12), tableHaloMat);
    specHalo.rotation.x = -Math.PI / 2;
    specHalo.position.y = -0.035;
    spectaclesMesh.add(bridge, specHalo);
    spectaclesMesh.position.set(-4.06, 1.43, -0.88);
    coach.add(spectaclesMesh);

    const finalNoteMesh = new THREE.Group();
    const noteCard = new THREE.Mesh(
      new THREE.BoxGeometry(0.25, 0.022, 0.18),
      new THREE.MeshBasicMaterial({ color: 0xfff3ce })
    );
    const noteHalo = new THREE.Mesh(new THREE.RingGeometry(0.12, 0.18, 12), tableHaloMat);
    noteHalo.rotation.x = -Math.PI / 2;
    noteHalo.position.y = -0.035;
    finalNoteMesh.add(noteCard, noteHalo);
    finalNoteMesh.position.set(4.06, 1.43, -0.88);
    finalNoteMesh.visible = false;
    coach.add(finalNoteMesh);

    // 3 Warm overhead brass globe lights illuminating the cozy interior + subtle passing window sweep light
    for (const lx of [-4.0, 0, 4.0]) {
      const globe = new THREE.Mesh(new THREE.SphereGeometry(0.14, 7, 6), bulbMat);
      globe.position.set(lx, 2.95, 0);
      coach.add(globe);
      const pt = new THREE.PointLight(0xffa952, 4.2, 11, 1.5);
      pt.position.set(lx, 2.65, 0);
      this.trainLamps.push(pt);
      coach.add(pt);
    }
    this.passingWindowLight = new THREE.PointLight(0xffb860, 0, 12, 1.4);
    this.passingWindowLight.position.set(0, 2.2, -1.1);
    coach.add(this.passingWindowLight);

    this.trainGroup.add(coach);

    // ======== 2. Front Vintage Locomotive (x = +12.6) with Warm Headlight Beam ========
    const loco = new THREE.Group();
    loco.position.set(12.6, 0, 0);
    const locoBody = new THREE.Mesh(new THREE.BoxGeometry(9.2, 2.75, 2.95), hullMat);
    locoBody.position.y = 1.85;
    const locoNose = new THREE.Mesh(new THREE.BoxGeometry(2.4, 2.1, 2.75), darkMetalMat);
    locoNose.position.set(5.2, 1.55, 0);
    const locoRoof = new THREE.Mesh(new THREE.BoxGeometry(9.4, 0.24, 2.85), roofSnowMat);
    locoRoof.position.y = 3.32;
    const headlight = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.18, 8), bulbMat);
    headlight.rotation.z = Math.PI / 2;
    headlight.position.set(6.45, 2.1, 0);
    const headCone = createVolumetricCone(0xffd58a, 0.28, 2.6, 13.5, 0.24);
    headCone.rotation.z = Math.PI / 2;
    headCone.position.set(13.2, 2.0, 0);
    const headLightPt = new THREE.PointLight(0xffcc78, 6.5, 24, 1.4);
    headLightPt.position.set(7.5, 2.1, 0);
    const headHalo = createLightHalo(0xffdf9c, 2.8, 0.58);
    headHalo.position.set(6.55, 2.1, 0);
    // Smokestack + billowing locomotive steam puffs
    const stack = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.28, 0.55, 7), darkMetalMat);
    stack.position.set(3.4, 3.55, 0);
    loco.add(locoBody, locoNose, locoRoof, headlight, headCone, headLightPt, headHalo, stack);
    this.trainGroup.add(loco);

    // Warm golden light pools spilled onto the snow outside the passenger coach windows + under-train shadow
    const coachShadow = createContactShadow(7.4, 1.85, 0.58);
    coachShadow.position.set(0, 0.08, 0);
    const southWindowPool = createGroundLightPool(0xffb458, 6.2, 2.4, 0.22);
    southWindowPool.position.set(0, 0.14, 2.6);
    const northWindowPool = createGroundLightPool(0xffb458, 6.2, 2.4, 0.24);
    northWindowPool.position.set(0, 0.14, -2.6);
    this.trainGroup.add(coachShadow, southWindowPool, northWindowPool);

    const steamGeo = new THREE.DodecahedronGeometry(0.28, 0);
    for (let i = 0; i < 14; i++) {
      const steamMat = new THREE.MeshBasicMaterial({
        color: 0xdce6f2,
        transparent: true,
        opacity: 0.2,
        depthWrite: false,
      });
      const puff = new THREE.Mesh(steamGeo, steamMat);
      puff.position.set(16.0 - i * 0.35, 3.55 + i * 0.22, 0);
      this.trainGroup.add(puff);
      this.locoSteam.push({
        mesh: puff,
        life: (i / 14) * 3.8,
        maxLife: 3.4 + (i % 4) * 0.45,
      });
    }

    // ======== 3. Rear Glowing Passenger Coach (x = -13.8) ========
    const rearCar = new THREE.Group();
    rearCar.position.set(-13.8, 0, 0);
    const rearBody = new THREE.Mesh(new THREE.BoxGeometry(12.2, 2.65, 2.9), hullMat);
    rearBody.position.y = 1.82;
    const rearRoof = new THREE.Mesh(new THREE.BoxGeometry(12.4, 0.24, 2.8), roofSnowMat);
    rearRoof.position.y = 3.25;
    for (const wx of [-3.6, -1.2, 1.2, 3.6]) {
      for (const wz of [-1.48, 1.48]) {
        const win = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 0.95), bulbMat);
        win.position.set(wx, 2.08, wz);
        if (wz < 0) win.rotation.y = Math.PI;
        rearCar.add(win);
      }
    }
    rearCar.add(rearBody, rearRoof);
    this.trainGroup.add(rearCar);

    return { doorMesh, foggedWindowMesh, stubMesh, spectaclesMesh, finalNoteMesh };
  }

  private buildRidingScenery(): void {
    const poleMat = applyPS1VertexSnap(
      new THREE.MeshLambertMaterial({ map: this.textures.pilingWood, color: 0x4b423c })
    );
    const steelMat = applyPS1VertexSnap(
      new THREE.MeshLambertMaterial({ map: this.textures.rustMetal, color: 0x353f4b })
    );
    const snowDriftMat = applyPS1VertexSnap(
      new THREE.MeshLambertMaterial({ map: this.textures.snowGround, color: 0xb8cae0 })
    );
    const darkRockMat = applyPS1VertexSnap(
      new THREE.MeshLambertMaterial({ map: this.textures.stoneMasonry, color: 0x26313d })
    );
    const wireMat = new THREE.LineBasicMaterial({ color: 0x2d3a4b, transparent: true, opacity: 0.72 });
    const warmWindowMat = new THREE.MeshBasicMaterial({ color: 0xffc670 });
    const redMatA = new THREE.MeshBasicMaterial({ color: 0xff4528 });
    const redMatB = new THREE.MeshBasicMaterial({ color: 0x3b120c });
    this.crossingLights.push(redMatA, redMatB);

    // Helper to keep forest clear of the station departure zone and major passing set-pieces
    const inClearing = (x: number): boolean =>
      (x > -15 && x < 15) || (x > 16 && x < 74) || (x > 88 && x < 126) || (x > -128 && x < -84);

    // 1. Rhythmic frosted telegraph poles WITH sagging catenary wires (16 spans * 18.75m = 300m loop!)
    const poleSpan = 18.75;
    for (let i = 0; i < 16; i++) {
      const x = -150 + i * poleSpan;
      const poleGroup = new THREE.Group();
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.11, 5.5, 5), poleMat);
      post.position.y = 2.75;
      const cross = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 1.35), poleMat);
      cross.position.y = 5.0;
      poleGroup.add(post, cross);

      // Two swooping catenary telegraph wires stretching forward to the next pole
      for (const wz of [-0.52, 0.52]) {
        const pts: THREE.Vector3[] = [];
        for (let s = 0; s <= 6; s++) {
          const t = s / 6;
          const sag = Math.sin(t * Math.PI) * 0.62;
          pts.push(new THREE.Vector3(t * poleSpan, 4.96 - sag, wz));
        }
        const wireGeo = new THREE.BufferGeometry().setFromPoints(pts);
        poleGroup.add(new THREE.Line(wireGeo, wireMat));
      }

      poleGroup.position.set(x, 0, -8.3);
      this.ridingSceneryGroup.add(poleGroup);
      this.ridingProps.push({ obj: poleGroup, baseX: x, side: 'north' });
    }

    // 2. Varied winter forest (Douglas firs + pale winter birches) & undulating roadside snowbanks / fences
    for (let i = 0; i < 62; i++) {
      const side: 'north' | 'south' = i % 2 === 0 ? 'north' : 'south';
      const x = -150 + (i / 62) * 300;
      if (inClearing(x)) continue;
      const z = side === 'north' ? -10.8 - ((i * 7) % 18) : 3.2 + ((i * 11) % 16);
      const scale = 0.88 + ((i * 5) % 7) * 0.17;
      const tree = i % 5 === 0 ? this.createWinterBirch(scale) : this.createSnowyPine(scale);
      tree.position.set(x, 0, z);
      this.ridingSceneryGroup.add(tree);
      this.ridingProps.push({ obj: tree, baseX: x, side });
    }

    // Foreground snowbank mounds & weathered split-rail fences for strong close-range motion depth
    for (let i = 0; i < 18; i++) {
      const x = -145 + i * 16.5;
      if (inClearing(x)) continue;
      const side: 'north' | 'south' = i % 2 === 0 ? 'north' : 'south';
      const bank = new THREE.Group();
      const mound = new THREE.Mesh(new THREE.SphereGeometry(2.8, 7, 5), snowDriftMat);
      mound.scale.set(1.8, 0.34, 0.9);
      mound.position.y = 0.1;
      bank.add(mound);
      if (i % 3 === 0) {
        const rail = new THREE.Mesh(new THREE.BoxGeometry(4.4, 0.08, 0.08), poleMat);
        rail.position.set(0, 0.85, side === 'north' ? 0.6 : -0.6);
        const pL = new THREE.Mesh(new THREE.BoxGeometry(0.1, 1.1, 0.1), poleMat);
        pL.position.set(-1.9, 0.55, rail.position.z);
        const pR = pL.clone();
        pR.position.x = 1.9;
        bank.add(rail, pL, pR);
      }
      bank.position.set(x, 0, side === 'north' ? -8.6 : 1.1);
      this.ridingSceneryGroup.add(bank);
      this.ridingProps.push({ obj: bank, baseX: x, side });
    }

    // 3. SET-PIECE A (x = +45): Steel Truss Bridge over a Frozen Moonlit Lake + distant lit cabin echo!
    const bridge = new THREE.Group();
    const bridgeLen = 38;
    // Left & right steel truss girders flanking the track envelope (z = -6.35 & -2.05)
    for (const bz of [-6.35, -2.05]) {
      const topChord = new THREE.Mesh(new THREE.BoxGeometry(bridgeLen, 0.22, 0.22), steelMat);
      topChord.position.set(0, 4.55, bz);
      const botChord = new THREE.Mesh(new THREE.BoxGeometry(bridgeLen, 0.26, 0.26), steelMat);
      botChord.position.set(0, 0.45, bz);
      bridge.add(topChord, botChord);

      for (let gx = -bridgeLen / 2; gx <= bridgeLen / 2; gx += 4.75) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.2, 4.1, 0.2), steelMat);
        post.position.set(gx, 2.5, bz);
        bridge.add(post);
        if (gx < bridgeLen / 2) {
          const diag = new THREE.Mesh(new THREE.BoxGeometry(0.14, 5.4, 0.14), steelMat);
          diag.position.set(gx + 2.375, 2.5, bz);
          diag.rotation.z = gx % 9.5 === 0 ? 0.68 : -0.68;
          bridge.add(diag);
        }
      }
    }
    // Overhead steel cross-beams well clear of train roof (y = 4.6)
    for (let gx = -bridgeLen / 2; gx <= bridgeLen / 2; gx += 4.75) {
      const beam = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.2, 4.5), steelMat);
      beam.position.set(gx, 4.6, -4.2);
      bridge.add(beam);
    }
    // Warm amber portal marker lamps on both ends of the bridge
    for (const ex of [-bridgeLen / 2, bridgeLen / 2]) {
      const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.14, 6, 5), warmWindowMat);
      bulb.position.set(ex, 3.8, -6.35);
      const halo = createLightHalo(0xffc068, 2.2, 0.48);
      halo.position.set(ex, 3.8, -6.35);
      bridge.add(bulb, halo);
    }
    // Shimmering frozen moonlit lake beneath the bridge + lonely glowing cabin window far across the ice!
    const iceMat = new THREE.MeshBasicMaterial({ color: 0x1a2c40 });
    const iceLake = new THREE.Mesh(new THREE.PlaneGeometry(54, 42), iceMat);
    iceLake.rotation.x = -Math.PI / 2;
    iceLake.position.set(0, 0.04, -27);
    const moonGlint = new THREE.Mesh(
      new THREE.PlaneGeometry(6.5, 26),
      new THREE.MeshBasicMaterial({ color: 0x6f90b8, transparent: true, opacity: 0.22, depthWrite: false })
    );
    moonGlint.rotation.x = -Math.PI / 2;
    moonGlint.position.set(4, 0.055, -24);
    // Distant Dark Lake cabin silhouette across the moonlit water
    const farCabin = new THREE.Group();
    const farBody = new THREE.Mesh(new THREE.BoxGeometry(4.2, 2.5, 3.0), darkRockMat);
    farBody.position.y = 1.25;
    const farRoof = new THREE.Mesh(new THREE.ConeGeometry(3.3, 1.5, 4), snowDriftMat);
    farRoof.rotation.y = Math.PI / 4;
    farRoof.position.y = 3.2;
    const farWin = new THREE.Mesh(new THREE.PlaneGeometry(0.85, 0.72), warmWindowMat);
    farWin.position.set(0, 1.4, 1.55);
    const farHalo = createLightHalo(0xffb454, 4.2, 0.52);
    farHalo.position.set(0, 1.4, 1.7);
    farCabin.add(farBody, farRoof, farWin, farHalo);
    farCabin.position.set(-2, 0, -34);
    bridge.add(iceLake, moonGlint, farCabin);
    bridge.position.set(45, 0, 0);
    this.ridingSceneryGroup.add(bridge);
    this.ridingProps.push({ obj: bridge, baseX: 45, side: 'north', sweepColor: 0xffb85e });

    // 4. SET-PIECE B (x = +107): Timber & Stone Mountain Snowshed / Tunnel
    const tunnel = new THREE.Group();
    const tunLen = 24;
    const tunWallN = new THREE.Mesh(new THREE.BoxGeometry(tunLen, 4.7, 0.6), darkRockMat);
    tunWallN.position.set(0, 2.35, -6.7);
    const tunWallS = new THREE.Mesh(new THREE.BoxGeometry(tunLen, 4.7, 0.6), darkRockMat);
    tunWallS.position.set(0, 2.35, -1.7);
    const tunRoof = new THREE.Mesh(new THREE.BoxGeometry(tunLen + 0.6, 0.7, 6.2), darkRockMat);
    tunRoof.position.set(0, 4.85, -4.2);
    const tunSnowCap = new THREE.Mesh(new THREE.BoxGeometry(tunLen + 0.4, 0.45, 5.8), snowDriftMat);
    tunSnowCap.position.set(0, 5.35, -4.2);
    // Flanking snowy rock embankments framing the tunnel cut
    const cliffN = new THREE.Mesh(new THREE.ConeGeometry(11, 13, 6), darkRockMat);
    cliffN.position.set(0, 5.5, -14.5);
    const cliffS = new THREE.Mesh(new THREE.ConeGeometry(9, 10, 6), darkRockMat);
    cliffS.position.set(0, 4.2, 5.5);
    tunnel.add(tunWallN, tunWallS, tunRoof, tunSnowCap, cliffN, cliffS);
    tunnel.position.set(107, 0, 0);
    this.tunnelProp = tunnel;
    this.ridingSceneryGroup.add(tunnel);
    this.ridingProps.push({ obj: tunnel, baseX: 107, side: 'north' });

    // 5. SET-PIECE C (x = -108): Lonely Highway Crossing, Waiting Headlights & 2 AM Roadside Diner!
    const crossingScene = new THREE.Group();
    // Snow-dusted asphalt road crossing perpendicular to the rails
    const road = new THREE.Mesh(
      new THREE.PlaneGeometry(5.2, 44),
      new THREE.MeshLambertMaterial({ color: 0x262d38 })
    );
    road.rotation.x = -Math.PI / 2;
    road.position.set(-4, 0.02, -16);
    crossingScene.add(road);

    // Flashing red crossing beacon + crossbuck
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.09, 3.6, 5), poleMat);
    post.position.set(-1.1, 1.8, -7.8);
    const bar = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.14, 0.1), poleMat);
    bar.position.set(-1.1, 2.75, -7.8);
    const lampL = new THREE.Mesh(new THREE.SphereGeometry(0.13, 6, 5), redMatA);
    lampL.position.set(-1.42, 2.75, -7.72);
    const lampR = new THREE.Mesh(new THREE.SphereGeometry(0.13, 6, 5), redMatB);
    lampR.position.set(-0.78, 2.75, -7.72);
    const redHalo = createLightHalo(0xff4c32, 2.6, 0.42);
    redHalo.position.set(-1.1, 2.75, -7.7);
    crossingScene.add(post, bar, lampL, lampR, redHalo);

    // Waiting vintage sedan idling behind the crossing with warm headlight beams cutting the snow
    const car = new THREE.Group();
    const carBody = new THREE.Mesh(new THREE.BoxGeometry(1.85, 0.72, 4.1), steelMat);
    carBody.position.y = 0.56;
    const carCab = new THREE.Mesh(new THREE.BoxGeometry(1.55, 0.58, 2.1), steelMat);
    carCab.position.set(0, 1.15, -0.2);
    const carSnow = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.1, 2.0), snowDriftMat);
    carSnow.position.set(0, 1.48, -0.2);
    car.add(carBody, carCab, carSnow);
    for (const hx of [-0.58, 0.58]) {
      const hl = new THREE.Mesh(new THREE.SphereGeometry(0.11, 5, 4), warmWindowMat);
      hl.position.set(hx, 0.64, 2.06);
      const beam = createVolumetricCone(0xffdf9a, 0.14, 1.35, 6.2, 0.18);
      beam.rotation.x = Math.PI / 2;
      beam.position.set(hx, 0.56, 5.1);
      car.add(hl, beam);
    }
    car.position.set(-5.2, 0, -14.2);
    crossingScene.add(car);

    // Lonely glowing 2 AM Roadside Diner past the crossing (echoing Track 05 & 07!)
    const diner = new THREE.Group();
    const dinerHull = new THREE.Mesh(new THREE.BoxGeometry(9.2, 2.8, 4.4), steelMat);
    dinerHull.position.y = 1.4;
    const dinerRoof = new THREE.Mesh(new THREE.BoxGeometry(9.8, 0.35, 4.9), snowDriftMat);
    dinerRoof.position.y = 2.95;
    const dinerGlass = new THREE.Mesh(new THREE.PlaneGeometry(7.6, 1.15), warmWindowMat);
    dinerGlass.position.set(0, 1.65, 2.24);
    const dinerSign = new THREE.Mesh(
      new THREE.BoxGeometry(3.2, 0.42, 0.16),
      new THREE.MeshBasicMaterial({ color: 0xff8c48 })
    );
    dinerSign.position.set(0, 3.45, 2.05);
    const dinerPool = createGroundLightPool(0xffb454, 9.5, 4.8, 0.28);
    dinerPool.position.set(0, 0.08, 4.4);
    const dinerHalo = createLightHalo(0xffb454, 6.2, 0.44);
    dinerHalo.position.set(0, 1.9, 2.8);
    diner.add(dinerHull, dinerRoof, dinerGlass, dinerSign, dinerPool, dinerHalo);
    diner.position.set(9.0, 0, -18.5);
    crossingScene.add(diner);

    crossingScene.position.set(-108, 0, 0);
    this.ridingSceneryGroup.add(crossingScene);
    this.ridingProps.push({ obj: crossingScene, baseX: -108, side: 'north', sweepColor: 0xff6a42 });

    // 6. SET-PIECE D (slow-parallax far ridge): Distant North Valley Hillside Town Lights!
    const valleyTown = new THREE.Group();
    const ridgeMesh = new THREE.Mesh(new THREE.ConeGeometry(28, 12, 7), darkRockMat);
    ridgeMesh.scale.set(2.2, 1.0, 0.5);
    ridgeMesh.position.set(0, 4.5, -48);
    valleyTown.add(ridgeMesh);
    for (let i = 0; i < 18; i++) {
      const tx = -24 + ((i * 19) % 48);
      const ty = 1.2 + ((i * 7) % 6) * 0.72;
      const tz = -39 - ((i * 5) % 9);
      const pt = new THREE.Mesh(
        new THREE.PlaneGeometry(0.45, 0.35),
        new THREE.MeshBasicMaterial({ color: i % 4 === 0 ? 0xff9b52 : 0xffd286 })
      );
      pt.position.set(tx, ty, tz);
      valleyTown.add(pt);
      if (i % 3 === 0) {
        const h = createLightHalo(0xffbe68, 2.2, 0.28);
        h.position.set(tx, ty, tz + 0.2);
        valleyTown.add(h);
      }
    }
    valleyTown.position.set(-20, 0, 0);
    this.ridingSceneryGroup.add(valleyTown);
    this.ridingProps.push({ obj: valleyTown, baseX: -20, side: 'north', parallax: 0.34 });

    // Slow-parallax distant snow-capped peaks on both horizons for real cinematic depth
    for (const [px, pz, r, h] of [
      [-110, -54, 24, 17],
      [75, -58, 28, 20],
      [-55, 42, 22, 15],
      [95, 45, 25, 16],
    ] as const) {
      const peak = new THREE.Group();
      const body = new THREE.Mesh(new THREE.ConeGeometry(r, h, 6), darkRockMat);
      body.position.y = h * 0.42;
      const cap = new THREE.Mesh(new THREE.ConeGeometry(r * 0.45, h * 0.42, 6), snowDriftMat);
      cap.position.y = h * 0.74;
      peak.add(body, cap);
      peak.position.set(px, 0, pz);
      this.ridingSceneryGroup.add(peak);
      this.ridingProps.push({
        obj: peak,
        baseX: px,
        side: pz < 0 ? 'north' : 'south',
        parallax: 0.28,
      });
    }

    // 7. Cross-Scene Echo: Carved stone Toro lanterns glowing among the snowy pines when lit in Zen Garden!
    const stoneMat = applyPS1VertexSnap(
      new THREE.MeshLambertMaterial({ map: this.textures.stoneMasonry, color: 0x9aa4ae })
    );
    const lanternGlowMat = new THREE.MeshBasicMaterial({ color: 0xffd07a });
    for (const lx of [-24, 78]) {
      const lantern = new THREE.Group();
      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.44, 0.25, 6), stoneMat);
      base.position.y = 0.12;
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, 1.0, 6), stoneMat);
      shaft.position.y = 0.75;
      const firebox = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.38, 0.38), lanternGlowMat);
      firebox.position.y = 1.45;
      const cap = new THREE.Mesh(new THREE.ConeGeometry(0.62, 0.4, 6), stoneMat);
      cap.position.y = 1.85;
      const glow = new THREE.PointLight(0xffa848, 5.2, 16, 1.4);
      glow.position.y = 1.45;
      const halo = createLightHalo(0xffbe64, 3.1, 0.6);
      halo.position.y = 1.45;
      const pool = createGroundLightPool(0xffa848, 4.2, 4.2, 0.28);
      pool.position.y = 0.08;
      lantern.add(base, shaft, firebox, cap, glow, halo, pool);
      lantern.position.set(lx, 0, -10.5);
      lantern.visible = false;
      this.ridingSceneryGroup.add(lantern);
      this.zenEchoLanterns.push(lantern);
      this.ridingProps.push({ obj: lantern, baseX: lx, side: 'north', sweepColor: 0xffb858 });
    }
  }

  private createWinterBirch(scale: number): THREE.Group {
    const birchMat = applyPS1VertexSnap(
      new THREE.MeshLambertMaterial({ color: 0xcbd5e2 })
    );
    const branchMat = applyPS1VertexSnap(
      new THREE.MeshLambertMaterial({ color: 0x424d5c })
    );
    const tree = new THREE.Group();
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.16, 7.2, 5), birchMat);
    trunk.position.y = 3.6;
    tree.add(trunk);
    for (const [y, ry, rz] of [
      [4.2, 0.4, 0.55],
      [5.1, 2.3, -0.5],
      [5.8, 4.1, 0.45],
      [6.4, 1.2, -0.4],
    ] as const) {
      const limb = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.05, 2.1, 4), branchMat);
      limb.position.y = y;
      limb.rotation.set(0, ry, rz);
      tree.add(limb);
    }
    tree.scale.setScalar(scale);
    return tree;
  }

  private createSnowyPine(scale: number): THREE.Group {
    const barkMat = applyPS1VertexSnap(
      new THREE.MeshLambertMaterial({ map: this.textures.pineBark, color: 0x695a50 })
    );
    const pineMat = applyPS1VertexSnap(
      new THREE.MeshLambertMaterial({ map: this.textures.pineNeedles, color: 0x3b5856 })
    );
    const snowMat = applyPS1VertexSnap(
      new THREE.MeshLambertMaterial({ color: 0xc2d4ea })
    );

    const tree = new THREE.Group();
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.3, 2.8, 5), barkMat);
    trunk.position.y = 1.4;
    tree.add(trunk);

    const tiers: [number, number, number][] = [
      [2.1, 3.2, 3.2],
      [1.6, 2.9, 4.9],
      [1.05, 2.4, 6.4],
    ];
    for (const [r, h, y] of tiers) {
      const foliage = new THREE.Mesh(new THREE.ConeGeometry(r, h, 6), pineMat);
      foliage.position.y = y;
      // Frosted snow-draped cap resting on top of each pine bough tier
      const snowCap = new THREE.Mesh(new THREE.ConeGeometry(r * 0.78, h * 0.45, 6), snowMat);
      snowCap.position.y = y + h * 0.28;
      tree.add(foliage, snowCap);
    }

    tree.scale.setScalar(scale);
    return tree;
  }
}
