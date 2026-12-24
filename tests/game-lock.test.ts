import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { FightPacket } from '@/lib/engine/Tick';
import { scenario } from './harness';

// Requests sent together must be played one after another, each from the state the last one left.

const sent = vi.hoisted(() => {
    process.env.APP_MODE = 'local';
    process.env.NEXT_PUBLIC_APP_MODE = 'local';
    return [] as FightPacket[];
});

vi.mock('@/server/auth', () => ({ auth: async () => null }));
vi.mock('@/server/db', () => {
    const game = { id: 'game', endedAt: null as Date | null, players: [{ userId: 'alice' }, { userId: 'bob' }] };
    return {
        prisma: {
            game: {
                findFirst: async () => ({ ...game }),
                update: async ({ data }: { data: object }) => Object.assign(game, data),
            },
            gamePlayer: {
                findFirst: async ({ where }: { where: { userId: string } }) => game.players.find(p => p.userId === where.userId) ?? null,
                findMany: async () => [{ userId: 'alice', side: 'player' }, { userId: 'bob', side: 'opposing' }],
            },
            gamePacket: { create: async () => new Promise(resolve => setTimeout(resolve, 5)), count: async () => 1 },
        },
    };
});
vi.mock('@/server/pusher', () => ({
    triggerFightPacket: async (user: string, _gameId: string, _n: number, packet: FightPacket) => void (user === 'alice' && sent.push(packet)),
    triggerSpectatorPacket: async () => {},
    triggerGameEnd: async () => {},
    triggerSpectatorGameEnd: async () => {},
}));

const { gameRouter } = await import('@/server/trpc/game');
const { kv } = await import('@/server/kv');

const callerFor = (id: string) => gameRouter.createCaller({ session: { user: { id, name: id, image: '' }, expires: '' } });
const alice = callerFor('alice');
const draw = (deck: 'main' | 'side') => alice.actionMessage({ gameId: 'game', data: { type: 'action', action: { type: 'draw', deck } } });

beforeEach(async () => {
    sent.length = 0;
    const s = scenario({ phase: 'draw', decks: { player: { main: ['wolf'], side: ['squirrel'] } } });
    await kv.setHost('game', s.host);
    await kv.setGameSides('game', { player: 'alice', opposing: 'bob' });
});

describe('requests sent together', () => {
    it('cannot draw from both decks', async () => {
        const results = await Promise.allSettled([draw('main'), draw('side')]);
        expect(results.map(r => r.status).sort()).toEqual(['fulfilled', 'rejected']);
        expect(sent).toHaveLength(1);
        expect((await kv.getHost('game'))!.fight.hands.player).toHaveLength(1);
    });

    it('do not block the game after a refused move', async () => {
        await expect(alice.actionMessage({ gameId: 'game', data: { type: 'action', action: { type: 'bellRing' } } })).rejects.toThrow();
        await draw('side');
    });

    it('cannot forfeit someone else\'s game', async () => {
        await expect(callerFor('carol').forfeit({ gameId: 'game' })).rejects.toThrow('not a player');
    });

    it('do not bring back a game that was forfeited', async () => {
        await Promise.allSettled([alice.forfeit({ gameId: 'game' }), draw('main')]);
        expect(await kv.getHost('game')).toBeNull();
    });
});
