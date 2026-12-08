import type { FishDefinition, RelicDefinition, RelicId } from '../core/types';

export const FISH_CATALOG: FishDefinition[] = [
  {
    id: 'shadow-perch',
    name: 'Shadow Perch',
    subtitle: 'Cold, quiet, dark stripes fading in the lantern light.',
    weightLabel: '1.4 lb',
    bodyColor: 0x3b4d4a,
    bellyColor: 0x828c83,
    finColor: 0x263130,
    lengthScale: 0.9,
  },
  {
    id: 'pale-pike',
    name: 'Pale Pike',
    subtitle: 'Long and ghostly silver. Hardly moves when lifted from the dark.',
    weightLabel: '3.2 lb',
    bodyColor: 0x62737c,
    bellyColor: 0xaab7bd,
    finColor: 0x3d4b52,
    lengthScale: 1.25,
  },
  {
    id: 'blackwater-bullhead',
    name: 'Blackwater Bullhead',
    subtitle: 'Slick midnight skin from the deep mud below the pilings.',
    weightLabel: '2.1 lb',
    bodyColor: 0x2a2d33,
    bellyColor: 0x565c62,
    finColor: 0x1b1e23,
    lengthScale: 0.96,
  },
  {
    id: 'silver-dace',
    name: 'Silver Dace',
    subtitle: 'Catches the cabin window light for half a second before going dull.',
    weightLabel: '0.6 lb',
    bodyColor: 0x7c8a96,
    bellyColor: 0xc2ccd4,
    finColor: 0x505c66,
    lengthScale: 0.72,
  },
  {
    id: 'ghost-carp',
    name: 'Ghost Carp',
    subtitle: 'Milky scales and slow amber eyes. Older than the dock.',
    weightLabel: '4.5 lb',
    bodyColor: 0x959994,
    bellyColor: 0xcbd0c8,
    finColor: 0x6a6e6b,
    lengthScale: 1.15,
  },
];

export const RELIC_CATALOG: RelicDefinition[] = [
  {
    id: 'polaroid',
    name: 'Waterlogged Polaroid',
    tag: 'MEMORY 01 · JULY',
    description: 'A blurred instant photo of this exact wooden dock in bright summer daylight.',
    whisper: 'You remember the dock being shorter in July. Somebody was laughing on the porch.',
    shiftNote: 'Haunted vibraphone enters the tape · faint horizon shimmer',
    unlocksStem: 'vibraphone',
  },
  {
    id: 'cassette',
    name: 'Tangled Cassette Tape',
    tag: 'MEMORY 02 · SIDE B',
    description: 'Chrome Type II shell with smeared marker ink: "SIDE B — LATE OCT".',
    whisper: 'The tape is soaked, yet you can still hear a hollow guitar ringing inside the cabin.',
    shiftNote: 'Twin Peaks tremolo guitar blooms · cabin radio grows clearer',
    unlocksStem: 'tremoloGuitar',
  },
  {
    id: 'motelKey',
    name: 'Rusted Brass Key (#4)',
    tag: 'MEMORY 03 · ROOM 4',
    description: 'Heavy tarnished key on a cracked dark-green diamond motel fob.',
    whisper: 'Pine needles on the carpet. A warm lamp burning behind thin curtains. Try the cabin door.',
    shiftNote: 'Unlocks the cabin front door · memory tape loop awakens',
    unlocksStem: 'memoryTape',
  },
  {
    id: 'wristwatch',
    name: 'Stopped Wristwatch',
    tag: 'MEMORY 04 · 02:14 AM',
    description: 'Cracked crystal clouded with condensation. Both hands frozen at 2:14.',
    whisper: 'Every clock in this town stops at the same quiet minute after midnight.',
    shiftNote: 'Brushed midnight jazz drums enter · mist settles deeper over the lake',
    unlocksStem: 'brushedDrums',
  },
  {
    id: 'dinerMug',
    name: 'Chipped Diner Mug',
    tag: 'MEMORY 05 · BOOTH 2',
    description: 'Thick ceramic coffee mug stamped with a faded green pine emblem.',
    whisper: 'Black coffee, vinyl booth seats, and rain streaking down warm glass at 2 AM.',
    shiftNote: 'Warmth deepens inside the cabin · memory tape harmonics enrich',
    unlocksStem: 'memoryTape',
  },
  {
    id: 'matchbook',
    name: 'Damp Matchbook',
    tag: 'MEMORY 06 · FAR SHORE',
    description: 'Soggy cardboard matches from a roadside lodge you cannot find on any map.',
    whisper: 'Someone struck a light across the lake. Wait—was that there a minute ago?',
    shiftNote: 'A tiny unreachable amber light flickers far across the fogged lake',
  },
];

export const RELIC_MAP: Record<RelicId, RelicDefinition> = Object.fromEntries(
  RELIC_CATALOG.map((r) => [r.id, r])
) as Record<RelicId, RelicDefinition>;
