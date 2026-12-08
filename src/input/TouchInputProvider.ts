import { createEmptyInputState, type InputProvider, type InputState } from './types';

/**
 * Mobile touch input provider ready for Phase 4 activation.
 * Maps left-half touch drag to normalized moveX/moveY, right-half touch drag
 * to camera look deltas, and exposes programmatic triggers for on-screen buttons
 * (Cast/Reel hold, Interact, Rod, Rain, Tape Deck) using the exact same InputState contract.
 */
export class TouchInputProvider implements InputProvider {
  public readonly name = 'touch';

  private target: HTMLElement | null = null;
  private moveTouchId: number | null = null;
  private moveOrigin = { x: 0, y: 0 };
  private moveVector = { x: 0, y: 0 };

  private lookTouchId: number | null = null;
  private lastLook = { x: 0, y: 0 };
  private lookDelta = { x: 0, y: 0 };

  private primaryHeld = false;
  private primaryPressed = false;
  private primaryReleased = false;
  private secondaryPressed = false;
  private interactPressed = false;
  private toggleRodPressed = false;
  private toggleRainPressed = false;
  private toggleDeckPressed = false;
  private toggleDriftPressed = false;

  private readonly maxJoystickRadius = 56;
  private readonly lookSensitivity = 0.0052;

  public attach(target: HTMLElement): void {
    this.target = target;
    target.addEventListener('touchstart', this.onTouchStart, { passive: false });
    target.addEventListener('touchmove', this.onTouchMove, { passive: false });
    target.addEventListener('touchend', this.onTouchEnd, { passive: false });
    target.addEventListener('touchcancel', this.onTouchEnd, { passive: false });
  }

  public detach(): void {
    if (!this.target) return;
    this.target.removeEventListener('touchstart', this.onTouchStart);
    this.target.removeEventListener('touchmove', this.onTouchMove);
    this.target.removeEventListener('touchend', this.onTouchEnd);
    this.target.removeEventListener('touchcancel', this.onTouchEnd);
    this.target = null;
  }

  public isCaptureActive(): boolean {
    return this.target !== null;
  }

  public setPrimaryHeld(held: boolean): void {
    if (held && !this.primaryHeld) {
      this.primaryPressed = true;
    } else if (!held && this.primaryHeld) {
      this.primaryReleased = true;
    }
    this.primaryHeld = held;
  }

  public triggerSecondary(): void {
    this.secondaryPressed = true;
  }

  public triggerInteract(): void {
    this.interactPressed = true;
  }

  public triggerToggleRod(): void {
    this.toggleRodPressed = true;
  }

  public triggerToggleRain(): void {
    this.toggleRainPressed = true;
  }

  public triggerToggleDeck(): void {
    this.toggleDeckPressed = true;
  }

  public triggerToggleDrift(): void {
    this.toggleDriftPressed = true;
  }

  public poll(): InputState {
    const state = createEmptyInputState();
    state.moveX = this.moveVector.x;
    state.moveY = this.moveVector.y;
    state.lookDeltaX = this.lookDelta.x;
    state.lookDeltaY = this.lookDelta.y;
    state.primaryHeld = this.primaryHeld;
    state.primaryPressed = this.primaryPressed;
    state.primaryReleased = this.primaryReleased;
    state.secondaryPressed = this.secondaryPressed;
    state.interactPressed = this.interactPressed;
    state.toggleRodPressed = this.toggleRodPressed;
    state.toggleRainPressed = this.toggleRainPressed;
    state.toggleDeckPressed = this.toggleDeckPressed;
    state.toggleDriftPressed = this.toggleDriftPressed;

    this.lookDelta.x = 0;
    this.lookDelta.y = 0;
    this.primaryPressed = false;
    this.primaryReleased = false;
    this.secondaryPressed = false;
    this.interactPressed = false;
    this.toggleRodPressed = false;
    this.toggleRainPressed = false;
    this.toggleDeckPressed = false;
    this.toggleDriftPressed = false;
    return state;
  }

  private onTouchStart = (e: TouchEvent): void => {
    const width = window.innerWidth || 1;
    for (const touch of Array.from(e.changedTouches)) {
      if (touch.clientX < width * 0.45 && this.moveTouchId === null) {
        this.moveTouchId = touch.identifier;
        this.moveOrigin = { x: touch.clientX, y: touch.clientY };
        this.moveVector = { x: 0, y: 0 };
      } else if (touch.clientX >= width * 0.45 && this.lookTouchId === null) {
        this.lookTouchId = touch.identifier;
        this.lastLook = { x: touch.clientX, y: touch.clientY };
      }
    }
  };

  private onTouchMove = (e: TouchEvent): void => {
    for (const touch of Array.from(e.changedTouches)) {
      if (touch.identifier === this.moveTouchId) {
        const dx = touch.clientX - this.moveOrigin.x;
        const dy = this.moveOrigin.y - touch.clientY;
        const dist = Math.hypot(dx, dy);
        const clamped = Math.min(dist, this.maxJoystickRadius);
        const scale = dist > 0.001 ? clamped / (this.maxJoystickRadius * dist) : 0;
        this.moveVector.x = dx * scale;
        this.moveVector.y = dy * scale;
      } else if (touch.identifier === this.lookTouchId) {
        this.lookDelta.x += (touch.clientX - this.lastLook.x) * this.lookSensitivity;
        this.lookDelta.y += (touch.clientY - this.lastLook.y) * this.lookSensitivity;
        this.lastLook = { x: touch.clientX, y: touch.clientY };
      }
    }
  };

  private onTouchEnd = (e: TouchEvent): void => {
    for (const touch of Array.from(e.changedTouches)) {
      if (touch.identifier === this.moveTouchId) {
        this.moveTouchId = null;
        this.moveVector = { x: 0, y: 0 };
      } else if (touch.identifier === this.lookTouchId) {
        this.lookTouchId = null;
      }
    }
  };
}
