import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => {
    process.env.APP_MODE = 'local';
    process.env.NEXT_PUBLIC_APP_MODE = 'local';
    return { vsBot: true, humanSide: 'opposing' };
});

vi.mock('@/server/auth', () => ({ auth: async () => null }));
vi.mock('@/server/db', () => ({
    prisma: {
        game: {
            findFirst: async () => ({
                id: 'game', vsBot: db.vsBot, endedAt: new Date(), winnerId: 'alice',
                players: [
                    { userId: 'robo', side: db.humanSide === 'player' ? 'opposing' : 'player', user: { id: 'robo', name: 'robo', bot: db.vsBot ? { userId: 'robo' } : null } },
                    { userId: 'alice', side: db.humanSide, user: { id: 'alice', name: 'alice', bot: null } },
                ],
                packets: [{ packet: { settled: [], start: { opts: {}, deckSizes: {} } } }],
            }),
        },
    },
}));

const { gameRouter } = await import('@/server/trpc/game');
const replayFor = (id: string | null) => gameRouter
    .createCaller({ session: id ? { user: { id, name: id, image: '' }, expires: '' } : null })
    .replay({ gameId: 'game' });

beforeEach(() => void Object.assign(db, { vsBot: true, humanSide: 'opposing' }));

describe('replay side', () => {
    it.each(['player', 'opposing'])('shows a bot game from the human side (%s) to everyone', async side => {
        db.humanSide = side;
        for (const id of ['alice', 'carol', null]) expect((await replayFor(id)).side).toBe(side);
    });

    it('shows a game between people from your own side, with no side for others', async () => {
        db.vsBot = false;
        expect((await replayFor('alice')).side).toBe('opposing');
        expect((await replayFor('robo')).side).toBe('player');
        expect((await replayFor('carol')).side).toBeNull();
    });

    it('sends only the id, name and side of each player', async () => {
        for (const player of (await replayFor(null)).players) expect(Object.keys(player).sort()).toEqual(['id', 'name', 'side']);
    });
});
