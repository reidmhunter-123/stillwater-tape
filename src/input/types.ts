/**
 * Platform-agnostic input contract.
 * Gameplay systems (FirstPersonController, FishingSystem, Scenes) ONLY read InputState
 * and never bind DOM keyboard, mouse, PointerLock, or touch listeners directly.
 */
export interface InputState {
  /** Horizontal movement intent: -1 (left) to +1 (right). */
  moveX: number;
  /** Forward/back movement intent: -1 (backward) to +1 (forward). */
  moveY: number;
  /** Horizontal camera look delta for this frame (radians-scaled). */
  lookDeltaX: number;
  /** Vertical camera look delta for this frame (radians-scaled). */
  lookDeltaY: number;
  /** Primary action held (charge cast / reel in). */
  primaryHeld: boolean;
  /** Primary action pressed on this frame (hook bite / confirm / interact). */
  primaryPressed: boolean;
  /** Primary action released on this frame (release cast). */
  primaryReleased: boolean;
  /** Secondary action held (smooth gravel while raking). */
  secondaryHeld: boolean;
  /** Secondary action pressed on this frame (stow / release catch / cancel). */
  secondaryPressed: boolean;
  /** Context interact pressed (e.g. bucket, lantern, cabin window, sit). */
  interactPressed: boolean;
  /** Toggle fishing rod equip/stow. */
  toggleRodPressed: boolean;
  /** Toggle optional rain on the lake. */
  toggleRainPressed: boolean;
  /** Open or close the Pocket Tape Deck overlay. */
  toggleDeckPressed: boolean;
  /** Toggle minimal HUD Drift Mode. */
  toggleDriftPressed: boolean;
  /** Toggle hands-off cinematic Ambient Camera Drift. */
  toggleCameraDriftPressed: boolean;
  /** Toggle browser fullscreen mode. */
  toggleFullscreenPressed: boolean;
}

export function createEmptyInputState(): InputState {
  return {
    moveX: 0,
    moveY: 0,
    lookDeltaX: 0,
    lookDeltaY: 0,
    primaryHeld: false,
    primaryPressed: false,
    primaryReleased: false,
    secondaryHeld: false,
    secondaryPressed: false,
    interactPressed: false,
    toggleRodPressed: false,
    toggleRainPressed: false,
    toggleDeckPressed: false,
    toggleDriftPressed: false,
    toggleCameraDriftPressed: false,
    toggleFullscreenPressed: false,
  };
}

export interface InputProvider {
  readonly name: string;
  attach(target: HTMLElement): void;
  detach(): void;
  poll(): InputState;
  isCaptureActive(): boolean;
  requestCapture?(): void;
  releaseCapture?(): void;
  onCaptureChange?(listener: (active: boolean) => void): () => void;
}
