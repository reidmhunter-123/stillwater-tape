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
    whisper: 'You remember the dock being shorter in July. They were sitting on the far piling with their shoes off, laughing when the shutter jammed.',
    shiftNote: 'Vibraphone enters the mix · faint shimmer on the water',
    unlocksStem: 'vibraphone',
  },
  {
    id: 'cassette',
    name: 'Tangled Cassette Tape',
    tag: 'MEMORY 02 · SIDE A',
    description: 'Chrome Type II shell with a tiny crooked bird pencilled beside the spool.',
    whisper: 'Soaked ribbon, smeared ink—yet you can still hear the four chords they hummed off-key while rewinding it with a pencil.',
    shiftNote: 'Tremolo guitar blooms · cabin radio clears',
    unlocksStem: 'tremoloGuitar',
  },
  {
    id: 'motelKey',
    name: 'Rusted Brass Key (#4)',
    tag: 'MEMORY 03 · CABIN DOOR',
    description: 'Heavy tarnished key on a cracked dark-green diamond fob.',
    whisper: '"Always leave the porch lamp on," they said, "so the dock can find its way back." Try the cabin door.',
    shiftNote: 'Unlocks the cabin door · memory tape loop awakens',
    unlocksStem: 'memoryTape',
  },
  {
    id: 'wristwatch',
    name: 'Stopped Wristwatch',
    tag: 'MEMORY 04 · 02:14 AM',
    description: 'Cracked crystal clouded with condensation. The crown is pulled gently out at 2:14.',
    whisper: 'Not broken—the crown was pulled out on purpose, holding the exact minute after midnight when the rain finally stopped.',
    shiftNote: 'Brushed drums enter · mist settles deeper over the lake',
    unlocksStem: 'brushedDrums',
  },
  {
    id: 'dinerMug',
    name: 'Chipped Diner Mug',
    tag: 'MEMORY 05 · BOOTH 2',
    description: 'Thick ceramic coffee mug stamped with a faded green pine.',
    whisper: 'Borrowed from the highway diner after midnight. Neither of you ever ordered the same pie twice, just to trade halves across the booth.',
    shiftNote: 'Warmth deepens inside the cabin · tape harmonics enrich',
    unlocksStem: 'memoryTape',
  },
  {
    id: 'matchbook',
    name: 'Damp Matchbook',
    tag: 'MEMORY 06 · FAR SHORE',
    description: 'Soggy cardboard matches from the bait shop by the cove. A tiny bird is sketched inside.',
    whisper: 'Inside the flap, in their crooked pencil: "Look across the water when the night gets too long." Someone just struck a light on the far shore.',
    shiftNote: 'A tiny amber lantern flickers across the fogged lake',
  },
];

export const RELIC_MAP: Record<RelicId, RelicDefinition> = Object.fromEntries(
  RELIC_CATALOG.map((r) => [r.id, r])
) as Record<RelicId, RelicDefinition>;
