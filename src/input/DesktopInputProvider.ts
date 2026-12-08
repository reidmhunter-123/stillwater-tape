import { createEmptyInputState, type InputProvider, type InputState } from './types';

/**
 * Desktop input provider: Pointer Lock mouse look + WASD/Arrows + Mouse & Keyboard actions.
 * Keeps all DOM/PointerLock logic isolated from gameplay systems.
 */
export class DesktopInputProvider implements InputProvider {
  public readonly name = 'desktop';

  private target: HTMLElement | null = null;
  private keysDown = new Set<string>();
  private lookDeltaX = 0;
  private lookDeltaY = 0;
  private primaryHeld = false;
  private primaryPressed = false;
  private primaryReleased = false;
  private secondaryHeld = false;
  private secondaryPressed = false;
  private interactPressed = false;
  private toggleRodPressed = false;
  private toggleRainPressed = false;
  private toggleDeckPressed = false;
  private toggleDriftPressed = false;
  private toggleCameraDriftPressed = false;
  private toggleFullscreenPressed = false;

  private pointerLocked = false;
  private dragLooking = false;
  private lastDragX = 0;
  private lastDragY = 0;
  private captureListeners = new Set<(active: boolean) => void>();
  private readonly mouseSensitivity = 0.0021;

  public attach(target: HTMLElement): void {
    this.target = target;
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('mousemove', this.onMouseMove);
    window.addEventListener('mousedown', this.onMouseDown);
    window.addEventListener('mouseup', this.onMouseUp);
    window.addEventListener('blur', this.onWindowBlur);
    document.addEventListener('pointerlockchange', this.onPointerLockChange);
    target.addEventListener('contextmenu', this.onContextMenu);
  }

  public detach(): void {
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('mousemove', this.onMouseMove);
    window.removeEventListener('mousedown', this.onMouseDown);
    window.removeEventListener('mouseup', this.onMouseUp);
    window.removeEventListener('blur', this.onWindowBlur);
    document.removeEventListener('pointerlockchange', this.onPointerLockChange);
    this.target?.removeEventListener('contextmenu', this.onContextMenu);
    this.target = null;
  }

  public isCaptureActive(): boolean {
    return this.pointerLocked;
  }

  public requestCapture(): void {
    if (!this.target || document.pointerLockElement === this.target) return;
    try {
      const promise = this.target.requestPointerLock?.() as unknown as Promise<void> | undefined;
      if (promise && typeof promise.catch === 'function') {
        promise.catch(() => {
          // Pointer lock may require a fresh user gesture; fail quietly.
        });
      }
    } catch {
      // Ignore pointer lock rejection in restricted contexts.
    }
  }

  public releaseCapture(): void {
    if (document.pointerLockElement) {
      document.exitPointerLock?.();
    }
  }

  public onCaptureChange(listener: (active: boolean) => void): () => void {
    this.captureListeners.add(listener);
    return () => {
      this.captureListeners.delete(listener);
    };
  }

  public poll(): InputState {
    const state = createEmptyInputState();

    const forward = (this.keysDown.has('KeyW') || this.keysDown.has('ArrowUp') ? 1 : 0)
      - (this.keysDown.has('KeyS') || this.keysDown.has('ArrowDown') ? 1 : 0);
    const right = (this.keysDown.has('KeyD') || this.keysDown.has('ArrowRight') ? 1 : 0)
      - (this.keysDown.has('KeyA') || this.keysDown.has('ArrowLeft') ? 1 : 0);

    state.moveX = right;
    state.moveY = forward;
    state.lookDeltaX = this.lookDeltaX;
    state.lookDeltaY = this.lookDeltaY;
    state.primaryHeld = this.primaryHeld;
    state.primaryPressed = this.primaryPressed;
    state.primaryReleased = this.primaryReleased;
    state.secondaryHeld = this.secondaryHeld;
    state.secondaryPressed = this.secondaryPressed;
    state.interactPressed = this.interactPressed;
    state.toggleRodPressed = this.toggleRodPressed;
    state.toggleRainPressed = this.toggleRainPressed;
    state.toggleDeckPressed = this.toggleDeckPressed;
    state.toggleDriftPressed = this.toggleDriftPressed;
    state.toggleCameraDriftPressed = this.toggleCameraDriftPressed;
    state.toggleFullscreenPressed = this.toggleFullscreenPressed;

    // Reset per-frame edge triggers and accumulated mouse deltas
    this.lookDeltaX = 0;
    this.lookDeltaY = 0;
    this.primaryPressed = false;
    this.primaryReleased = false;
    this.secondaryPressed = false;
    this.interactPressed = false;
    this.toggleRodPressed = false;
    this.toggleRainPressed = false;
    this.toggleDeckPressed = false;
    this.toggleDriftPressed = false;
    this.toggleCameraDriftPressed = false;
    this.toggleFullscreenPressed = false;

    return state;
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    const activeTag = document.activeElement?.tagName;
    const isTypingInInput = activeTag === 'INPUT' || activeTag === 'TEXTAREA';

    // Allow Tab to toggle Tape Deck cleanly without losing focus
    if (e.code === 'Tab') {
      e.preventDefault();
      if (!e.repeat) {
        this.toggleDeckPressed = true;
      }
      return;
    }

    if (isTypingInInput) return;

    if (e.repeat) return;
    this.keysDown.add(e.code);

    if (e.code === 'KeyE') {
      this.interactPressed = true;
    } else if (e.code === 'KeyF') {
      this.toggleRodPressed = true;
    } else if (e.code === 'KeyR') {
      this.toggleRainPressed = true;
    } else if (e.code === 'KeyH') {
      this.toggleDriftPressed = true;
    } else if (e.code === 'KeyC') {
      this.toggleCameraDriftPressed = true;
    } else if (e.code === 'KeyV') {
      this.toggleFullscreenPressed = true;
    } else if (e.code === 'KeyQ') {
      this.secondaryHeld = true;
      this.secondaryPressed = true;
    } else if (e.code === 'Space' && this.pointerLocked) {
      e.preventDefault();
      if (!this.primaryHeld) {
        this.primaryHeld = true;
        this.primaryPressed = true;
      }
    }
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    this.keysDown.delete(e.code);
    if (e.code === 'Space' && this.primaryHeld) {
      this.primaryHeld = false;
      this.primaryReleased = true;
    } else if (e.code === 'KeyQ') {
      this.secondaryHeld = false;
    }
  };

  private onMouseMove = (e: MouseEvent): void => {
    if (this.pointerLocked) {
      // Clamp occasional browser pointer-lock spike anomalies
      const dx = Math.max(-180, Math.min(180, e.movementX));
      const dy = Math.max(-180, Math.min(180, e.movementY));
      this.lookDeltaX += dx * this.mouseSensitivity;
      this.lookDeltaY += dy * this.mouseSensitivity;
      return;
    }

    // Optional right-click drag look while mouse is free (multi-monitor friendly)
    if (this.dragLooking) {
      const dx = e.clientX - this.lastDragX;
      const dy = e.clientY - this.lastDragY;
      this.lastDragX = e.clientX;
      this.lastDragY = e.clientY;
      this.lookDeltaX += dx * this.mouseSensitivity * 1.35;
      this.lookDeltaY += dy * this.mouseSensitivity * 1.35;
    }
  };

  private onMouseDown = (e: MouseEvent): void => {
    if (this.pointerLocked) {
      if (e.button === 0) {
        this.primaryHeld = true;
        this.primaryPressed = true;
      } else if (e.button === 2) {
        this.secondaryHeld = true;
        this.secondaryPressed = true;
      }
      return;
    }

    // Right-click drag on canvas lets you pan camera without locking cursor
    if (e.button === 2 && e.target === this.target) {
      this.dragLooking = true;
      this.lastDragX = e.clientX;
      this.lastDragY = e.clientY;
    }
  };

  private onMouseUp = (e: MouseEvent): void => {
    if (e.button === 0 && this.primaryHeld) {
      this.primaryHeld = false;
      this.primaryReleased = true;
    }
    if (e.button === 2) {
      this.secondaryHeld = false;
      this.dragLooking = false;
    }
  };

  private onContextMenu = (e: MouseEvent): void => {
    if (this.pointerLocked || e.target === this.target) {
      e.preventDefault();
    }
  };

  private onPointerLockChange = (): void => {
    const locked = Boolean(this.target && document.pointerLockElement === this.target);
    this.pointerLocked = locked;
    if (!locked) {
      this.keysDown.clear();
      this.primaryHeld = false;
      this.secondaryHeld = false;
    }
    for (const listener of this.captureListeners) {
      listener(locked);
    }
  };

  private onWindowBlur = (): void => {
    this.keysDown.clear();
    this.primaryHeld = false;
    this.secondaryHeld = false;
    this.dragLooking = false;
  };
}
