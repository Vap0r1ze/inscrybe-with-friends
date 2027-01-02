import { beforeEach, describe, expect, it, vi } from 'vitest';

type Device = { endpoint: string, userId: string, p256dh: string, auth: string };

const mocks = vi.hoisted(() => {
    process.env.APP_MODE = 'local';
    process.env.NEXT_PUBLIC_APP_MODE = 'local';
    process.env.VAPID_PUBLIC_KEY = 'public';
    process.env.VAPID_PRIVATE_KEY = 'private';
    return {
        devices: [] as Device[],
        background: [] as Promise<unknown>[],
        sent: [] as { endpoint: string, title: string, body: string, tag: string }[],
        failWith: null as number | null,
        viewed: [] as string[],
    };
});

vi.mock('@vercel/functions', () => ({ waitUntil: (promise: Promise<unknown>) => void mocks.background.push(promise) }));
vi.mock('web-push', () => {
    class WebPushError extends Error {
        constructor(public statusCode: number) {
            super('failed');
        }
    }
    return {
        WebPushError,
        sendNotification: async ({ endpoint }: { endpoint: string }, payload: string) => {
            if (mocks.failWith) throw new WebPushError(mocks.failWith);
            mocks.sent.push({ endpoint, ...JSON.parse(payload) });
        },
    };
});
vi.mock('@/server/pusher', () => ({ getViewedPages: async (userId: string) => userId === 'alice' ? mocks.viewed : [] }));
vi.mock('@/server/db', () => ({
    prisma: {
        user: { findFirst: async ({ where }: { where: { id: string } }) => ({ name: where.id }) },
        pushSubscription: {
            findMany: async ({ where }: { where: { userId: string } }) => mocks.devices.filter(device => device.userId === where.userId),
            deleteMany: async ({ where }: { where: { endpoint: string } }) => {
                mocks.devices = mocks.devices.filter(device => device.endpoint !== where.endpoint);
            },
        },
    },
}));

const { isPushEndpoint, notifyAccepted, notifyGameOver, notifyRematch, notifyTurn } = await import('@/server/push');
const { getViewedPage } = await import('@/lib/realtimeChannels');

const titles = async () => {
    await Promise.all(mocks.background.splice(0));
    return mocks.sent.splice(0).map(({ title }) => title);
};

beforeEach(() => {
    mocks.failWith = null;
    mocks.devices = ['alice', 'bob'].map(userId => ({ endpoint: `https://fcm.googleapis.com/${userId}`, userId, p256dh: '', auth: '' }));
    mocks.viewed = [];
});

describe('notifications', () => {
    it('go to every device of the player', async () => {
        mocks.devices.push({ ...mocks.devices[0], endpoint: 'https://fcm.googleapis.com/phone' });
        notifyTurn('game', 'alice', 'bob');
        expect(await titles()).toEqual(['Your turn against bob', 'Your turn against bob']);
    });

    it('share a tag within a game', async () => {
        notifyTurn('game', 'alice', 'bob');
        notifyRematch('game', 'alice', 'bob');
        await Promise.all(mocks.background.splice(0));
        expect(mocks.sent.splice(0).map(({ tag }) => tag)).toEqual(['game', 'game']);
    });

    it.each(['/play', '/play/games?tab=live', '/play/game/game'])('are skipped while %s is on screen', async path => {
        mocks.viewed = [getViewedPage(path)!];
        notifyTurn('game', 'alice', 'bob');
        expect(await titles()).toEqual([]);
        mocks.viewed = [];
        notifyTurn('game', 'alice', 'bob');
        expect(await titles()).toHaveLength(1);
    });

    it('are sent while another game is on screen', async () => {
        mocks.viewed = [getViewedPage('/play/game/other')!];
        notifyTurn('game', 'alice', 'bob');
        expect(await titles()).toHaveLength(1);
    });

    it('are sent from pages without news', () => {
        for (const path of ['/play/edit-decks', '/play/bots', '/play/replay/game', '/', '/play/game']) expect(getViewedPage(path)).toBeNull();
    });

    it('skip whoever ended the game', async () => {
        notifyGameOver('game', ['alice', 'bob'], { winnerId: 'alice', ending: 'forfeit', forfeitedBy: 'bob' });
        expect(await titles()).toEqual(['You won against bob']);
        notifyGameOver('game', ['alice', 'bob'], { winnerId: 'alice', ending: 'claimed' });
        expect(await titles()).toEqual(['You lost to alice']);
        notifyGameOver('game', ['alice', 'bob'], { winnerId: 'alice', ending: 'played' });
        expect(await titles()).toEqual(['You won against bob', 'You lost to alice']);
    });

    it('tell the challenger who goes first', async () => {
        const challenge = { code: 'ABCDE', fromId: 'alice', deckId: 'deck', createdAt: 0 };
        notifyAccepted(challenge, 'game', 'bob', 'alice');
        await Promise.all(mocks.background.splice(0));
        expect(mocks.sent.splice(0)).toMatchObject([{ title: 'Bob accepted your challenge', body: 'You go first.' }]);
        mocks.viewed = [getViewedPage('/play/vs/abcde')!];
        notifyAccepted(challenge, 'game', 'bob', 'alice');
        expect(await titles()).toEqual([]);
    });

    it('forget devices that are gone, but not ones that fail for now', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
        mocks.failWith = 500;
        notifyTurn('game', 'alice', 'bob');
        await titles();
        expect(mocks.devices).toHaveLength(2);
        mocks.failWith = 410;
        notifyTurn('game', 'alice', 'bob');
        await titles();
        expect(mocks.devices.map(({ userId }) => userId)).toEqual(['bob']);
    });

    it('only go to known push services', () => {
        expect(isPushEndpoint('https://fcm.googleapis.com/fcm/send/abc')).toBe(true);
        expect(isPushEndpoint('https://web.push.apple.com/abc')).toBe(true);
        expect(isPushEndpoint('https://updates.push.services.mozilla.com/wpush/v2/abc')).toBe(true);
        expect(isPushEndpoint('http://fcm.googleapis.com/abc')).toBe(false);
        expect(isPushEndpoint('https://fcm.googleapis.com.example.com/abc')).toBe(false);
        expect(isPushEndpoint('https://localhost/abc')).toBe(false);
    });
});
