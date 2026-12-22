import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';

const HOUR = 60 * 60 * 1000;
const avatarUrl = (hash: string) => `https://cdn.discordapp.com/avatars/42/${hash}.png`;

const mocks = vi.hoisted(() => ({
    user: { image: '', connections: [{ connectionId: '42' }] },
    background: [] as Promise<unknown>[],
}));

vi.mock('@vercel/functions', () => ({
    waitUntil: (promise: Promise<unknown>) => void mocks.background.push(promise),
}));
vi.mock('@/server/kv', async () => ({ redis: (await import('@/server/memory-cache')).memoryCache }));
vi.mock('@/server/db', () => ({
    prisma: {
        user: {
            findFirst: async () => ({ ...mocks.user }),
            update: async ({ data }: { data: { image: string } }) => void Object.assign(mocks.user, data),
        },
    },
}));

const { getAvatar, saveAvatar } = await import('@/server/avatar');

describe('avatar cache', () => {
    let userId = 0;
    let id: string;
    const discord = vi.fn();
    const discordHas = (hash: string) => discord.mockImplementation(async () => Response.json({ id: '42', avatar: hash, discriminator: '0' }));

    beforeEach(async () => {
        vi.useFakeTimers();
        vi.stubEnv('DISCORD_CLIENT_TOKEN', 'token');
        vi.stubGlobal('fetch', discord);
        vi.spyOn(console, 'error').mockImplementation(() => {});
        discord.mockReset();
        mocks.background.length = 0;
        id = `user-${userId++}`;
        await saveAvatar(id, avatarUrl('old'));
        discordHas('new');
    });
    afterEach(() => {
        vi.useRealTimers();
        vi.unstubAllEnvs();
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    it('does not ask Discord while fresh', async () => {
        vi.advanceTimersByTime(HOUR - 1);
        expect(await getAvatar(id)).toBe(avatarUrl('old'));
        expect(discord).not.toHaveBeenCalled();
    });

    it('returns a stale avatar without waiting, and looks it up once', async () => {
        vi.advanceTimersByTime(HOUR + 1);
        let answer!: (response: Response) => void;
        discord.mockImplementation(() => new Promise(resolve => answer = resolve));

        const shown = await Promise.all([getAvatar(id), getAvatar(id), getAvatar(id)]);
        expect(shown).toEqual(Array(3).fill(avatarUrl('old')));
        await vi.waitFor(() => expect(discord).toHaveBeenCalledTimes(1));

        answer(Response.json({ id: '42', avatar: 'new', discriminator: '0' }));
        await Promise.all(mocks.background);
        expect(await getAvatar(id)).toBe(avatarUrl('new'));
        expect(discord).toHaveBeenCalledTimes(1);
    });

    it('waits for a new avatar once the old one is too old', async () => {
        vi.advanceTimersByTime(25 * HOUR + 1);
        expect(await getAvatar(id)).toBe(avatarUrl('new'));
    });

    it('keeps the old avatar when Discord fails, and retries after 5 minutes', async () => {
        vi.advanceTimersByTime(HOUR + 1);
        discord.mockRejectedValue(new Error('down'));
        expect(await getAvatar(id)).toBe(avatarUrl('old'));
        await Promise.all(mocks.background);
        expect(await getAvatar(id)).toBe(avatarUrl('old'));
        expect(discord).toHaveBeenCalledTimes(1);

        vi.advanceTimersByTime(5 * 60 * 1000 + 1);
        discordHas('new');
        await getAvatar(id);
        await Promise.all(mocks.background);
        expect(await getAvatar(id)).toBe(avatarUrl('new'));
    });
});
