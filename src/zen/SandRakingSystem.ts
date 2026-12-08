import * as THREE from 'three';
import type { AdaptiveAudioEngine } from '../audio/AdaptiveAudioEngine';
import type { FirstPersonController } from '../core/FirstPersonController';
import type { InputState } from '../input/types';
import { applyPS1VertexSnap } from '../rendering/PS1Material';
import type { ZenGardenScene } from '../scenes/ZenGardenScene';

export interface RakeHudSnapshot {
  equipped: boolean;
  raking: boolean;
  statusPrompt: string;
}

export interface RakeEvents {
  onZenResonance: (whisper: string) => void;
}

const ZEN_WHISPERS = [
  'The white gravel remembers every circle you trace, even after the fog settles.',
  'A wooden rake dragging slowly over stone sounds almost like a distant tide.',
  'Somewhere beyond the cedar gate, a lake is still reflecting one lit window.',
  'Even parallel lines bend gently when they meet an older stone.',
];

/**
 * First-person tactile wooden Zen Rake system for Scene 02 (The Liminal Zen Garden).
 * - [F] equips/stows the low-poly 3D wooden rake
 * - Hold Left-Click over sand to carve 5 crisp parallel grooves in real time
 * - Hold Right-Click (or press Q) over sand to flip the rake and smooth sand flat
 */
export class SandRakingSystem {
  public equipped = false;

  private readonly camera: THREE.PerspectiveCamera;
  private readonly scene: ZenGardenScene;
  private readonly audio: AdaptiveAudioEngine;
  private readonly events: RakeEvents;

  private readonly rakePivot: THREE.Group;
  private readonly cursorRing: THREE.Mesh;
  private readonly raycaster = new THREE.Raycaster();
  private readonly centerNdc = new THREE.Vector2(0, 0);

  private isRaking = false;
  private lastHit: THREE.Vector3 | null = null;
  private soundAccum = 0;
  private zenDistanceAccum = 0;
  private whisperCount = 0;
  private strokePush = 0;
  private smoothFlip = 0;

  constructor(
    camera: THREE.PerspectiveCamera,
    scene: ZenGardenScene,
    audio: AdaptiveAudioEngine,
    events: RakeEvents
  ) {
    this.camera = camera;
    this.scene = scene;
    this.audio = audio;
    this.events = events;

    // 1. Build low-poly 3D Wooden Zen Rake anchored to lower-right of camera
    this.rakePivot = new THREE.Group();
    this.rakePivot.position.set(0.3, -0.24, -0.38);
    this.rakePivot.visible = false;

    const bambooMat = applyPS1VertexSnap(new THREE.MeshLambertMaterial({ color: 0xa48556 }));
    const headMat = applyPS1VertexSnap(new THREE.MeshLambertMaterial({ color: 0x7c5f3d }));

    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.024, 1.48, 6), bambooMat);
    handle.rotation.x = Math.PI / 2;
    handle.position.z = -0.68;
    this.rakePivot.add(handle);

    const crossbar = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.045, 0.055), headMat);
    crossbar.position.set(0, -0.02, -1.42);
    this.rakePivot.add(crossbar);

    // 5 crisp wooden rake tines pointing downward
    for (let i = -2; i <= 2; i++) {
      const tine = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.14, 0.028), bambooMat);
      tine.position.set(i * 0.11, -0.095, -1.42);
      this.rakePivot.add(tine);
    }

    const rakeFill = new THREE.PointLight(0x9ab0c8, 0.42, 2.0, 2.0);
    rakeFill.position.set(-0.15, 0.2, -0.3);
    this.rakePivot.add(rakeFill);

    this.camera.add(this.rakePivot);

    // 2. Subtle floating ring showing where the rake touches the sand bed
    const ringGeo = new THREE.RingGeometry(0.24, 0.3, 16);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xf1b972,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.cursorRing = new THREE.Mesh(ringGeo, ringMat);
    this.cursorRing.visible = false;
    this.scene.scene.add(this.cursorRing);
  }

  public setActive(active: boolean): void {
    if (!active) {
      this.equipped = false;
      this.isRaking = false;
      this.lastHit = null;
      this.rakePivot.visible = false;
      this.cursorRing.visible = false;
    }
  }

  public update(
    dt: number,
    elapsed: number,
    input: InputState,
    player: FirstPersonController
  ): RakeHudSnapshot {
    if (input.toggleRodPressed) {
      this.equipped = !this.equipped;
      this.rakePivot.visible = this.equipped;
      this.audio.playUiClick();
      if (!this.equipped) {
        this.isRaking = false;
        this.lastHit = null;
        this.cursorRing.visible = false;
      }
    }

    // Raycast from camera center onto the courtyard sand bed
    this.raycaster.setFromCamera(this.centerNdc, this.camera);
    const hits = this.raycaster.intersectObject(this.scene.sandMesh, false);
    const hitPoint = hits.length > 0 && hits[0].distance < 5.6 ? hits[0].point : null;

    // Seamless auto-equip if player clicks directly on the sand bed while standing in courtyard
    if (!this.equipped && input.primaryPressed && hitPoint && !player.isSitting()) {
      this.equipped = true;
      this.rakePivot.visible = true;
      this.audio.playUiClick();
    }

    const smoothMode = input.secondaryHeld || input.secondaryPressed;
    const rakingNow = this.equipped && Boolean(hitPoint) && (input.primaryHeld || smoothMode);

    if (this.equipped && hitPoint) {
      this.cursorRing.visible = true;
      this.cursorRing.position.set(hitPoint.x, 0.055, hitPoint.z);
      const ringMat = this.cursorRing.material as THREE.MeshBasicMaterial;
      ringMat.color.setHex(smoothMode ? 0x9bc4e2 : 0xf1b972);
      ringMat.opacity = rakingNow ? 0.68 : 0.34;
    } else {
      this.cursorRing.visible = false;
    }

    if (rakingNow && hitPoint) {
      this.isRaking = true;
      if (this.lastHit) {
        const moved = this.scene.carveRakeStroke(
          this.lastHit.x,
          this.lastHit.z,
          hitPoint.x,
          hitPoint.z,
          smoothMode
        );
        if (moved > 0.008) {
          this.soundAccum += moved;
          if (!smoothMode) {
            this.zenDistanceAccum += moved;
          }
          if (this.soundAccum > 0.14) {
            this.soundAccum = 0;
            this.audio.playSandRakeStroke(Math.min(1, moved * 6));
          }
          // Every ~12 meters of peaceful raking rings a gentle harmonic wind chime & whisper
          if (this.zenDistanceAccum > 12.0) {
            this.zenDistanceAccum = 0;
            this.audio.playZenChime(this.whisperCount);
            const whisper = ZEN_WHISPERS[this.whisperCount % ZEN_WHISPERS.length];
            this.whisperCount++;
            this.events.onZenResonance(whisper);
          }
        }
      } else if (smoothMode) {
        this.scene.carveRakeStroke(hitPoint.x - 0.14, hitPoint.z, hitPoint.x + 0.14, hitPoint.z, true);
        this.audio.playSandRakeStroke(0.5);
      }
      this.lastHit = hitPoint.clone();
      this.strokePush = THREE.MathUtils.lerp(this.strokePush, 1.0, Math.min(1, dt * 8));
      this.smoothFlip = THREE.MathUtils.lerp(this.smoothFlip, smoothMode ? 1.0 : 0.0, Math.min(1, dt * 10));
    } else {
      this.isRaking = false;
      this.lastHit = null;
      this.strokePush = THREE.MathUtils.lerp(this.strokePush, 0.0, Math.min(1, dt * 6));
      this.smoothFlip = THREE.MathUtils.lerp(this.smoothFlip, 0.0, Math.min(1, dt * 8));
    }

    // Gentle 3D wooden rake sway, dip, and flip-over animation when smoothing
    if (this.rakePivot.visible) {
      const swayX = Math.sin(elapsed * 1.3) * 0.014;
      const swayY = Math.cos(elapsed * 1.1) * 0.01;
      const rakeOsc = this.isRaking ? Math.sin(elapsed * 7.0) * 0.035 : 0;
      this.rakePivot.position.set(0.3, -0.24 - this.strokePush * 0.08, -0.38 - this.strokePush * 0.12);
      this.rakePivot.rotation.set(
        0.16 - this.strokePush * 0.34 + swayY + rakeOsc,
        0.14 + swayX,
        -0.06 + this.smoothFlip * Math.PI
      );
    }

    let statusPrompt = '';
    if (!this.equipped) {
      statusPrompt = hitPoint ? '[F] Ready wooden rake  ·  [Click] Rake the sand' : '';
    } else if (this.isRaking) {
      statusPrompt = smoothMode ? 'Smoothing the gravel flat...' : 'Raking the moonlit gravel...';
    } else if (hitPoint) {
      statusPrompt = 'Hold [Click] Rake grooves  ·  Hold [Right-Click / Q] Smooth flat  ·  [F] Stow';
    } else {
      statusPrompt = 'Look down at the white gravel bed to rake  ·  [F] Stow rake';
    }

    return {
      equipped: this.equipped,
      raking: this.isRaking,
      statusPrompt,
    };
  }

  public dispose(): void {
    this.camera.remove(this.rakePivot);
  }
}
