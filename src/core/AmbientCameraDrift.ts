import * as THREE from 'three';

export interface DriftWaypoint {
  position: THREE.Vector3;
  lookAt: THREE.Vector3;
}

/**
 * Reusable smooth cinematic camera drift controller for side-monitor sanctuary mode.
 * Glides continuously along a closed Catmull-Rom spline of moody viewpoints + look targets
 * so every scene (Dark Lake, Cabin Interior, future Zen Garden & Sunset Beach) can define
 * its own dreamlike hands-off tour.
 */
export class AmbientCameraDrift {
  private posCurve: THREE.CatmullRomCurve3 | null = null;
  private lookCurve: THREE.CatmullRomCurve3 | null = null;
  private cycleDuration = 72; // seconds for one full hypnotic loop
  private progress = 0;

  private readonly targetPos = new THREE.Vector3();
  private readonly targetLook = new THREE.Vector3();
  private readonly currentPos = new THREE.Vector3();
  private readonly currentLook = new THREE.Vector3();
  private initialized = false;

  public setWaypoints(waypoints: DriftWaypoint[], cycleDurationSec = 72): void {
    if (waypoints.length < 2) return;
    this.posCurve = new THREE.CatmullRomCurve3(
      waypoints.map((w) => w.position.clone()),
      true,
      'catmullrom',
      0.5
    );
    this.lookCurve = new THREE.CatmullRomCurve3(
      waypoints.map((w) => w.lookAt.clone()),
      true,
      'catmullrom',
      0.5
    );
    this.cycleDuration = Math.max(12, cycleDurationSec);
    this.initialized = false;
  }

  public syncFromCamera(camera: THREE.Camera): void {
    this.currentPos.copy(camera.position);
    const dir = new THREE.Vector3();
    camera.getWorldDirection(dir);
    this.currentLook.copy(camera.position).addScaledVector(dir, 6);
    this.initialized = true;
  }

  public update(dt: number, elapsed: number, camera: THREE.Camera): void {
    if (!this.posCurve || !this.lookCurve) return;

    this.progress = (this.progress + dt / this.cycleDuration) % 1;
    this.posCurve.getPointAt(this.progress, this.targetPos);
    this.lookCurve.getPointAt(this.progress, this.targetLook);

    // Subtle dreamlike handheld breathing sway
    this.targetPos.y += Math.sin(elapsed * 0.55) * 0.055;
    this.targetLook.x += Math.cos(elapsed * 0.35) * 0.14;
    this.targetLook.y += Math.sin(elapsed * 0.42) * 0.06;

    if (!this.initialized) {
      this.currentPos.copy(this.targetPos);
      this.currentLook.copy(this.targetLook);
      this.initialized = true;
    } else {
      const smooth = Math.min(1, dt * 1.65);
      this.currentPos.lerp(this.targetPos, smooth);
      this.currentLook.lerp(this.targetLook, smooth);
    }

    camera.position.copy(this.currentPos);
    camera.lookAt(this.currentLook);
  }
}
