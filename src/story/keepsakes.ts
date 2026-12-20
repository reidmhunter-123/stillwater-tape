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

/** All 24 keepsakes in tape order across the four seasons (Side A: 1-12, Side B: 13-24). */
export const KEEPSAKES: KeepsakeDefinition[] = [
  // ---- SIDE A · SUMMER: DARK LAKE & CABIN (1–6) ----
  fromRelic('polaroid', 1),
  fromRelic('cassette', 2),
  fromRelic('motelKey', 3, '3 / 24'),
  fromRelic('wristwatch', 4),
  fromRelic('dinerMug', 5),
  fromRelic('matchbook', 6, '6 / 24 · keep going'),

  // ---- SIDE A · LATE SUMMER: SUNSET SHORE (7–12) ----
  {
    id: 'shore-bottle',
    scene: 'sunset-beach',
    track: 7,
    name: 'Sea-Glass Bottle',
    tag: 'MEMORY 07 · LATE AUGUST',
    whisper:
      'Inside is a folded diner receipt for two coffees and half-traded cherry pie, stamped 02:14 AM. Beneath the total, that same crooked little bird.',
  },
  {
    id: 'shore-sand-dollar',
    scene: 'sunset-beach',
    track: 8,
    name: 'Half-Shell Sand Dollar',
    tag: 'MEMORY 08 · LOW TIDE',
    whisper:
      'They skipped every flat stone left-handed just to make it fair. Neither of you ever made it to sunrise without laughing in oversized coats.',
  },
  {
    id: 'shore-cassette-case',
    scene: 'sunset-beach',
    track: 9,
    name: 'Sun-Bleached Cassette Case',
    tag: 'MEMORY 09 · WARM PLASTIC',
    whisper:
      'Empty shell dusted with fine coastal sand. On the spine in crooked pencil: SIDE A — US (DO NOT RECORD OVER).',
    handTag: '9 / 24',
  },
  {
    id: 'shore-compass',
    scene: 'sunset-beach',
    track: 10,
    name: 'Salt-Crusted Compass',
    tag: 'MEMORY 10 · WESTBOUND',
    whisper:
      'The needle refuses north and always drifts straight back into the dusk—like turning the car around before the highway ran out.',
  },
  {
    id: 'shore-polaroid-strip',
    scene: 'sunset-beach',
    track: 11,
    name: 'Torn Polaroid Margin',
    tag: 'MEMORY 11 · SEA FOAM',
    whisper:
      'A sliver of bright water and a coat sleeve. On the white border in faint pencil: "If you forget the melody, trace it in the sand."',
  },
  {
    id: 'shore-sand-words',
    scene: 'sunset-beach',
    track: 12,
    name: 'Tide-Washed Letters',
    tag: 'MEMORY 12 · HELD BREATH',
    whisper:
      'The wave takes your writing gently, without hurry. In the mirror-wet sand left behind, the sunset feels like a held breath.',
    handTag: '12 / 24 · flip it over',
  },

  // ---- SIDE B · AUTUMN: ZEN GARDEN (13–18) ----
  {
    id: 'garden-sketch-waves',
    scene: 'zen-garden',
    track: 13,
    name: 'Parking-Stub Sketch',
    tag: 'MEMORY 13 · OCTOBER',
    whisper:
      'The waiting room had a faded poster of a raked gravel garden. They copied the calm wave lines onto a parking stub just to keep your hands steady.',
  },
  {
    id: 'garden-maple-leaf',
    scene: 'zen-garden',
    track: 14,
    name: 'Pressed Maple Leaf',
    tag: 'MEMORY 14 · STILL STONES',
    whisper:
      'Autumn smelled like wet cedar and iron. Even when the walks grew shorter, neither of you ever hurried around a stone.',
  },
  {
    id: 'garden-teacup',
    scene: 'zen-garden',
    track: 15,
    name: 'Cracked Ceramic Teacup',
    tag: 'MEMORY 15 · WEST LANTERN',
    whisper:
      'Two warm mugs on the veranda step—the chipped green one gone cool before anyone noticed. You kept pouring both anyway.',
    handTag: '15 / 24',
  },
  {
    id: 'garden-wristband',
    scene: 'zen-garden',
    track: 16,
    name: 'Cut Paper Wristband',
    tag: 'MEMORY 16 · OUR MINUTE',
    whisper:
      'The ink is mostly gone, save for a careful note on the inside fold: "Pull the watch crown at 02:14 so we get to keep it."',
  },
  {
    id: 'garden-chime-clapper',
    scene: 'zen-garden',
    track: 17,
    name: 'Bronze Furin Clapper',
    tag: 'MEMORY 17 · EAST LANTERN',
    whisper:
      'Hung beneath the eaves where the wind only reaches after midnight. "That way," they smiled, "we will always know who is still up."',
  },
  {
    id: 'garden-route-map',
    scene: 'zen-garden',
    track: 18,
    name: 'Faded Mountain Route Map',
    tag: 'MEMORY 18 · NORTH LINE',
    whisper:
      'A single red ink line running north out of Stillwater toward the winter hills. No return arrow drawn beside it.',
    handTag: '18 / 24 · almost home',
  },

  // ---- SIDE B · WINTER: SNOWBOUND STATION (19–24) ----
  {
    id: 'station-voicemail-1',
    scene: 'snow-station',
    track: 19,
    name: 'Voicemail · 02:14 AM',
    tag: 'MEMORY 19 · PAYPHONE',
    whisper:
      'Soft snow static, then a familiar quiet voice: "Hey. Couldn\'t sleep. If you wake up at two-fourteen and the room feels too big, put the tape on."',
  },
  {
    id: 'station-ticket-stub',
    scene: 'snow-station',
    track: 20,
    name: 'Punched One-Way Stub',
    tag: 'MEMORY 20 · NORTH VALLEY',
    whisper:
      'Stillwater to North Valley Medical. One way—not an accident, only because nobody wanted to buy a return date they could not promise.',
  },
  {
    id: 'station-spectacles',
    scene: 'snow-station',
    track: 21,
    name: 'Frost-Rimmed Spectacles',
    tag: 'MEMORY 21 · WINDOW BOOTH',
    whisper:
      'Left neatly folded on the wooden train table the way they always left them—so you would remember how winter pines blur through warm amber glass.',
    handTag: '21 / 24',
  },
  {
    id: 'station-frosted-glass',
    scene: 'snow-station',
    track: 22,
    name: 'Breath on the Window',
    tag: 'MEMORY 22 · CLEAR TRACK',
    whisper:
      'Your finger clears a warm track through the frost—just wide enough to sketch a tiny bird. Out in the rushing snow pines, an amber lantern answers back.',
  },
  {
    id: 'station-voicemail-2',
    scene: 'snow-station',
    track: 23,
    name: 'Voicemail · The Last Call',
    tag: 'MEMORY 23 · SIGNAL BELL',
    whisper:
      'A gentle laugh over crackling snow: "I tucked twenty-four pieces across our year. Not to keep you in the dark—just to keep you company until morning."',
  },
  {
    id: 'station-final-note',
    scene: 'snow-station',
    track: 24,
    name: 'Side B · Final Note',
    tag: 'MEMORY 24 · END OF THE LINE',
    whisper:
      'The tape runs out of hiss and rests warm and quiet. Back at the dark lake, a wooden boat waits by the dock. You do not have to hold 02:14 anymore.',
    handTag: '24 / 24 · you made it',
  },
];

export const KEEPSAKE_BY_ID: Record<string, KeepsakeDefinition> = Object.fromEntries(
  KEEPSAKES.map((k) => [k.id, k])
);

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

export const ENDING_WHISPER = {
  title: 'MORNING · STILLWATER',
  line: 'The fog lifts pale and gold over the pine trees. The cassette label dries clear in your hand, and the clock finally moves past 02:14.',
};
