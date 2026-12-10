/**
 * STORY DATA — contains spoilers for the Stillwater Tape mystery.
 * All story text for keepsakes and the tape label lives in this one file,
 * so it can be skipped when reviewing diffs.
 */
import type { RelicId, SceneId } from '../core/types';
import { RELIC_MAP } from '../fishing/catalog';

export type TapeSide = 'A' | 'B';

export const TRACK_COUNT = 24;
export const TRACKS_PER_SIDE = 12;

export interface PlaceDefinition {
  scene: SceneId;
  label: string;
  season: string;
  side: TapeSide;
  firstTrack: number;
  trackCount: number;
  /** Part of the soaked tape label that becomes readable once this place is complete. */
  labelFragment: string;
}

export const PLACES: PlaceDefinition[] = [
  { scene: 'dark-lake', label: 'LAKE', season: 'SUMMER', side: 'A', firstTrack: 1, trackCount: 6, labelFragment: 'W' },
  { scene: 'sunset-beach', label: 'SHORE', season: 'LATE SUMMER', side: 'A', firstTrack: 7, trackCount: 6, labelFragment: 'R' },
  { scene: 'zen-garden', label: 'GARDEN', season: 'AUTUMN', side: 'B', firstTrack: 13, trackCount: 6, labelFragment: 'E' },
  { scene: 'snow-station', label: 'STATION', season: 'WINTER', side: 'B', firstTrack: 19, trackCount: 6, labelFragment: 'N' },
];

export interface KeepsakeDefinition {
  id: string;
  scene: SceneId;
  track: number;
  name: string;
  tag: string;
  whisper: string;
  /** Hand-pencilled number tag some keepsakes carry. */
  handTag?: string;
  /** Lake keepsakes are the original fishing relics and keep using the relic save data. */
  relicId?: RelicId;
}

function fromRelic(id: RelicId, track: number, handTag?: string): KeepsakeDefinition {
  const relic = RELIC_MAP[id];
  return {
    id: `lake-${id}`,
    scene: 'dark-lake',
    track,
    name: relic.name,
    tag: relic.tag,
    whisper: relic.whisper,
    handTag,
    relicId: id,
  };
}

/** Keepsakes in tape order. Shore, garden and station keepsakes arrive with their places. */
export const KEEPSAKES: KeepsakeDefinition[] = [
  fromRelic('polaroid', 1),
  fromRelic('cassette', 2),
  fromRelic('motelKey', 3, '3 / 24'),
  fromRelic('wristwatch', 4),
  fromRelic('dinerMug', 5),
  fromRelic('matchbook', 6, '6 / 24 · keep going'),
];

export const KEEPSAKE_BY_RELIC: Partial<Record<RelicId, KeepsakeDefinition>> = Object.fromEntries(
  KEEPSAKES.filter((k) => k.relicId).map((k) => [k.relicId, k])
);

export function keepsakeForTrack(track: number): KeepsakeDefinition | undefined {
  return KEEPSAKES.find((k) => k.track === track);
}

export function placeForTrack(track: number): PlaceDefinition | undefined {
  return PLACES.find((p) => track >= p.firstTrack && track < p.firstTrack + p.trackCount);
}

/** The whisper line shown when a keepsake surfaces or is replayed. */
export function keepsakeWhisperLine(k: KeepsakeDefinition): string {
  return k.handTag ? `"${k.whisper}"  ·  A pencilled tag: ${k.handTag}` : `"${k.whisper}"`;
}
