import { TRPCError } from '@trpc/server';
import { Prisma } from '@prisma/client';
import { createHmac, randomUUID } from 'crypto';
import { prisma } from './db';
import { kv } from './kv';
import { LogContext, logger } from './logger';
import { triggerGameEnd, triggerSpectatorGameEnd } from './pusher';
import { FightHost, createFightHost, createTick } from '@/lib/engine/Host';
import { FIGHT_SIDES, FightSide, createFight } from '@/lib/engine/Fight';
import { FightPacket, startGame } from '@/lib/engine/Tick';
import { shuffleDecks } from '@/lib/engine/random';
import { Event, translateEvent } from '@/lib/engine/Events';
import { GameStart } from '@/lib/engine/replay';
import { RulesetId } from '@/lib/defs/prints';
import { defaultFightOptions, zDeckCards } from '@/lib/online/z';
import { clone, entries, fromEntries } from '@/lib/utils';

export const newTick = (host: FightHost, ctx?: LogContext) => {
    const tick = createTick(host, {
        adapter: shuffleDecks,
        logger: {
            warn: (msg) => logger.warn(msg, ctx),
            error: (msg) => logger.error(msg, ctx),
            debug: (msg) => logger.debug(msg, ctx),
            info: (msg) => logger.info(msg, ctx),
        },
    });
    return tick;
};

/** How long a request waits for the game's current move to finish. */
const GAME_LOCK_WAIT = 5000;

/**
 * Runs `run` while nothing else can change the game. Read the game inside it: a game read before
 * another move finished would undo that move when saved.
 */
export async function withGameLock<T>(gameId: string, run: () => Promise<T>): Promise<T> {
    const deadline = Date.now() + GAME_LOCK_WAIT;
    while (!await kv.claimGame(gameId)) {
        if (Date.now() >= deadline) throw new TRPCError({ code: 'CONFLICT', message: 'Game is already processing an action' });
        await new Promise(resolve => setTimeout(resolve, 50));
    }
    try {
        return await run();
    } finally {
        await kv.releaseGame(gameId);
    }
}

// Saves a packet and returns what each player is allowed to see of it
export const handlePacket = async (gameId: string, packet: FightPacket, opts: {
    sideUsers?: Record<FightSide, string>,
    /** Saved with the opening packet, for replays. */
    start?: GameStart,
} = {}) => {
    const sideUsers = opts.sideUsers ?? await (async () => {
        const players = await prisma.gamePlayer.findMany({
            where: { gameId },
        });
        const playerId = players.find(p => p.side === 'player')?.userId;
        const opposingId = players.find(p => p.side === 'opposing')?.userId;
        if (!playerId || !opposingId) throw new TRPCError({ code: 'BAD_REQUEST', message: 'Game is missing players' });
        return { player: playerId, opposing: opposingId };
    })();

    // TODO: prevent by chunking packets
    if (JSON.stringify(packet).length > 10_000)
        throw new TRPCError({ code: 'BAD_REQUEST', message: 'Packet is too large' });

    await prisma.gamePacket.create({
        data: {
            gameId,
            packet: { ...packet, ...(opts.start && { start: opts.start }) } as unknown as Prisma.JsonObject,
        },
    });

    const outboundPackets = fromEntries(entries(sideUsers).map(([side]): [FightSide, FightPacket] => {
        const events = clone(packet.settled).map(e => translateEvent(e, side)).filter(e => e) as Event[];
        return [side, { settled: events }];
    }));

    return outboundPackets;
};

/**
 * What decides a game's shuffles and dice. Players can see the game id in the address bar, so it's mixed with a
 * secret: otherwise anyone could work out both decks from it.
 */
function gameSeed(gameId: string): string {
    const secret = process.env.AUTH_SECRET || process.env.NEXTAUTH_SECRET;
    if (!secret) throw new Error('AUTH_SECRET or NEXTAUTH_SECRET is missing');
    return createHmac('sha256', secret).update(`game-seed:${gameId}`).digest('hex');
}

export type GameDeck = { id: string; cards: unknown };

export async function createGame(
    sides: Record<FightSide, string>,
    decks: Record<FightSide, GameDeck>,
    ruleset: RulesetId | undefined,
    ctx: LogContext = {},
) {
    const fight = createFight(defaultFightOptions(ruleset), ['player', 'opposing'], {
        player: zDeckCards.parse(decks.player.cards),
        opposing: zDeckCards.parse(decks.opposing.cards),
    });
    const start: GameStart = {
        opts: fight.opts,
        deckSizes: fromEntries(FIGHT_SIDES.map(side => [side, { ...fight.players[side].deckSizes }])),
    };
    const gameId = randomUUID();
    const host = createFightHost(fight, gameSeed(gameId));

    logger.debug('Starting game', { ...ctx, gameId });

    const tick = newTick(host, { ...ctx, gameId });
    const initPacket = await startGame(tick);

    await prisma.game.create({
        data: {
            id: gameId,
            players: { createMany: { data: FIGHT_SIDES.map(side => ({
                userId: sides[side],
                side,
                deckId: decks[side].id,
            })) } },
        },
    });

    await kv.setHost(gameId, host);
    await kv.setGameSides(gameId, sides);
    await handlePacket(gameId, initPacket, { sideUsers: sides, start });

    logger.debug('Game started', { ...ctx, gameId });
    return gameId;
}

export async function endGame(gameId: string, winnerId: string | null, message: string) {
    await kv.flushGame(gameId);
    const game = await prisma.game.update({
        where: { id: gameId },
        data: { endedAt: new Date(), winnerId },
        include: { players: true },
    });

    await Promise.all([
        ...game.players.map(player => triggerGameEnd(player.userId, gameId, message)),
        triggerSpectatorGameEnd(gameId, message),
    ]);
}
