import * as THREE from 'three';
import type { InputState } from '../input/types';
import type { LiminalScene, SurfaceType, WalkableResult } from './types';

export interface FootstepEvent {
  surface: SurfaceType;
  position: THREE.Vector3;
}

/**
 * First-person movement & look controller.
 * Strictly consumes normalized InputState so desktop & mobile controls are interchangeable.
 */
export class FirstPersonController {
  public readonly position = new THREE.Vector3();
  public yaw = 0;
  public pitch = 0;
  public lastWalkable: WalkableResult = {
    position: new THREE.Vector3(),
    surface: 'wood',
    onDock: true,
    nearWater: true,
    elevation: 0.72,
  };

  private readonly camera: THREE.PerspectiveCamera;
  private readonly velocity = new THREE.Vector2();
  private readonly eyeHeight = 1.62;
  private readonly walkSpeed = 2.45;
  private readonly acceleration = 11;
  private readonly damping = 9.5;
  private bobPhase = 0;
  private lastBobSign = 1;
  private smoothedElevation = 0.76;
  private swayOffset = 0;
  private movementLocked = false;
  private sitting = false;
  private sitAnchor = new THREE.Vector3();
  private standReturnPos = new THREE.Vector3();

  private onFootstep?: (event: FootstepEvent) => void;

  constructor(camera: THREE.PerspectiveCamera, onFootstep?: (event: FootstepEvent) => void) {
    this.camera = camera;
    this.onFootstep = onFootstep;
    this.camera.rotation.order = 'YXZ';
  }

  public spawn(position: THREE.Vector3, yaw: number, pitch: number, scene: LiminalScene): void {
    const constrained = scene.constrainPosition(position.clone());
    this.position.copy(constrained.position);
    this.lastWalkable = constrained;
    this.smoothedElevation = constrained.elevation;
    this.yaw = yaw;
    this.pitch = pitch;
    this.velocity.set(0, 0);
    this.sitting = false;
    this.syncCamera(0);
  }

  public setMovementLocked(locked: boolean): void {
    this.movementLocked = locked;
    if (locked) {
      this.velocity.set(0, 0);
    }
  }

  public setCameraSway(sway: number): void {
    this.swayOffset = sway;
  }

  public isSitting(): boolean {
    return this.sitting;
  }

  public toggleSit(anchor: THREE.Vector3, facingYaw: number, facingPitch?: number): boolean {
    if (this.sitting) {
      this.sitting = false;
      this.position.copy(this.standReturnPos);
      return false;
    }
    this.standReturnPos.copy(this.position);
    this.sitAnchor.copy(anchor);
    this.sitting = true;
    this.velocity.set(0, 0);
    this.yaw = facingYaw;
    if (facingPitch !== undefined) {
      this.pitch = facingPitch;
    }
    return true;
  }

  public update(dt: number, elapsed: number, input: InputState, scene: LiminalScene): void {
    // Always allow smooth looking (even when sitting or casting)
    this.yaw -= input.lookDeltaX;
    this.pitch = Math.max(-1.28, Math.min(1.25, this.pitch - input.lookDeltaY));

    // Auto-stand if player pushes movement keys while sitting
    if (this.sitting && (Math.abs(input.moveX) > 0.25 || Math.abs(input.moveY) > 0.25)) {
      this.sitting = false;
      this.position.copy(this.standReturnPos);
    }

    if (this.sitting) {
      this.position.lerp(this.sitAnchor, Math.min(1, dt * 6));
      this.syncCamera(elapsed);
      return;
    }

    // Horizontal movement in camera yaw space
    const forwardX = -Math.sin(this.yaw);
    const forwardZ = -Math.cos(this.yaw);
    const rightX = Math.cos(this.yaw);
    const rightZ = -Math.sin(this.yaw);

    let desiredVx = 0;
    let desiredVz = 0;

    if (!this.movementLocked) {
      desiredVx = (forwardX * input.moveY + rightX * input.moveX) * this.walkSpeed;
      desiredVz = (forwardZ * input.moveY + rightZ * input.moveX) * this.walkSpeed;
    }

    const blend = Math.min(1, dt * (Math.hypot(desiredVx, desiredVz) > 0.05 ? this.acceleration : this.damping));
    this.velocity.x += (desiredVx - this.velocity.x) * blend;
    this.velocity.y += (desiredVz - this.velocity.y) * blend;

    const candidate = this.position.clone();
    candidate.x += this.velocity.x * dt;
    candidate.z += this.velocity.y * dt;

    const constrained = scene.constrainPosition(candidate);
    const movedDist = Math.hypot(
      constrained.position.x - this.position.x,
      constrained.position.z - this.position.z
    );
    this.position.copy(constrained.position);
    this.lastWalkable = constrained;
    this.smoothedElevation += (constrained.elevation - this.smoothedElevation) * Math.min(1, dt * 13);

    // Gentle footstep cadence tied to real traveled distance
    if (movedDist > 0.0008 && !this.movementLocked) {
      this.bobPhase += movedDist * 3.1;
      const sine = Math.sin(this.bobPhase);
      if (this.lastBobSign >= 0 && sine < 0) {
        this.onFootstep?.({
          surface: constrained.surface,
          position: this.position.clone(),
        });
      }
      this.lastBobSign = sine;
    } else {
      // Gently return bob phase toward rest
      this.bobPhase += dt * 0.65;
    }

    this.syncCamera(elapsed);
  }

  public getForwardDirection(out = new THREE.Vector3()): THREE.Vector3 {
    this.camera.getWorldDirection(out);
    return out;
  }

  /**
   * Free-look seated ride mode (used while gliding across Dark Lake in the wooden rowboat).
   */
  public rideSeat(seatEyePos: THREE.Vector3, input: InputState, rollTilt = 0): void {
    this.yaw -= input.lookDeltaX;
    this.pitch = Math.max(-1.25, Math.min(1.22, this.pitch - input.lookDeltaY));
    this.position.copy(seatEyePos);
    this.camera.position.copy(seatEyePos);
    this.camera.rotation.y = this.yaw;
    this.camera.rotation.x = this.pitch;
    this.camera.rotation.z = rollTilt;
  }

  private syncCamera(elapsed: number): void {
    const speedRatio = Math.min(1, this.velocity.length() / this.walkSpeed);
    const walkBobY = Math.sin(this.bobPhase * 2) * 0.026 * speedRatio;
    const walkBobX = Math.cos(this.bobPhase) * 0.016 * speedRatio;
    const idleBreathY = Math.sin(elapsed * 1.15) * 0.008;
    const sitOffset = this.sitting ? -0.58 : 0;

    this.camera.position.set(
      this.position.x + Math.cos(this.yaw) * walkBobX,
      this.smoothedElevation + this.eyeHeight + sitOffset + walkBobY + idleBreathY,
      this.position.z - Math.sin(this.yaw) * walkBobX
    );

    this.camera.rotation.y = this.yaw;
    this.camera.rotation.x = this.pitch + this.swayOffset * 0.035;
    this.camera.rotation.z = -walkBobX * 0.25 + this.swayOffset * 0.02;
  }
}
