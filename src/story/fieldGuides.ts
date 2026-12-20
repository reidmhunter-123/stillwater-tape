import type { MemoryStore } from '../core/MemoryStore';
import type { SceneId } from '../core/types';
import { KEEPSAKES, keepsakeForTrack } from './keepsakes';

export interface GuidePage {
  title: string;
  body: string;
}

/**
 * Spoiler-free in-world field-guide pointers for every scene.
 * Dynamically filters to undiscovered clues first so players always get a clear,
 * gentle nudge toward *what to try* without ever revealing clue names or story text.
 */
export function getSceneGuidePages(
  sceneId: SceneId,
  memory: MemoryStore,
  isTouch: boolean
): GuidePage[] {
  const act = isTouch ? '[HOLD]' : '[Click]';
  const tool = isTouch ? '[TOOL]' : '[F]';
  const use = isTouch ? '[USE]' : '[E]';

  const has = (id: string) => memory.hasKeepsakeById(id);
  const sceneTracks = KEEPSAKES.filter((k) => k.scene === sceneId);
  const foundCount = sceneTracks.filter((k) => memory.hasKeepsake(k)).length;
  const total = sceneTracks.length;

  const pages: GuidePage[] = [];

  if (sceneId === 'dark-lake') {
    const remaining = total - foundCount;
    if (remaining > 0) {
      pages.push({
        title: `DOCKSIDE LOG · DARK LAKE (${foundCount}/${total})`,
        body: `Walk out to the end of the wooden dock, ready your rod (${tool}), hold ${act} to cast into the fog, and reel in whatever tugs. ${remaining} ${remaining === 1 ? 'track still rests' : 'tracks still rest'} beneath the dark water.`,
      });
    }
    if (!memory.hasRelic('motelKey')) {
      pages.push({
        title: `DOCKSIDE LOG · THE CABIN`,
        body: `The cabin door up the shoreline trail is locked from the inside. Keep fishing off the dock—something resting on the lakebed will open it.`,
      });
    } else {
      pages.push({
        title: `DOCKSIDE LOG · CABIN RADIO & HEARTH`,
        body: `The cabin door is unlocked. Inside you can tend the fireplace (${use}), sit by the flames, or play your recovered Side A / Side B tracks on the vintage cabin radio (${use}).`,
      });
    }
    if (memory.isTapeComplete()) {
      pages.push({
        title: `DOCKSIDE LOG · ALL 24 TRACKS`,
        body: `Every track is back on the tape. Walk out to the end of the wooden dock—a weathered wooden rowboat is moored beside the pilings (${use}).`,
      });
    } else if (remaining === 0) {
      pages.push({
        title: `DOCKSIDE LOG · LAKE COMPLETE (6/6)`,
        body: `The lakebed is quiet now. Open the Pocket Tape Deck to travel to the other places and recover the rest of the tape.`,
      });
    }
    return pages;
  }

  if (sceneId === 'zen-garden') {
    if (!has('garden-sketch-waves')) {
      pages.push({
        title: `VERANDA SKETCHBOOK · PATTERN I (${foundCount}/${total})`,
        body: `Equip the wooden rake (${tool} or tap sand) and carve slow horizontal lines east-to-west across the open center gravel until something glints up from beneath.`,
      });
    }
    if (!has('garden-maple-leaf')) {
      pages.push({
        title: `VERANDA SKETCHBOOK · PATTERN II (${foundCount}/${total})`,
        body: `Trace slow raked circles around the tall standing mossy stone on the left side of the courtyard until the gravel uncovers a buried find.`,
      });
    }
    if (!has('garden-wristband')) {
      pages.push({
        title: `VERANDA SKETCHBOOK · PATTERN III (${foundCount}/${total})`,
        body: `Carry calm raked lines across most corners of the courtyard gravel without hurrying—one last buried find waits under the raked bed.`,
      });
    }
    const westLit = memory.isZenLanternLit('west');
    const eastLit = memory.isZenLanternLit('east');
    if (!westLit || !eastLit) {
      const which =
        !westLit && !eastLit
          ? 'both unlit stone lanterns in the back corners'
          : !westLit
            ? 'the unlit west stone lantern in the back-left corner'
            : 'the unlit east stone lantern in the back-right corner';
      pages.push({
        title: `VERANDA SKETCHBOOK · STONE LANTERNS (${foundCount}/${total})`,
        body: `Step across the courtyard to ${which} and press ${use} to light the carved stone firebox.`,
      });
    }
    if (!has('garden-route-map')) {
      pages.push({
        title: `VERANDA SKETCHBOOK · NORTH CEDAR GATE (${foundCount}/${total})`,
        body:
          westLit && eastLit
            ? `Both stone lanterns are glowing—walk up to the north cedar gate in the back wall and inspect the folded paper tucked beside the latch (${use}).`
            : `Once both carved stone lanterns in the back corners are lit, inspect the folded paper tucked beside the north cedar gate latch (${use}).`,
      });
    }
    if (pages.length === 0) {
      pages.push({
        title: `VERANDA SKETCHBOOK · GARDEN COMPLETE (6/6)`,
        body: `Every memory in the courtyard has surfaced. Sit on the veranda cushion, rake freely, or flip to another place in the Pocket Tape Deck.`,
      });
    }
    return pages;
  }

  if (sceneId === 'sunset-beach') {
    if (!has('shore-bottle')) {
      pages.push({
        title: `TIDE-STAINED NOTES · THE SURF (${foundCount}/${total})`,
        body: `Stroll along the shallow waterline until you spot a glinting green sea-glass bottle bobbing in the surf, then press ${use} to uncork it.`,
      });
    }
    const tideIds = [
      'shore-sand-dollar',
      'shore-cassette-case',
      'shore-compass',
      'shore-polaroid-strip',
    ];
    const tideFound = tideIds.filter((id) => has(id)).length;
    if (tideFound < tideIds.length) {
      pages.push({
        title: `TIDE-STAINED NOTES · LOW TIDE (${tideFound}/4 FOUND)`,
        body: `Ready a flat beach stone (${tool}), aim out over the sunset waves, and hold ${act} to throw a clean skip (2+ bounces). A good skip draws the tide back briefly, exposing a glinting find on the wet sand (${use}).`,
      });
    }
    if (!has('shore-sand-words')) {
      pages.push({
        title: `TIDE-STAINED NOTES · WET SAND (${foundCount}/${total})`,
        body: `Put away your stone (${tool}), look down at the mirror-wet sand near the water's edge, hold ${act} to trace words in the sand, and wait a few seconds for the next wave to wash over them.`,
      });
    }
    if (pages.length === 0) {
      pages.push({
        title: `TIDE-STAINED NOTES · SHORE COMPLETE (6/6)`,
        body: `All six coastal tracks are on your tape. Skip stones into the dusk as long as you like, or head to another place in the Pocket Tape Deck.`,
      });
    }
    return pages;
  }

  // snow-station
  if (!has('station-voicemail-1')) {
    pages.push({
      title: `STATION NOTICE BOARD · PAYPHONE (${foundCount}/${total})`,
      body: `Walk down to the frost-rimmed payphone booth at the far left end of the platform and answer when it calls (${use}).`,
    });
  }
  const missingStub = !has('station-ticket-stub');
  const missingSpec = !has('station-spectacles');
  if (missingStub || missingSpec) {
    const which =
      missingStub && missingSpec
        ? 'both wooden window tables (south-east and north-west)'
        : missingStub
          ? 'the south-east wooden window table'
          : 'the north-west wooden window table';
    pages.push({
      title: `STATION NOTICE BOARD · ABOARD THE TRAIN (${foundCount}/${total})`,
      body: `Take the frosted ticket from the shelter counter (${use}), wait or ring the brass bell (${use}) to summon the train, board through the open door, and check ${which}.`,
    });
  }
  if (!has('station-frosted-glass')) {
    pages.push({
      title: `STATION NOTICE BOARD · FROSTED WINDOW (${foundCount}/${total})`,
      body: `While riding inside the warm train coach, step up to the frosted center-north window pane and hold ${act} to wipe a clear track through the condensation.`,
    });
  }
  if (!has('station-voicemail-2')) {
    pages.push({
      title: `STATION NOTICE BOARD · SIGNAL BELL & CALL (${foundCount}/${total})`,
      body: `Ring the brass station bell on the right side of the platform (${use}) or return from a train ride—then check the snowy payphone booth again for a second call (${use}).`,
    });
  }
  if (!has('station-final-note')) {
    const otherFiveDone =
      has('station-voicemail-1') &&
      has('station-voicemail-2') &&
      has('station-ticket-stub') &&
      has('station-spectacles') &&
      has('station-frosted-glass');
    pages.push({
      title: `STATION NOTICE BOARD · LAST STOP (${foundCount}/${total})`,
      body: otherFiveDone
        ? `All five other winter tracks are recovered—board the midnight train once more and check the north-east wooden window table (${use}).`
        : `Once the other five Snow Station tracks are on your tape, one last find will appear on the north-east table aboard the midnight train.`,
    });
  }
  if (pages.length === 0) {
    pages.push({
      title: `STATION NOTICE BOARD · STATION COMPLETE (6/6)`,
      body: memory.isTapeComplete()
        ? `All 24 tracks are recovered. Return to Dark Lake and walk out to the end of the wooden dock.`
        : `Every winter track is on your tape. Ride the midnight train whenever you like, or visit another place in the Pocket Tape Deck.`,
    });
  }
  return pages;
}

/**
 * Spoiler-free nudge shown when clicking a locked track row in the Pocket Tape Deck.
 */
export function getLockedTrackHint(track: number, isTouch: boolean): GuidePage {
  const k = keepsakeForTrack(track);
  const act = isTouch ? '[HOLD]' : '[Click]';
  const tool = isTouch ? '[TOOL]' : '[F]';
  const use = isTouch ? '[USE]' : '[E]';
  const num = String(track).padStart(2, '0');

  if (!k) {
    return { title: `TRACK ${num} · UNRECOVERED`, body: 'Explore the four places to uncover this track.' };
  }

  switch (k.id) {
    case 'shore-bottle':
      return {
        title: `TRACK ${num} · SUNSET SHORE`,
        body: `Walk along the shallow surf on Sunset Shore until you spot a green sea-glass bottle bobbing near the waterline (${use}).`,
      };
    case 'shore-sand-dollar':
    case 'shore-cassette-case':
    case 'shore-compass':
    case 'shore-polaroid-strip':
      return {
        title: `TRACK ${num} · SUNSET SHORE`,
        body: `Equip a flat beach stone (${tool}) on Sunset Shore and skip it 2+ bounces across the waves—the tide pulls back briefly, revealing a glinting wet-sand find (${use}).`,
      };
    case 'shore-sand-words':
      return {
        title: `TRACK ${num} · SUNSET SHORE`,
        body: `On Sunset Shore without a stone equipped, look down at the wet sand near the water, hold ${act} to write in the sand, and wait for a wave to wash over it.`,
      };
    case 'garden-sketch-waves':
      return {
        title: `TRACK ${num} · ZEN GARDEN`,
        body: `In the Zen Garden, rake slow horizontal lines east-to-west across the open center gravel until something glints up from the sand.`,
      };
    case 'garden-maple-leaf':
      return {
        title: `TRACK ${num} · ZEN GARDEN`,
        body: `In the Zen Garden, rake slow circles around the tall standing mossy boulder on the left side of the courtyard.`,
      };
    case 'garden-teacup':
      return {
        title: `TRACK ${num} · ZEN GARDEN`,
        body: `Walk to the unlit west stone Toro lantern in the back-left corner of the Zen Garden and light it (${use}).`,
      };
    case 'garden-wristband':
      return {
        title: `TRACK ${num} · ZEN GARDEN`,
        body: `Carry calm raked lines across most corners of the Zen Garden courtyard until a buried find surfaces.`,
      };
    case 'garden-chime-clapper':
      return {
        title: `TRACK ${num} · ZEN GARDEN`,
        body: `Walk to the unlit east stone Toro lantern in the back-right corner of the Zen Garden and light it (${use}).`,
      };
    case 'garden-route-map':
      return {
        title: `TRACK ${num} · ZEN GARDEN`,
        body: `Light both stone lanterns in the Zen Garden, then inspect the folded paper tucked beside the north cedar gate latch (${use}).`,
      };
    case 'station-voicemail-1':
      return {
        title: `TRACK ${num} · SNOW STATION`,
        body: `On the Snow Station platform, walk to the snowy payphone booth at the far left end and answer it (${use}).`,
      };
    case 'station-ticket-stub':
      return {
        title: `TRACK ${num} · SNOW STATION`,
        body: `Board the midnight train with the shelter ticket and inspect the south-east wooden window table inside the coach (${use}).`,
      };
    case 'station-spectacles':
      return {
        title: `TRACK ${num} · SNOW STATION`,
        body: `Board the midnight train with the shelter ticket and inspect the north-west wooden window table inside the coach (${use}).`,
      };
    case 'station-frosted-glass':
      return {
        title: `TRACK ${num} · SNOW STATION`,
        body: `While riding inside the midnight train coach, look closely at the frosted center-north window pane and hold ${act} to wipe a clear track.`,
      };
    case 'station-voicemail-2':
      return {
        title: `TRACK ${num} · SNOW STATION`,
        body: `After ringing the brass station bell (${use}) or returning from a train ride, answer the snowy payphone booth a second time (${use}).`,
      };
    case 'station-final-note':
      return {
        title: `TRACK ${num} · SNOW STATION`,
        body: `Once the other five Snow Station tracks are on your tape, board the midnight train again and check the north-east wooden table (${use}).`,
      };
    default:
      return {
        title: `TRACK ${num} · DARK LAKE`,
        body: `Stand out on the wooden dock at Dark Lake, equip your fishing rod (${tool}), and cast into the foggy water (${act}) to see what surfaces.`,
      };
  }
}
