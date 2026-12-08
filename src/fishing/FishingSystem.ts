import * as THREE from 'three';
import type { AdaptiveAudioEngine } from '../audio/AdaptiveAudioEngine';
import type { FirstPersonController } from '../core/FirstPersonController';
import type { MemoryStore } from '../core/MemoryStore';
import type { FishDefinition, LiminalScene, RelicDefinition } from '../core/types';
import type { InputState } from '../input/types';
import type { PS1Pipeline } from '../rendering/PS1Pipeline';
import { applyPS1VertexSnap } from '../rendering/PS1Material';
import { createProceduralTextures, type TextureBundle } from '../rendering/ProceduralTextures';
import { FISH_CATALOG, RELIC_CATALOG } from './catalog';
import { buildFishMesh, buildRelicMesh } from './RelicModels';

export type FishingPhase =
  | 'stowed'
  | 'ready'
  | 'casting'
  | 'flying'
  | 'waiting'
  | 'biting'
  | 'reeling'
  | 'inspecting';

export type CatchOutcome =
  | { kind: 'fish'; fish: FishDefinition }
  | { kind: 'relic'; relic: RelicDefinition; isNew: boolean };

export interface FishingHudSnapshot {
  phase: FishingPhase;
  chargeRatio: number;
  reelProgress: number;
  statusPrompt: string;
  activeCatch: CatchOutcome | null;
}

export interface FishingEvents {
  onRelicSurfaced: (relic: RelicDefinition, isNew: boolean) => void;
  onNotice: (text: string) => void;
}

/**
 * Tactile first-person fishing system:
 * - Low-poly 3D fishing rod attached to camera view
 * - Dynamic catenary fishing line + faintly glowing bobber on the dark water
 * - Contemplative wait -> subtle nibble -> decisive bite -> weighted reel
 * - 3D close-up inspection for quiet lake fish and haunting Memory Relics
 */
export class FishingSystem {
  public phase: FishingPhase = 'stowed';

  private readonly camera: THREE.PerspectiveCamera;
  private readonly scene: LiminalScene;
  private readonly audio: AdaptiveAudioEngine;
  private readonly memory: MemoryStore;
  private readonly pipeline: PS1Pipeline;
  private readonly events: FishingEvents;
  private readonly textures: TextureBundle;

  // 3D first-person rod & inspection mount attached to camera
  private readonly rodPivot: THREE.Group;
  private readonly rodTipLocal = new THREE.Vector3(0, 0, -1.72);
  private readonly inspectMount: THREE.Group;
  private readonly inspectLight: THREE.PointLight;
  private inspectObject: THREE.Group | null = null;

  // World-space bobber & catenary line
  private readonly bobberGroup: THREE.Group;
  private readonly bobberGlowLight: THREE.PointLight;
  private readonly lineGeometry: THREE.BufferGeometry;
  private readonly lineMesh: THREE.Line;
  private readonly linePoints: THREE.Vector3[] = [];
  private readonly lineSegmentCount = 14;

  // Dynamic state variables
  private chargeRatio = 0;
  private castStartPos = new THREE.Vector3();
  private castTargetPos = new THREE.Vector3();
  private flightT = 0;
  private bobberPos = new THREE.Vector3();
  private waitTimer = 0;
  private nibbleTimer = 0;
  private nibblesLeft = 0;
  private biteWindowTimer = 0;
  private reelProgress = 0;
  private reelClickAccum = 0;
  private reelTrailAccum = 0;
  private pendingCatch: CatchOutcome | null = null;
  private activeCatch: CatchOutcome | null = null;
  private rodBend = 0;
  private inspectAge = 0;

  constructor(
    camera: THREE.PerspectiveCamera,
    scene: LiminalScene,
    audio: AdaptiveAudioEngine,
    memory: MemoryStore,
    pipeline: PS1Pipeline,
    events: FishingEvents
  ) {
    this.camera = camera;
    this.scene = scene;
    this.audio = audio;
    this.memory = memory;
    this.pipeline = pipeline;
    this.events = events;
    this.textures = createProceduralTextures();

    // 1. Build low-poly 3D fishing rod anchored clearly in lower-right foreground of camera
    this.rodPivot = new THREE.Group();
    this.rodPivot.position.set(0.28, -0.22, -0.34);
    this.rodPivot.visible = false;

    const corkMat = applyPS1VertexSnap(new THREE.MeshLambertMaterial({ color: 0x99734c }));
    const shaftMat = applyPS1VertexSnap(new THREE.MeshLambertMaterial({ color: 0x7b6346 }));
    const brassMat = applyPS1VertexSnap(new THREE.MeshLambertMaterial({ color: 0xd0a85c }));
    const tipMat = new THREE.MeshBasicMaterial({ color: 0xd9c79e });

    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.032, 0.36, 6), corkMat);
    handle.rotation.x = Math.PI / 2;
    handle.position.z = 0.06;
    this.rodPivot.add(handle);

    const reel = new THREE.Mesh(new THREE.CylinderGeometry(0.044, 0.044, 0.055, 7), brassMat);
    reel.rotation.z = Math.PI / 2;
    reel.position.set(-0.025, -0.036, -0.11);
    this.rodPivot.add(reel);

    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.022, 1.66, 6), shaftMat);
    shaft.rotation.x = Math.PI / 2;
    shaft.position.z = -0.88;
    this.rodPivot.add(shaft);

    // Subtle pale tip ferrule so the rod silhouette reads cleanly against dark misty water
    const tipCap = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.09, 5), tipMat);
    tipCap.rotation.x = Math.PI / 2;
    tipCap.position.z = -1.69;
    this.rodPivot.add(tipCap);

    // Brass guide rings along the rod
    for (const gz of [-0.45, -0.88, -1.3, -1.66]) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.018, 0.004, 4, 6), brassMat);
      ring.position.set(0, -0.02, gz);
      this.rodPivot.add(ring);
    }

    // Gentle local fill light on held rod so it stays legible in dark moonlight
    const rodFill = new THREE.PointLight(0x889fb8, 0.45, 2.2, 2.0);
    rodFill.position.set(-0.18, 0.22, -0.25);
    this.rodPivot.add(rodFill);

    this.camera.add(this.rodPivot);

    // 2. Build close-up Catch Inspection mount in front of camera
    this.inspectMount = new THREE.Group();
    this.inspectMount.position.set(0, -0.04, -0.64);
    this.inspectMount.visible = false;
    this.inspectLight = new THREE.PointLight(0xffcb88, 1.8, 2.4, 1.5);
    this.inspectLight.position.set(0.22, 0.25, 0.35);
    this.inspectMount.add(this.inspectLight);
    this.camera.add(this.inspectMount);

    // 3. World-space faintly glowing red-and-cream bobber
    this.bobberGroup = new THREE.Group();
    this.bobberGroup.visible = false;
    const redHalf = new THREE.Mesh(
      new THREE.SphereGeometry(0.058, 7, 5, 0, Math.PI * 2, 0, Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0xd44b38 })
    );
    const whiteHalf = new THREE.Mesh(
      new THREE.SphereGeometry(0.058, 7, 5, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0xdad2be })
    );
    const stem = new THREE.Mesh(
      new THREE.CylinderGeometry(0.008, 0.008, 0.14, 4),
      new THREE.MeshBasicMaterial({ color: 0xffd288 })
    );
    stem.position.y = 0.06;
    this.bobberGroup.add(redHalf, whiteHalf, stem);

    this.bobberGlowLight = new THREE.PointLight(0xff7f4a, 0.85, 3.2, 2.0);
    this.bobberGlowLight.position.set(0, 0.12, 0);
    this.bobberGroup.add(this.bobberGlowLight);
    this.scene.scene.add(this.bobberGroup);

    // 4. World-space catenary fishing line
    for (let i = 0; i <= this.lineSegmentCount; i++) {
      this.linePoints.push(new THREE.Vector3());
    }
    this.lineGeometry = new THREE.BufferGeometry().setFromPoints(this.linePoints);
    const lineMat = new THREE.LineBasicMaterial({
      color: 0xaab7c4,
      transparent: true,
      opacity: 0.65,
    });
    this.lineMesh = new THREE.Line(this.lineGeometry, lineMat);
    this.lineMesh.visible = false;
    this.lineMesh.frustumCulled = false;
    this.scene.scene.add(this.lineMesh);
  }

  public isBusy(): boolean {
    return this.phase !== 'stowed' && this.phase !== 'ready';
  }

  public forceStow(): void {
    if (this.inspectObject) {
      this.inspectMount.remove(this.inspectObject);
      this.inspectObject = null;
    }
    this.inspectMount.visible = false;
    this.activeCatch = null;
    this.pendingCatch = null;
    this.phase = 'stowed';
    this.rodPivot.visible = false;
    this.bobberGroup.visible = false;
    this.lineMesh.visible = false;
    this.chargeRatio = 0;
    this.reelProgress = 0;
    this.audio.setFishingFocus(false);
  }

  public update(
    dt: number,
    elapsed: number,
    input: InputState,
    player: FirstPersonController
  ): FishingHudSnapshot {
    const canFishHere = player.lastWalkable.onDock || player.isSitting();

    // Toggle rod equip/stow with [F]
    if (input.toggleRodPressed && this.phase !== 'inspecting') {
      if (this.phase === 'stowed') {
        this.equipRod();
      } else {
        this.stowRod();
      }
    }

    // Auto-stow gently if player walks far inland away from dock while ready
    if (this.phase === 'ready' && !player.lastWalkable.onDock && player.position.z > 4.2) {
      this.stowRod();
    }

    // Allow clicking while standing on the dock near water to ready rod seamlessly
    if (
      this.phase === 'stowed' &&
      input.primaryPressed &&
      canFishHere &&
      player.lastWalkable.nearWater
    ) {
      this.equipRod();
    }

    // Update phase state machine
    switch (this.phase) {
      case 'stowed':
        player.setMovementLocked(false);
        player.setCameraSway(0);
        this.audio.setFishingFocus(false);
        break;

      case 'ready':
        player.setMovementLocked(false);
        player.setCameraSway(0);
        this.audio.setFishingFocus(false);
        this.rodBend = THREE.MathUtils.lerp(this.rodBend, 0, Math.min(1, dt * 6));

        if (input.secondaryPressed) {
          this.stowRod();
        } else if (input.primaryHeld && canFishHere) {
          this.phase = 'casting';
          this.chargeRatio = 0.08;
        } else if (input.primaryPressed && !canFishHere) {
          this.events.onNotice('Walk onto the wooden dock to cast your line.');
        }
        break;

      case 'casting':
        player.setMovementLocked(true);
        this.chargeRatio = Math.min(1, this.chargeRatio + dt * 0.92);
        this.rodBend = -this.chargeRatio * 0.42;

        if (input.secondaryPressed) {
          this.phase = 'ready';
          this.chargeRatio = 0;
        } else if (!input.primaryHeld || input.primaryReleased) {
          this.launchCast(player);
        }
        break;

      case 'flying':
        player.setMovementLocked(true);
        this.flightT += dt * 1.45;
        this.rodBend = THREE.MathUtils.lerp(this.rodBend, 0.12, Math.min(1, dt * 8));

        if (this.flightT >= 1) {
          this.bobberPos.copy(this.castTargetPos);
          this.bobberPos.y = this.scene.getWaterLevel();
          this.bobberGroup.position.copy(this.bobberPos);
          this.scene.spawnWaterRipple(this.bobberPos.x, this.bobberPos.z, 1.15);
          this.audio.playBobberPlop();
          this.enterWaitingState();
        } else {
          this.bobberPos.lerpVectors(this.castStartPos, this.castTargetPos, this.flightT);
          // Smooth parabolic cast arc
          this.bobberPos.y += Math.sin(this.flightT * Math.PI) * (2.2 + this.chargeRatio * 1.4);
          this.bobberGroup.position.copy(this.bobberPos);
        }
        break;

      case 'waiting':
        player.setMovementLocked(true);
        this.audio.setFishingFocus(true);
        this.rodBend = THREE.MathUtils.lerp(this.rodBend, 0.04, Math.min(1, dt * 4));

        // Gentle contemplative bobbing on the dark waves
        this.bobberGroup.position.set(
          this.bobberPos.x + Math.sin(elapsed * 0.9) * 0.04,
          this.scene.getWaterLevel() + Math.sin(elapsed * 2.1) * 0.025,
          this.bobberPos.z + Math.cos(elapsed * 0.75) * 0.04
        );

        // Allow early retrieval
        if (input.secondaryPressed || input.primaryPressed) {
          this.audio.playWaterSplash(0.12);
          this.returnToReady();
          break;
        }

        // Countdown to subtle nibbles & bite
        this.waitTimer -= dt;
        if (this.waitTimer <= 0) {
          if (this.nibblesLeft > 0) {
            this.nibbleTimer -= dt;
            if (this.nibbleTimer <= 0) {
              this.nibblesLeft--;
              this.nibbleTimer = 1.1 + Math.random() * 1.1;
              // Soft tease dip
              this.bobberGroup.position.y -= 0.055;
              this.scene.spawnWaterRipple(this.bobberPos.x, this.bobberPos.z, 0.55);
              this.audio.playBiteTug(false);
            }
          } else {
            this.triggerBite();
          }
        }
        break;

      case 'biting': {
        player.setMovementLocked(true);
        this.biteWindowTimer -= dt;
        const isRelic = this.pendingCatch?.kind === 'relic';

        // Decisive bobber dip under the black surface
        this.bobberGroup.position.set(
          this.bobberPos.x + Math.sin(elapsed * 18) * (isRelic ? 0.015 : 0.045),
          this.scene.getWaterLevel() - 0.075 + Math.sin(elapsed * 14) * 0.02,
          this.bobberPos.z + Math.cos(elapsed * 16) * (isRelic ? 0.015 : 0.045)
        );
        this.rodBend = THREE.MathUtils.lerp(this.rodBend, isRelic ? 0.32 : 0.25, Math.min(1, dt * 10));
        player.setCameraSway(Math.sin(elapsed * 10) * 0.25);

        if (input.primaryPressed || input.primaryHeld) {
          this.phase = 'reeling';
          this.reelProgress = 0;
          this.reelClickAccum = 0;
          this.reelTrailAccum = 0;
          this.audio.playWaterSplash(0.22);
          this.scene.spawnWaterRipple(this.bobberPos.x, this.bobberPos.z, 1.2);
        } else if (this.biteWindowTimer <= 0) {
          // Missed window gently returns to waiting
          this.events.onNotice('Something slipped back beneath the surface...');
          this.enterWaitingState(true);
        }
        break;
      }

      case 'reeling': {
        player.setMovementLocked(true);
        const isRelic = this.pendingCatch?.kind === 'relic';
        const pullSpeed = isRelic ? 0.29 : 0.44; // Relics feel heavy, dead-weight & eerie!

        if (input.secondaryPressed) {
          this.returnToReady();
          break;
        }

        if (input.primaryHeld) {
          this.reelProgress = Math.min(1, this.reelProgress + dt * pullSpeed);
          this.rodBend = THREE.MathUtils.lerp(this.rodBend, isRelic ? 0.56 : 0.42, Math.min(1, dt * 7));
          player.setCameraSway(Math.sin(elapsed * (isRelic ? 3.5 : 8.5)) * (isRelic ? 0.3 : 0.48));

          this.reelClickAccum += dt;
          if (this.reelClickAccum > (isRelic ? 0.14 : 0.095)) {
            this.reelClickAccum = 0;
            this.audio.playReelClick();
          }

          this.reelTrailAccum += dt;
          if (this.reelTrailAccum > 0.36) {
            this.reelTrailAccum = 0;
            this.scene.spawnWaterRipple(this.bobberGroup.position.x, this.bobberGroup.position.z, 0.65);
          }
        } else {
          // Gentle slack if player pauses reeling
          this.reelProgress = Math.max(0, this.reelProgress - dt * 0.06);
          this.rodBend = THREE.MathUtils.lerp(this.rodBend, 0.16, Math.min(1, dt * 5));
          player.setCameraSway(0);
        }

        // Draw bobber smoothly back toward dock tip below rod
        const dockPullTarget = new THREE.Vector3(player.position.x, this.scene.getWaterLevel(), player.position.z - 1.5);
        this.bobberGroup.position.lerpVectors(this.bobberPos, dockPullTarget, this.reelProgress);
        const wiggle = isRelic ? 0.02 : Math.sin(elapsed * 12) * 0.12 * (1 - this.reelProgress);
        this.bobberGroup.position.x += wiggle;
        this.bobberGroup.position.y = this.scene.getWaterLevel() - 0.03;

        if (this.reelProgress >= 1) {
          this.finishCatch();
        }
        break;
      }

      case 'inspecting':
        player.setMovementLocked(true);
        player.setCameraSway(0);
        this.inspectAge += dt;

        if (this.inspectObject) {
          this.inspectObject.rotation.y = elapsed * 0.85;
          this.inspectObject.position.y = Math.sin(elapsed * 2.1) * 0.015;
          // Subtle living tail wiggle on fish
          const tail = this.inspectObject.getObjectByName('tail');
          if (tail) {
            tail.rotation.y = Math.sin(elapsed * 7.5) * 0.32;
          }
        }

        // Wait a short beat (0.45s) so releasing the reel button doesn't instantly dismiss catch
        if (this.inspectAge > 0.45 && this.activeCatch) {
          if (this.activeCatch.kind === 'fish') {
            if (input.primaryPressed || input.interactPressed) {
              // Keep in dock bucket
              this.memory.recordFishCaught();
              this.scene.addFishToBucket?.(this.activeCatch.fish.bodyColor);
              this.audio.playWaterSplash(0.16);
              this.events.onNotice(`Placed ${this.activeCatch.fish.name} in the dock bucket.`);
              this.clearInspectAndReturn();
            } else if (input.secondaryPressed) {
              // Release quietly back into the black lake
              this.memory.recordFishCaught();
              this.audio.playWaterSplash(0.28);
              this.scene.spawnWaterRipple(player.position.x, player.position.z - 2.2, 1.3);
              this.events.onNotice(`Released ${this.activeCatch.fish.name} back into the dark water.`);
              this.clearInspectAndReturn();
            }
          } else {
            // Memory Relic: any confirm/secondary tucks it into the Pocket Tape Deck
            if (input.primaryPressed || input.interactPressed || input.secondaryPressed) {
              this.audio.playUiClick();
              this.clearInspectAndReturn();
            }
          }
        }
        break;
    }

    // Animate first-person fishing rod pose (angled upward & gently inward over the lake)
    if (this.rodPivot.visible) {
      const idleSwayX = Math.sin(elapsed * 1.4) * 0.012;
      const idleSwayY = Math.cos(elapsed * 1.1) * 0.01;
      this.rodPivot.rotation.x = 0.24 - this.rodBend + idleSwayY;
      this.rodPivot.rotation.y = 0.18 + idleSwayX;
      this.rodPivot.rotation.z = -0.08;
    }

    // Update catenary fishing line vertices
    if (this.lineMesh.visible) {
      this.updateFishingLine(elapsed);
    }

    return {
      phase: this.phase,
      chargeRatio: this.chargeRatio,
      reelProgress: this.reelProgress,
      statusPrompt: this.buildStatusPrompt(canFishHere, player.lastWalkable.nearWater),
      activeCatch: this.activeCatch,
    };
  }

  public dispose(): void {
    this.textures.dispose();
    this.lineGeometry.dispose();
  }

  private equipRod(): void {
    this.phase = 'ready';
    this.rodPivot.visible = true;
    this.audio.playUiClick();
  }

  private stowRod(): void {
    this.phase = 'stowed';
    this.rodPivot.visible = false;
    this.bobberGroup.visible = false;
    this.lineMesh.visible = false;
    this.chargeRatio = 0;
    this.audio.setFishingFocus(false);
    this.audio.playUiClick();
  }

  private returnToReady(): void {
    this.phase = 'ready';
    this.bobberGroup.visible = false;
    this.lineMesh.visible = false;
    this.chargeRatio = 0;
    this.reelProgress = 0;
    this.pendingCatch = null;
    this.audio.setFishingFocus(false);
  }

  private launchCast(player: FirstPersonController): void {
    const forward = player.getForwardDirection(new THREE.Vector3());
    forward.y = 0;
    if (forward.lengthSq() < 0.001) {
      forward.set(0, 0, -1);
    }
    forward.normalize();

    const castDist = 5.0 + this.chargeRatio * 10.5;
    const targetX = player.position.x + forward.x * castDist;
    const targetZ = player.position.z + forward.z * castDist;

    if (!this.scene.isPointOverWater(targetX, targetZ)) {
      this.phase = 'ready';
      this.chargeRatio = 0;
      this.events.onNotice('Turn toward the dark lake water to cast.');
      return;
    }

    this.getRodTipWorldPosition(this.castStartPos);
    this.castTargetPos.set(targetX, this.scene.getWaterLevel(), targetZ);
    this.bobberPos.copy(this.castStartPos);
    this.bobberGroup.position.copy(this.castStartPos);
    this.bobberGroup.visible = true;
    this.lineMesh.visible = true;
    this.flightT = 0;
    this.phase = 'flying';
    this.memory.recordCast();
    this.audio.playCastWhoosh();
  }

  private enterWaitingState(afterMiss = false): void {
    this.phase = 'waiting';
    this.waitTimer = afterMiss ? 3.2 + Math.random() * 3.5 : 4.0 + Math.random() * 4.5;
    this.nibblesLeft = 1 + Math.floor(Math.random() * 2);
    this.nibbleTimer = 0.4;
  }

  private triggerBite(): void {
    this.pendingCatch = this.rollNextCatch();
    this.phase = 'biting';
    this.biteWindowTimer = 3.2;
    const isRelic = this.pendingCatch.kind === 'relic';
    this.audio.playBiteTug(isRelic);
    this.scene.spawnWaterRipple(this.bobberPos.x, this.bobberPos.z, isRelic ? 1.35 : 0.95);
  }

  private rollNextCatch(): CatchOutcome {
    const undiscovered = RELIC_CATALOG.filter((r) => !this.memory.hasRelic(r.id));
    const totalCaught = this.memory.getFishCaught() + this.memory.getDiscoveredRelics().length;

    // Pacing: guarantee a haunting Memory Relic by catch #2 at latest so players feel the magic quickly!
    let shouldRollRelic = false;
    if (undiscovered.length > 0) {
      if (totalCaught === 1 && this.memory.getDiscoveredRelics().length === 0) {
        shouldRollRelic = true;
      } else {
        shouldRollRelic = Math.random() < 0.44;
      }
    } else if (Math.random() < 0.12) {
      // Even after discovering all 6, occasionally dredge a faint echo relic
      const echo = RELIC_CATALOG[Math.floor(Math.random() * RELIC_CATALOG.length)];
      return { kind: 'relic', relic: echo, isNew: false };
    }

    if (shouldRollRelic && undiscovered.length > 0) {
      // Gently prioritize the Rusted Brass Key (#4) once the player has found at least 1 memory
      // so they can unlock and step inside the glowing cabin early in their session!
      const keyRelic = undiscovered.find((r) => r.id === 'motelKey');
      if (keyRelic && this.memory.getDiscoveredRelics().length >= 1) {
        return { kind: 'relic', relic: keyRelic, isNew: true };
      }
      // Pull next undiscovered relic in a gently evocative order (with slight variety)
      const pickIndex = undiscovered.length > 2 ? Math.floor(Math.random() * 2) : 0;
      const relic = undiscovered[pickIndex];
      return { kind: 'relic', relic, isNew: true };
    }

    const fish = FISH_CATALOG[Math.floor(Math.random() * FISH_CATALOG.length)];
    return { kind: 'fish', fish };
  }

  private finishCatch(): void {
    const outcome = this.pendingCatch ?? this.rollNextCatch();
    this.activeCatch = outcome;
    this.pendingCatch = null;
    this.phase = 'inspecting';
    this.inspectAge = 0;

    this.bobberGroup.visible = false;
    this.lineMesh.visible = false;
    this.rodPivot.visible = false;
    this.audio.setFishingFocus(false);
    this.audio.playWaterSplash(0.28);

    // Mount 3D object for close-up inspection
    if (this.inspectObject) {
      this.inspectMount.remove(this.inspectObject);
    }
    if (outcome.kind === 'fish') {
      this.inspectObject = buildFishMesh(outcome.fish);
      this.inspectLight.color.setHex(0xc8d8e8);
    } else {
      this.inspectObject = buildRelicMesh(outcome.relic.id, this.textures);
      this.inspectLight.color.setHex(0xffc072);
      const isNew = this.memory.discoverRelic(outcome.relic.id);
      this.activeCatch = { kind: 'relic', relic: outcome.relic, isNew };
      this.pipeline.pulseMemoryGlitch(1.0);
      this.audio.playRelicMemoryCue(outcome.relic.id);
      this.events.onRelicSurfaced(outcome.relic, isNew);
    }

    this.inspectMount.add(this.inspectObject);
    this.inspectMount.visible = true;
  }

  private clearInspectAndReturn(): void {
    if (this.inspectObject) {
      this.inspectMount.remove(this.inspectObject);
      this.inspectObject = null;
    }
    this.inspectMount.visible = false;
    this.activeCatch = null;
    this.rodPivot.visible = true;
    this.phase = 'ready';
  }

  private getRodTipWorldPosition(out: THREE.Vector3): THREE.Vector3 {
    this.rodPivot.updateWorldMatrix(true, false);
    out.copy(this.rodTipLocal);
    return this.rodPivot.localToWorld(out);
  }

  private updateFishingLine(elapsed: number): void {
    const start = this.getRodTipWorldPosition(new THREE.Vector3());
    const end = this.bobberGroup.position;
    const sag = this.phase === 'reeling' ? 0.08 : this.phase === 'biting' ? 0.04 : 0.45;

    for (let i = 0; i <= this.lineSegmentCount; i++) {
      const t = i / this.lineSegmentCount;
      const p = this.linePoints[i];
      p.lerpVectors(start, end, t);
      p.y -= Math.sin(t * Math.PI) * sag;
      if (this.phase === 'waiting') {
        p.x += Math.sin(elapsed * 1.4 + t * 4) * 0.012;
      }
    }
    this.lineGeometry.setFromPoints(this.linePoints);
  }

  private buildStatusPrompt(canFishHere: boolean, nearWater: boolean): string {
    switch (this.phase) {
      case 'stowed':
        return canFishHere && nearWater ? '[F] Ready fishing rod  ·  [Click] Cast out' : '';
      case 'ready':
        return canFishHere
          ? 'Hold [Click] to cast into the dark lake  ·  [Right-Click] Stow rod'
          : 'Walk onto the wooden dock to fish';
      case 'casting':
        return `Drawing back... ${Math.round(this.chargeRatio * 100)}% (Release to cast)`;
      case 'flying':
        return '';
      case 'waiting':
        return 'Watching the bobber drift...  ·  [Right-Click] Retrieve';
      case 'biting':
        return this.pendingCatch?.kind === 'relic'
          ? 'Something heavy caught the line — HOLD [Click] to pull up!'
          : 'A tug on the line! — HOLD [Click] to reel in!';
      case 'reeling':
        return `Reeling in... ${Math.round(this.reelProgress * 100)}%`;
      case 'inspecting':
        return '';
    }
  }
}
