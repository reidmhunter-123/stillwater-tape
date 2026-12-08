import type { StemId } from '../core/types';

/**
 * Sample-ready stem contract: MVP uses procedural Web Audio synthesis,
 * while future audio assets (.ogg / .wav loops) can mount through the same interface.
 */
export interface StemTrackState {
  id: StemId;
  label: string;
  unlocked: boolean;
  targetGain: number;
  currentGain: number;
  gainNode: GainNode;
}
