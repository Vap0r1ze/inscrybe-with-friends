import { beforeEach, describe, expect, it, vi } from 'vitest';
import { STARTER_DECK } from '@/lib/bot/decks';
import { BOT_LEVELS } from '@/lib/bot/levels';
import { FIGHT_SIDES, FightSide, createFight } from '@/lib/engine/Fight';
import { createFightHost, createTick } from '@/lib/engine/Host';
import { shuffleDecks } from '@/lib/engine/random';
import { handleAction, startGame } from '@/lib/engine/Tick';
import { defaultFightOptions } from '@/lib/online/z';

// Local mode keeps games in memory instead of Redis
vi.hoisted(() => { process.env.APP_MODE = 'local'; });

const packets = vi.hoisted(() => [] as unknown[]);
const onPacket = vi.hoisted(() => ({ run: async () => {} }));
vi.mock('@/server/db', () => ({
    prisma: { gamePacket: { create: async ({ data }: { data: unknown }) => {
        packets.push(data);
        await onPacket.run();
    }, count: async () => 1 } },
}));

const { kv } = await import('@/server/kv');
const { startBotTurn } = await import('@/server/bots');
const { withGameLock } = await import('@/server/gameLock');

const sides = { player: 'human', opposing: 'bot' };
const settings = BOT_LEVELS.easy;

/** A saved game against a bot, either on its turn or on the human's. */
async function newGame(gameId: string, turn: FightSide) {
    const host = createFightHost(createFight(defaultFightOptions(), FIGHT_SIDES, { player: STARTER_DECK, opposing: STARTER_DECK }), gameId);
    const tick = createTick(host, { adapter: shuffleDecks });
    await startGame(tick);
    if (turn === 'opposing') await handleAction(tick, 'player', { type: 'bellRing' });
    await kv.setHost(gameId, host);
    await kv.setGameSides(gameId, sides);
    await kv.setGameBot(gameId, { side: 'opposing', settings });
}

const turnOf = async (gameId: string) => (await kv.getHost(gameId))?.fight.turn.side;
const settle = () => new Promise(resolve => setTimeout(resolve, 200));

describe('startBotTurn', () => {
    beforeEach(() => {
        packets.length = 0;
        onPacket.run = async () => {};
    });

    it('plays until it is the other player\'s turn', async () => {
        await newGame('plays', 'opposing');
        startBotTurn('plays');
        await vi.waitFor(async () => expect(await turnOf('plays')).toBe('player'));
        expect(packets.length).toBeGreaterThan(1);
    });

    it('does nothing on the other player\'s turn', async () => {
        await newGame('waits', 'player');
        startBotTurn('waits');
        await settle();
        expect(packets).toEqual([]);
    });

    it('takes the same turn once, however often it is started', async () => {
        await newGame('once', 'opposing');
        const alone = await (async () => {
            startBotTurn('once');
            await vi.waitFor(async () => expect(await turnOf('once')).toBe('player'));
            await settle();
            return packets.splice(0).length;
        })();
        expect(alone).toBeGreaterThan(0);

        await newGame('once', 'opposing');
        let running = 0;
        let most = 0;
        onPacket.run = async () => {
            most = Math.max(most, ++running);
            await new Promise(resolve => setTimeout(resolve, 5));
            running--;
        };
        for (let i = 0; i < 5; i++) startBotTurn('once');
        await vi.waitFor(async () => expect(await turnOf('once')).toBe('player'));
        await settle();
        expect(most).toBe(1);
    });

    it('leaves the turn to a run that is still going, and picks it up once that one is gone', async () => {
        await newGame('died', 'opposing');
        expect(await kv.claimBotTurn('died')).toBe(true); // a run that then dies
        startBotTurn('died');
        await settle();
        expect(packets).toEqual([]);

        await kv.releaseBotTurn('died'); // what its time limit does
        startBotTurn('died');
        await vi.waitFor(async () => expect(await turnOf('died')).toBe('player'));
    });

    it('does not bring back a game that ended while it was thinking', async () => {
        await newGame('forfeit', 'opposing');
        // Forfeiting waits for the move being played, like in the game router
        let packetsAtEnd = -1;
        let forfeit: Promise<void> | undefined;
        onPacket.run = async () => {
            forfeit ??= withGameLock('forfeit', async () => {
                await kv.flushGame('forfeit');
                packetsAtEnd = packets.length;
            });
        };
        startBotTurn('forfeit');
        await vi.waitFor(() => expect(packetsAtEnd).toBeGreaterThan(0));
        await settle();
        expect(packets).toHaveLength(packetsAtEnd);
        expect(await kv.getHost('forfeit')).toBeNull();
    });
});
