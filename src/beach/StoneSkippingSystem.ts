import * as THREE from 'three';
import type { AdaptiveAudioEngine } from '../audio/AdaptiveAudioEngine';
import type { FirstPersonController } from '../core/FirstPersonController';
import type { InputState } from '../input/types';
import { applyPS1VertexSnap } from '../rendering/PS1Material';
import type { SunsetBeachScene } from '../scenes/SunsetBeachScene';

export interface StoneSkipEvents {
  onGoodSkip?: (bounces: number, lastPos: THREE.Vector3) => void;
  onSandWordsWashed?: () => void;
}

export interface StoneSkipHudSnapshot {
  equipped: boolean;
  charging: boolean;
  writing: boolean;
  statusPrompt: string;
}

interface ActiveStone {
  mesh: THREE.Mesh;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  bouncesLeft: number;
  bounceIndex: number;
}

/**
 * Tactile flat-stone skipping system for Scene 03 (The Infinite Sunset Beach).
 * - [F] readies/stows a smooth flat dark coastal pebble in hand
 * - Hold Left-Click to wind up, release to flick it skipping 3-6 times across the sunset waves!
 */
export class StoneSkippingSystem {
  public equipped = false;

  private readonly camera: THREE.PerspectiveCamera;
  private readonly scene: SunsetBeachScene;
  private readonly audio: AdaptiveAudioEngine;
  private readonly events: StoneSkipEvents;

  private readonly handPivot: THREE.Group;
  private readonly stoneGeo: THREE.CylinderGeometry;
  private readonly stoneMat: THREE.MeshLambertMaterial;
  private readonly activeStones: ActiveStone[] = [];
  private readonly raycaster = new THREE.Raycaster();
  private readonly centerNdc = new THREE.Vector2(0, 0);

  private charging = false;
  private charge = 0;
  private lastWriteHit: THREE.Vector3 | null = null;
  private writeSoundAccum = 0;

  constructor(
    camera: THREE.PerspectiveCamera,
    scene: SunsetBeachScene,
    audio: AdaptiveAudioEngine,
    events: StoneSkipEvents = {}
  ) {
    this.camera = camera;
    this.scene = scene;
    this.audio = audio;
    this.events = events;

    this.stoneGeo = new THREE.CylinderGeometry(0.055, 0.06, 0.022, 7);
    this.stoneMat = applyPS1VertexSnap(
      new THREE.MeshLambertMaterial({ color: 0x3b4048, flatShading: true })
    );

    // Held smooth flat beach stone in lower-right foreground
    this.handPivot = new THREE.Group();
    this.handPivot.position.set(0.28, -0.22, -0.44);
    this.handPivot.visible = false;

    const heldStone = new THREE.Mesh(this.stoneGeo, this.stoneMat);
    heldStone.rotation.z = 0.25;
    heldStone.rotation.x = 0.18;
    this.handPivot.add(heldStone);
    this.camera.add(this.handPivot);
  }

  public setActive(active: boolean): void {
    if (!active) {
      this.equipped = false;
      this.charging = false;
      this.charge = 0;
      this.handPivot.visible = false;
    }
  }

  public update(
    dt: number,
    elapsed: number,
    input: InputState,
    player: FirstPersonController
  ): StoneSkipHudSnapshot {
    if (input.toggleRodPressed) {
      this.equipped = !this.equipped;
      this.charging = false;
      this.charge = 0;
      this.handPivot.visible = this.equipped;
      this.audio.playUiClick();
    }

    // Auto-ready pebble if player clicks while facing out over the ocean (not looking down at wet sand)
    const forward = player.getForwardDirection(new THREE.Vector3());
    const facingOcean = forward.z < -0.2 && forward.y > -0.32;

    // Check whether player is aiming down at the wet sand writing patch (when pebble is NOT equipped)
    let sandWriteHit: THREE.Vector3 | null = null;
    if (!this.equipped && !player.isSitting()) {
      this.raycaster.setFromCamera(this.centerNdc, this.camera);
      const hits = this.raycaster.intersectObject(this.scene.sandWritingMesh, false);
      if (hits.length > 0 && hits[0].distance < 4.6) {
        sandWriteHit = hits[0].point;
      }
    }

    let writingNow = false;
    if (!this.equipped && sandWriteHit && input.primaryHeld) {
      writingNow = true;
      if (this.lastWriteHit) {
        const moved = this.scene.traceSandWriting(
          this.lastWriteHit.x,
          this.lastWriteHit.z,
          sandWriteHit.x,
          sandWriteHit.z
        );
        if (moved > 0.01) {
          this.writeSoundAccum += moved;
          if (this.writeSoundAccum > 0.2) {
            this.writeSoundAccum = 0;
            this.audio.playSandRakeStroke(0.35);
          }
        }
      } else {
        this.scene.traceSandWriting(
          sandWriteHit.x - 0.04,
          sandWriteHit.z,
          sandWriteHit.x + 0.04,
          sandWriteHit.z
        );
      }
      this.lastWriteHit = sandWriteHit.clone();
    } else {
      this.lastWriteHit = null;
    }

    if (!this.equipped && !sandWriteHit && input.primaryPressed && facingOcean && player.lastWalkable.nearWater) {
      this.equipped = true;
      this.handPivot.visible = true;
      this.audio.playUiClick();
    }

    if (this.equipped) {
      if (input.secondaryPressed) {
        this.equipped = false;
        this.charging = false;
        this.charge = 0;
        this.handPivot.visible = false;
        this.audio.playUiClick();
      } else if (input.primaryHeld) {
        this.charging = true;
        this.charge = Math.min(1, this.charge + dt * 1.15);
      } else if (this.charging && (!input.primaryHeld || input.primaryReleased)) {
        this.throwStone(player, this.charge);
        this.charging = false;
        this.charge = 0;
      }

      // Wind-up & idle bob animation on held flat stone
      this.handPivot.position.set(
        0.28 + this.charge * 0.14,
        -0.22 - this.charge * 0.05 + Math.sin(elapsed * 1.6) * 0.008,
        -0.44 + this.charge * 0.12
      );
      this.handPivot.rotation.z = this.charge * 0.45;
    }

    // Step flying/skipping stones across the glowing sunset waves
    for (let i = this.activeStones.length - 1; i >= 0; i--) {
      const st = this.activeStones[i];
      st.vel.y -= 9.2 * dt;
      st.pos.addScaledVector(st.vel, dt);
      st.mesh.position.copy(st.pos);
      st.mesh.rotation.y += dt * 16;

      if (st.pos.y <= this.scene.getWaterLevel()) {
        if (st.pos.z < 1.2 && st.bouncesLeft > 0) {
          // Crisp bounce skip across the ocean surface!
          st.pos.y = this.scene.getWaterLevel() + 0.02;
          st.vel.y = Math.max(1.35, Math.abs(st.vel.y) * 0.62);
          st.vel.x *= 0.84;
          st.vel.z *= 0.84;
          this.scene.spawnWaterRipple(st.pos.x, st.pos.z, 1.0 - st.bounceIndex * 0.12);
          this.audio.playStoneSkip(st.bounceIndex);
          st.bounceIndex++;
          st.bouncesLeft--;
        } else {
          // Final splash into the sunset surf
          if (st.pos.z < 1.2) {
            this.scene.spawnWaterRipple(st.pos.x, st.pos.z, 0.75);
            this.audio.playBobberPlop();
            if (st.bounceIndex >= 2) {
              this.events.onGoodSkip?.(st.bounceIndex, st.pos.clone());
            }
          }
          this.scene.scene.remove(st.mesh);
          this.activeStones.splice(i, 1);
        }
      }
    }

    let statusPrompt = '';
    if (!this.equipped) {
      if (writingNow) {
        statusPrompt = 'Tracing letters in the wet sand... (the next wave will take them)';
      } else if (sandWriteHit) {
        statusPrompt = 'Hold [Click] to write in the wet sand  ·  [F] Hold flat beach stone';
      } else if (facingOcean && player.lastWalkable.nearWater) {
        statusPrompt = '[F] Hold flat beach stone  ·  [Click] Skip across the waves';
      }
    } else if (this.charging) {
      statusPrompt = `Winding up flat stone... ${Math.round(this.charge * 100)}% (Release to skip!)`;
    } else {
      statusPrompt = 'Hold [Click] to skip a stone across the sunset waves  ·  [Right-Click] Drop';
    }

    return {
      equipped: this.equipped,
      charging: this.charging,
      writing: writingNow,
      statusPrompt,
    };
  }

  public dispose(): void {
    this.camera.remove(this.handPivot);
    this.stoneGeo.dispose();
    this.stoneMat.dispose();
  }

  private throwStone(player: FirstPersonController, power: number): void {
    const dir = player.getForwardDirection(new THREE.Vector3());
    // Flatten trajectory slightly for crisp low stone skips!
    dir.y = Math.max(-0.08, Math.min(0.14, dir.y * 0.45 + 0.04));
    dir.normalize();

    const speed = 10.5 + power * 9.5;
    const mesh = new THREE.Mesh(this.stoneGeo, this.stoneMat);
    const startPos = this.camera.position.clone().addScaledVector(dir, 0.7);
    startPos.y -= 0.25;
    mesh.position.copy(startPos);
    this.scene.scene.add(mesh);

    this.activeStones.push({
      mesh,
      pos: startPos,
      vel: dir.multiplyScalar(speed),
      bouncesLeft: 2 + Math.floor(power * 4.5), // 2..6 satisfying skips!
      bounceIndex: 0,
    });
    this.audio.playCastWhoosh();
  }
}
