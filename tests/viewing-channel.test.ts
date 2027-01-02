import { describe, expect, it, vi } from 'vitest';

vi.hoisted(() => {
    process.env.APP_MODE = 'local';
    process.env.NEXT_PUBLIC_APP_MODE = 'local';
});
vi.mock('@/server/auth', () => ({ auth: async () => null }));
vi.mock('@/server/db', () => ({ prisma: {} }));

const { pusherRouter } = await import('@/server/trpc/pusher');
const { viewingPrefix } = await import('@/lib/realtimeChannels');

const authorize = (id: string, channelName: string) => pusherRouter
    .createCaller({ session: { user: { id, name: id, image: '' }, expires: '' } })
    .authorize({ socketId: '1.1', channelName });

describe('the channel of the page a player has open', () => {
    it('is only for that player, so nobody can silence their notifications', async () => {
        await expect(authorize('alice', `${viewingPrefix('alice')}games`)).resolves.toBeTruthy();
        await expect(authorize('bob', `${viewingPrefix('alice')}games`)).rejects.toThrow('isn\'t yours');
    });
});
