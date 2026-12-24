import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { startGame, translatePacket } from '@/lib/engine/Tick';
import { createTick } from '@/lib/engine/Host';
import { shuffleDecks } from '@/lib/engine/random';
import type { NumberedPacket } from '@/server/pusher';
import type { PlayerMessage } from '@/lib/engine/Actions';
import { translateFight } from '@/lib/engine/Fight';
import { clone } from '@/lib/utils';
import { scenario } from './harness';

// Live packets can get lost. The page has to notice, get them, and play each one once and in order.

const db = vi.hoisted(() => {
    process.env.APP_MODE = 'local';
    process.env.NEXT_PUBLIC_APP_MODE = 'local';
    const players = [
        { userId: 'alice', side: 'player', user: { id: 'alice', name: 'alice' } },
        { userId: 'bob', side: 'opposing', user: { id: 'bob', name: 'bob' } },
    ];
    return {
        game: { id: 'game', vsBot: false, endedAt: null as Date | null, winnerId: null as string | null, players },
        rows: [] as { packet: unknown }[],
        // Live packets on their way to alice
        sent: [] as unknown[],
        missed: 0,
        offline: 0,
    };
});

vi.mock('@/hooks/useAudio', () => ({ triggerEventSound: vi.fn(), triggerActionSound: vi.fn(), triggerSound: vi.fn() }));
vi.mock('@/server/auth', () => ({ auth: async () => null }));
vi.mock('@/server/db', () => ({
    prisma: {
        game: { findFirst: async () => ({ ...db.game }) },
        gamePacket: {
            create: async ({ data }: { data: { packet: unknown } }) => void db.rows.push(structuredClone({ packet: data.packet })),
            count: async () => db.rows.length,
            findMany: async ({ skip = 0 }: { skip?: number }) => structuredClone(db.rows.slice(skip)),
        },
    },
}));
vi.mock('@/server/pusher', () => ({
    triggerFightPacket: async (user: string, _gameId: string, n: number, packet: unknown) => void (user === 'alice' && db.sent.push({ n, packet })),
    triggerSpectatorPacket: async () => {},
}));
vi.mock('@/lib/trpc', () => ({
    trpcProxy: {
        game: {
            actionMessage: { mutate: (input: never) => callerFor('alice').actionMessage(input) },
            missed: {
                query: async (input: never) => {
                    db.missed++;
                    if (db.offline-- > 0) throw new Error('Failed to fetch');
                    return callerFor('alice').missed(input);
                },
            },
        },
    },
}));

const { gameRouter } = await import('@/server/trpc/game');
const { playMove } = await import('@/server/games');
const { kv } = await import('@/server/kv');
const { useGameStore } = await import('@/hooks/useGameStore');
const { useClientStore } = await import('@/hooks/useClientStore');

const callerFor = (id: string | null) => gameRouter.createCaller({ session: id ? { user: { id, name: id, image: '' }, expires: '' } : null });
const sides = { player: 'alice', opposing: 'bob' };
const draw: PlayerMessage = { type: 'action', action: { type: 'draw', deck: 'main' } };
const bell: PlayerMessage = { type: 'action', action: { type: 'bellRing' } };

const store = () => useGameStore.getState();
const client = () => useClientStore.getState().clients.game!;
const alice = (message: PlayerMessage) => store().sendPlayerMessage('game', message);
const bob = (message: PlayerMessage) => playMove('game', sides, 'opposing', message);
/** Takes the live packets sent so far, without them having arrived. */
const take = () => db.sent.splice(0) as NumberedPacket[];
const arrive = (packets: NumberedPacket[]) => { for (const packet of packets) store().receiveCloudPacket('game', clone(packet)); };

async function expectCaughtUp() {
    useClientStore.getState().flush('game');
    const host = (await kv.getHost('game'))!;
    const truth = translateFight(host.fight, 'player', host.decks);
    expect(client().fight.turn).toEqual(truth.turn);
    expect(client().fight.field).toEqual(truth.field);
    expect(client().fight.hands.player).toEqual(truth.hands.player);
    expect(client().fight.players).toEqual(truth.players);
    expect(client().fight.points).toEqual(truth.points);
}

beforeEach(async () => {
    vi.useFakeTimers();
    Object.assign(db, { sent: [], missed: 0, offline: 0, rows: [] });
    Object.assign(db.game, { endedAt: null, winnerId: null });
    const s = scenario({
        phase: 'draw',
        field: { player: ['wolf', null, null, null], opposing: [null, 'sparrow', null, null] },
        decks: { player: { main: ['stoat', 'wolf', 'adder'], side: ['squirrel'] }, opposing: { main: ['wolf', 'stoat', 'adder'], side: ['squirrel'] } },
    });
    // Cards get their uids at the first settle
    await s.run();
    const { host } = s;
    db.rows.push({ packet: { settled: [] } });
    host.updates = 1;
    await kv.setHost('game', host);
    await kv.setGameSides('game', sides);
    useClientStore.getState().newClient('game', clone(translateFight(host.fight, 'player', host.decks)));
    useClientStore.getState().setClient('game', client => ({ ...client, received: 1 }));
    store().newCloudGame('game');
});
afterEach(() => {
    useClientStore.getState().deleteClient('game');
    vi.useRealTimers();
});

describe('missed packets', () => {
    it('plays your own move from the answer to it, and its live packet only once', async () => {
        await alice(draw);
        expect(client().received).toBe(2);
        await expectCaughtUp();
        expect(client().fight.hands.player).toHaveLength(1);
        arrive(take());
        await expectCaughtUp();
        expect(db.missed).toBe(0);
    });

    it('plays packets in order when a later one comes first', async () => {
        await alice(draw);
        await alice(bell);
        take();
        await bob(draw);
        await bob(bell);
        const [first, second] = take();
        arrive([second]);
        expect(client().received).toBe(3);
        arrive([first]);
        expect(client().received).toBe(5);
        await vi.advanceTimersByTimeAsync(1000);
        expect(db.missed).toBe(0);
        await expectCaughtUp();
    });

    it('gets a lost move of the opponent once the next one arrives', async () => {
        await alice(draw);
        await alice(bell);
        take();
        await bob(draw);
        take();
        await bob(bell);
        arrive(take());
        await vi.advanceTimersByTimeAsync(1000);
        expect(db.missed).toBe(1);
        expect(client().received).toBe(5);
        await expectCaughtUp();
    });

    it('catches up after a refused move', async () => {
        await alice(draw);
        await alice(bell);
        await bob(draw);
        await bob(bell);
        await playMove('game', sides, 'player', draw);
        take();
        await expect(alice(draw)).rejects.toThrow('Invalid action');
        await store().catchUp('game');
        expect(client().received).toBe(6);
        await expectCaughtUp();
    });

    it('keeps trying while offline', async () => {
        await playMove('game', sides, 'player', draw);
        db.offline = 2;
        const done = store().catchUp('game');
        await vi.advanceTimersByTimeAsync(5000);
        await done;
        expect(db.missed).toBe(3);
        await expectCaughtUp();
    });

    it('also finds out that the game ended', async () => {
        Object.assign(db.game, { endedAt: new Date(), winnerId: 'bob' });
        await store().catchUp('game');
        expect(client().endMessage).toBe('bob won!');
    });
});

describe('what missed packets show', () => {
    beforeEach(async () => {
        const { host } = scenario({ decks: { player: { main: ['stoat', 'wolf', 'adder', 'wolf'], side: ['squirrel'] }, opposing: { main: ['wolf', 'stoat', 'adder', 'wolf'], side: ['squirrel'] } } });
        db.rows.length = 0;
        const opening = await startGame(createTick(host, { adapter: shuffleDecks }));
        db.rows.push({ packet: { ...opening, start: { secret: true } } });
    });
    const cardsSeen = async (id: string | null) => {
        const { packets } = await callerFor(id).missed({ gameId: 'game', after: 0 });
        expect(packets.map(p => Object.keys(p.packet))).toEqual([['settled']]);
        return packets[0].packet.settled.flatMap(e => e.type === 'draw' && (e.card || e.source || e.idx != null) ? [e.side] : []);
    };

    it('is only your own hand', async () => {
        expect(new Set(await cardsSeen('alice'))).toEqual(new Set(['player']));
        // bob sees himself as the player too
        expect(new Set(await cardsSeen('bob'))).toEqual(new Set(['player']));
    });

    it('is no hand at all for watchers', async () => {
        expect(await cardsSeen('carol')).toEqual([]);
        expect(await cardsSeen(null)).toEqual([]);
        const live = translatePacket(db.rows[0].packet as never, 'player', true, true);
        expect((await callerFor(null).missed({ gameId: 'game', after: 0 })).packets[0].packet).toEqual(live);
    });
});
