import type { ScenarioDef } from './reels';

const bell = { type: 'bellRing' } as const;

/**
 * Hand-written boards for the animation sandbox and the filmstrip baselines.
 * Each one runs real moves through the engine; only add one when you want an exact setup,
 * since "Find an example" can pull any event out of the seeded random games.
 */
export const scenarios: ScenarioDef[] = [
    {
        id: 'attack-blocked', name: 'Attack, blocked', action: 'Ring the bell',
        board: { field: { player: ['squirrel', 'grizzly', null, null], opposing: [null, 'sparrow', 'bullfrog', null] } },
        run: s => s.act('player', bell),
    },
    {
        id: 'attack-direct', name: 'Attack, direct', action: 'Ring the bell',
        board: { field: { player: [null, 'grizzly', 'wolf', null], opposing: [null, null, null, 'squirrel'] } },
        run: s => s.act('player', bell),
    },
    {
        id: 'scale-tips', name: 'Scale tips', action: 'Ring the bell twice in a row',
        board: { field: { player: ['grizzly', 'grizzly', null, null], opposing: [] }, decks: { opposing: { main: ['squirrel', 'squirrel'] } } },
        run: s => s.act('player', bell),
    },
    {
        id: 'sharp-quills', name: 'Sharp Quills', action: 'Ring the bell into a Porcupine',
        board: { field: { player: [null, 'stoat', null, null], opposing: [null, 'porcupine', null, null] } },
        run: s => s.act('player', bell),
    },
    {
        id: 'energy-gun', name: 'Shoot (Energy Gun)', action: 'Activate Energy Gun',
        board: { field: { player: [null, 'plasmaJimmy', null, null], opposing: [null, 'squirrel', null, null] }, energy: { player: 6 } },
        run: s => s.act('player', { type: 'activate', lane: 1, sigil: 'activatedDealDamage' }),
    },
    {
        id: 'sniper', name: 'Sniper', action: 'Ring the bell, then pick lane 4',
        board: { field: { player: [null, 'sniperBot', null, null], opposing: [null, null, null, 'squirrel'] } },
        run: async s => {
            await s.act('player', bell);
            await s.respond('player', { type: 'snipe', lane: 3 });
        },
    },
    {
        id: 'sacrifice', name: 'Sacrifice and play', action: 'Sacrifice a Squirrel for a Stoat',
        board: { field: { player: ['squirrel', null, null, null], opposing: [] }, hands: { player: ['stoat'] } },
        run: async s => {
            await s.act('player', { type: 'play', card: 0, lane: 0, sacs: [0] });
            await s.act('player', { type: 'play', card: 0, lane: 1 });
        },
    },
    {
        id: 'play', name: 'Play from hand', action: 'Play a Squirrel',
        board: { field: { player: [], opposing: [] }, hands: { player: ['squirrel', 'stoat'] } },
        run: s => s.act('player', { type: 'play', card: 0, lane: 2 }),
    },
    {
        id: 'hammer', name: 'Hammer', action: 'Hammer lane 2',
        board: { field: { player: [null, 'wolf', null, null], opposing: [] } },
        run: s => s.act('player', { type: 'hammer', lane: 1 }),
    },
    {
        id: 'strafe', name: 'Move (Sprinter)', action: 'Ring the bell',
        board: { field: { player: [null, 'elk', null, null], opposing: [] } },
        run: s => s.act('player', bell),
    },
    {
        id: 'strafe-blocked', name: 'Move, blocked', action: 'Ring the bell',
        board: { field: { player: ['squirrel', 'elk', 'squirrel', null], opposing: [] } },
        run: s => s.act('player', bell),
    },
    {
        id: 'push', name: 'Push (Hefty)', action: 'Ring the bell',
        board: { field: { player: [null, 'mooseBuck', 'squirrel', null], opposing: [] } },
        run: s => s.act('player', bell),
    },
    {
        id: 'flip', name: 'Flip (Waterborne)', action: 'Ring the bell',
        board: { field: { player: [null, null, 'salmon', null], opposing: [] } },
        run: s => s.act('player', bell),
    },
    {
        id: 'draw', name: 'Draw', action: 'Draw from your deck',
        board: { phase: 'draw', field: { player: [], opposing: [] }, decks: { player: { main: ['wolf', 'stoat'] } } },
        run: s => s.act('player', { type: 'draw', deck: 'main' }),
    },
    {
        id: 'transform', name: 'Transform (Fledgling)', action: 'Engine event: an Elk Fawn grows up',
        board: { field: { player: [null, 'elkCub', null, null], opposing: [] } },
        run: s => s.run({ type: 'transform', pos: ['player', 1], card: { print: 'elk', state: { power: 2, health: 4, sigils: ['strafe'] } } }),
    },
    {
        id: 'heal-stats', name: 'Heal, stats, new sigil', action: 'Engine events on a Wolf',
        board: { field: { player: [null, 'wolf', null, null], opposing: [] } },
        run: s => s.run(
            { type: 'stats', pos: ['player', 1], power: 1 },
            { type: 'heal', pos: ['player', 1], amount: 1 },
            { type: 'newSigil', pos: ['field', ['player', 1]], sigil: 'airborne' },
        ),
    },
];
