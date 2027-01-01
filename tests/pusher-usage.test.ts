import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { NextApiRequest, NextApiResponse } from 'next';

const mocks = vi.hoisted(() => ({
    get: vi.fn(),
    trigger: vi.fn(),
    sendToUser: vi.fn(),
    event: vi.fn(),
}));

vi.mock('@/lib/environment', () => ({ isLocalDevelopment: false }));
vi.mock('pusher', () => ({
    default: class {
        get = mocks.get;
        trigger = mocks.trigger;
        sendToUser = mocks.sendToUser;
    },
}));
vi.mock('@/server/logger', () => ({ logger: { event: mocks.event, flush: () => {} } }));

const { default: handler } = await import('@/pages/api/cron/connections');
const { triggerRematch } = await import('@/server/pusher');

async function request(authorization?: string) {
    const response = { status: vi.fn().mockReturnThis(), json: vi.fn().mockReturnThis() };
    await handler({ headers: { authorization } } as NextApiRequest, response as unknown as NextApiResponse);
    return response;
}

beforeEach(() => {
    vi.resetAllMocks();
    vi.stubEnv('CRON_SECRET', 'secret');
});

describe('pusher usage', () => {
    it('logs how many pages are connected', async () => {
        mocks.get.mockResolvedValue({ json: async () => ({ channels: { 'tab-a': {}, 'tab-b': {} } }) });
        const response = await request('Bearer secret');
        expect(response.status).toHaveBeenCalledWith(200);
        expect(mocks.get).toHaveBeenCalledWith({ path: '/channels', params: { filter_by_prefix: 'tab-' } });
        expect(mocks.event).toHaveBeenCalledWith('pusher.connections', expect.any(String), { connections: 2 });
    });

    it('refuses anyone without the secret', async () => {
        expect((await request()).status).toHaveBeenCalledWith(401);
        vi.stubEnv('CRON_SECRET', undefined);
        expect((await request('Bearer undefined')).status).toHaveBeenCalledWith(401);
        expect(mocks.get).not.toHaveBeenCalled();
    });

    it('logs each send, but not ones that fail', async () => {
        await triggerRematch(['alice', 'bob'], { gameId: 'game', code: null });
        const sent = mocks.event.mock.calls.map(([, , fields]) => fields.recipientId);
        expect(sent.sort()).toEqual(['alice', 'bob', undefined]);

        mocks.event.mockClear();
        mocks.trigger.mockRejectedValue(new Error('over the limit'));
        await expect(triggerRematch([], { gameId: 'game', code: null })).rejects.toThrow();
        expect(mocks.event).not.toHaveBeenCalled();
    });
});
