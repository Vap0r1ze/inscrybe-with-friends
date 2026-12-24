import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CLAIM_AFTER } from '@/lib/constants';
import { scenario } from './harness';

// A game left on someone's turn for long enough can be claimed by their opponent, and only by them.

const game = vi.hoisted(() => {
    process.env.APP_MODE = 'local';
    process.env.NEXT_PUBLIC_APP_MODE = 'local';
    return {
        id: 'game',
        vsBot: false,
        endedAt: null as Date | null,
        winnerId: null as string | null,
        createdAt: new Date(),
        packets: [{ packet: { settled: [] } }],
        players: [
            { userId: 'alice', side: 'player', user: { id: 'alice', name: 'alice' } },
            { userId: 'bob', side: 'opposing', user: { id: 'bob', name: 'bob' } },
        ],
    };
});
const lastMove = vi.hoisted(() => ({ createdAt: new Date() }));

vi.mock('@/server/auth', () => ({ auth: async () => null }));
vi.mock('@/server/db', () => ({
    prisma: {
        game: {
            findFirst: async () => ({ ...game }),
            update: async ({ data }: { data: object }) => Object.assign(game, data),
        },
        gamePlayer: {
            findFirst: async ({ where }: { where: { userId: string } }) => game.players.find(p => p.userId === where.userId) ?? null,
            findMany: async () => game.players,
        },
        gamePacket: { create: async () => {}, count: async () => 1, findFirst: async () => lastMove },
    },
}));
vi.mock('@/server/pusher', () => ({
    triggerFightPacket: async () => {},
    triggerSpectatorPacket: async () => {},
    triggerGameEnd: async () => {},
    triggerSpectatorGameEnd: async () => {},
}));

const { gameRouter } = await import('@/server/trpc/game');
const { kv } = await import('@/server/kv');

const callerFor = (id: string) => gameRouter.createCaller({ session: { user: { id, name: id, image: '' }, expires: '' } });
const claim = (id: string) => callerFor(id).claimWin({ gameId: 'game' });

// It's alice's turn, and has been for `idle`
const setup = async (idle: number) => {
    Object.assign(game, { vsBot: false, endedAt: null, winnerId: null });
    await kv.flushGame('game');
    await kv.setHost('game', scenario({ phase: 'play' }).host);
    await kv.setGameSides('game', { player: 'alice', opposing: 'bob' });
    await kv.setTurnStart('game', Date.now() - idle);
};
beforeEach(() => setup(CLAIM_AFTER + 1000));

describe('claiming a win', () => {
    it('gives the waiting player the win', async () => {
        await claim('bob');
        expect(game.winnerId).toBe('bob');
        expect(await kv.getHost('game')).toBeNull();
    });

    it('waits until the time is up', async () => {
        await setup(CLAIM_AFTER - 60_000);
        await expect(claim('bob')).rejects.toThrow('still has time');
    });

    it('is not for the player whose turn it is, or for watchers', async () => {
        await expect(claim('alice')).rejects.toThrow('your turn');
        await expect(claim('carol')).rejects.toThrow('not a player');
    });

    it('is not for bot games', async () => {
        game.vsBot = true;
        await expect(claim('bob')).rejects.toThrow('bot');
    });

    it('starts over for the other player once the turn is passed', async () => {
        await callerFor('alice').actionMessage({ gameId: 'game', data: { type: 'action', action: { type: 'bellRing' } } });
        await expect(claim('alice')).rejects.toThrow('still has time');
    });

    it('uses the last move in games from before turn times were saved', async () => {
        await kv.flushGame('game');
        await kv.setHost('game', scenario({ phase: 'play' }).host);
        lastMove.createdAt = new Date();
        await expect(claim('bob')).rejects.toThrow('still has time');
        lastMove.createdAt = new Date(Date.now() - CLAIM_AFTER - 1000);
        await claim('bob');
        expect(game.winnerId).toBe('bob');
    });
});
