import { createEmptyInputState, type InputProvider, type InputState } from './types';

/**
 * Aggregates one or more swappable InputProviders (Desktop now, Touch later)
 * into a single normalized InputState polled once per simulation frame.
 */
export class InputManager {
  private providers: InputProvider[] = [];
  private target: HTMLElement | null = null;
  private suspended = false;
  private captureListeners = new Set<(active: boolean) => void>();
  private providerUnsubs = new Map<InputProvider, () => void>();

  public attach(target: HTMLElement): void {
    this.target = target;
    for (const provider of this.providers) {
      this.bindProvider(provider);
    }
  }

  public addProvider(provider: InputProvider): void {
    if (this.providers.includes(provider)) return;
    this.providers.push(provider);
    if (this.target) {
      this.bindProvider(provider);
    }
  }

  public removeProvider(provider: InputProvider): void {
    const idx = this.providers.indexOf(provider);
    if (idx === -1) return;
    this.providers.splice(idx, 1);
    this.unbindProvider(provider);
  }

  public setSuspended(suspended: boolean): void {
    this.suspended = suspended;
  }

  public isSuspended(): boolean {
    return this.suspended;
  }

  public isCaptureActive(): boolean {
    return this.providers.some((p) => p.isCaptureActive());
  }

  public requestCapture(): void {
    for (const provider of this.providers) {
      provider.requestCapture?.();
    }
  }

  public releaseCapture(): void {
    for (const provider of this.providers) {
      provider.releaseCapture?.();
    }
  }

  public onCaptureChange(listener: (active: boolean) => void): () => void {
    this.captureListeners.add(listener);
    return () => {
      this.captureListeners.delete(listener);
    };
  }

  public poll(): InputState {
    const merged = createEmptyInputState();

    for (const provider of this.providers) {
      const s = provider.poll();
      merged.toggleDeckPressed ||= s.toggleDeckPressed;
      merged.toggleRainPressed ||= s.toggleRainPressed;
      merged.toggleDriftPressed ||= s.toggleDriftPressed;
      merged.toggleCameraDriftPressed ||= s.toggleCameraDriftPressed;
      merged.toggleFullscreenPressed ||= s.toggleFullscreenPressed;

      if (this.suspended) {
        continue;
      }

      merged.moveX += s.moveX;
      merged.moveY += s.moveY;
      merged.lookDeltaX += s.lookDeltaX;
      merged.lookDeltaY += s.lookDeltaY;
      merged.primaryHeld ||= s.primaryHeld;
      merged.primaryPressed ||= s.primaryPressed;
      merged.primaryReleased ||= s.primaryReleased;
      merged.secondaryHeld ||= s.secondaryHeld;
      merged.secondaryPressed ||= s.secondaryPressed;
      merged.interactPressed ||= s.interactPressed;
      merged.toggleRodPressed ||= s.toggleRodPressed;
    }

    // Clamp combined movement vector to unit circle
    const mag = Math.hypot(merged.moveX, merged.moveY);
    if (mag > 1) {
      merged.moveX /= mag;
      merged.moveY /= mag;
    }

    return merged;
  }

  public dispose(): void {
    for (const provider of [...this.providers]) {
      this.unbindProvider(provider);
    }
    this.providers = [];
    this.captureListeners.clear();
  }

  private bindProvider(provider: InputProvider): void {
    if (!this.target) return;
    provider.attach(this.target);
    if (provider.onCaptureChange) {
      const unsub = provider.onCaptureChange(() => {
        const active = this.isCaptureActive();
        for (const listener of this.captureListeners) {
          listener(active);
        }
      });
      this.providerUnsubs.set(provider, unsub);
    }
  }

  private unbindProvider(provider: InputProvider): void {
    this.providerUnsubs.get(provider)?.();
    this.providerUnsubs.delete(provider);
    provider.detach();
  }
}
