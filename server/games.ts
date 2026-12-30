import { TRPCError } from '@trpc/server';
import { Prisma } from '@prisma/client';
import { createHmac, randomUUID } from 'crypto';
import { prisma } from './db';
import { GameBot, kv } from './kv';
import { GameEnding, LogContext, Seat, logger } from './logger';
import { NumberedPacket, triggerFightPacket, triggerGameEnd, triggerSpectatorGameEnd, triggerSpectatorPacket } from './pusher';
import { FightHost, createFightHost, createTick } from '@/lib/engine/Host';
import { FIGHT_SIDES, FightSide, createFight, getMover } from '@/lib/engine/Fight';
import { FightPacket, handleMessage, startGame, translatePacket } from '@/lib/engine/Tick';
import { getLevelName } from '@/lib/bot/levels';
import { shuffleDecks } from '@/lib/engine/random';
import { FightError, INTERNAL_ERRORS } from '@/lib/engine/Errors';
import { Event, translateEvent } from '@/lib/engine/Events';
import type { PlayerMessage } from '@/lib/engine/Actions';
import { GameStart } from '@/lib/engine/replay';
import { RulesetId } from '@/lib/defs/prints';
import { DEFAULT_GAME_SETTINGS, GameSettings, describeChanges, getDefaultSettings, toFightOptions, zGameSettings } from '@/lib/gameSettings';
import { zDeckCards } from '@/lib/online/z';
import { clone, entries, fromEntries, minutesSince } from '@/lib/utils';

// Watchers see the board from the 'player' side, with both hands hidden
export const SPECTATOR_SIDE: FightSide = 'player';
// Every game starts with the 'player' side's turn
const FIRST_SIDE: FightSide = 'player';
const SECOND_SIDE: FightSide = 'opposing';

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
export function gameSeed(gameId: string): string {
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
    { gameId = randomUUID(), bot, settings = getDefaultSettings(ruleset ?? 'imfComp') }: { gameId?: string, bot?: GameBot, settings?: GameSettings } = {},
) {
    const cards = {
        player: zDeckCards.parse(decks.player.cards),
        opposing: zDeckCards.parse(decks.opposing.cards),
    };
    const fight = createFight(toFightOptions(settings, ruleset), ['player', 'opposing'], cards);
    const start: GameStart = {
        opts: fight.opts,
        settings,
        deckSizes: fromEntries(FIGHT_SIDES.map(side => [side, { ...fight.players[side].deckSizes }])),
    };
    const host = createFightHost(fight, gameSeed(gameId));

    logger.debug('Starting game', { ...ctx, gameId });

    const tick = newTick(host, { ...ctx, gameId });
    const initPacket = await startGame(tick);
    host.updates = 1;

    const { players } = await prisma.game.create({
        data: {
            id: gameId,
            vsBot: !!bot,
            players: { createMany: { data: FIGHT_SIDES.map(side => ({
                userId: sides[side],
                side,
                deckId: decks[side].id,
            })) } },
        },
        select: { players: { select: { side: true, user: { select: { name: true } } } } },
    });
    const nameOf = (side: FightSide) => players.find(player => player.side === side)?.user.name;

    await kv.setHost(gameId, host);
    await kv.setTurnStart(gameId, Date.now());
    await kv.setGameSides(gameId, sides);
    if (bot) await kv.setGameBot(gameId, bot);
    await handlePacket(gameId, initPacket, { sideUsers: sides, start });

    logger.event('game.started', 'Game started', {
        ...ctx,
        gameId,
        ruleset: fight.opts.ruleset,
        settings: describeChanges(settings, ruleset),
        against: bot ? 'bot' : 'player',
        ...(bot && { botId: sides[bot.side], botLevel: getLevelName(bot.settings) }),
        firstId: sides[FIRST_SIDE],
        firstName: nameOf(FIRST_SIDE),
        firstDeckId: decks[FIRST_SIDE].id,
        firstCards: cards[FIRST_SIDE].main,
        firstSideCards: cards[FIRST_SIDE].side,
        secondId: sides[SECOND_SIDE],
        secondName: nameOf(SECOND_SIDE),
        secondDeckId: decks[SECOND_SIDE].id,
        secondCards: cards[SECOND_SIDE].main,
        secondSideCards: cards[SECOND_SIDE].side,
    });
    logCards(gameId, host, initPacket, sides, bot, true);
    return gameId;
}

/** The settings a game was started with, for its rematch. */
export async function getGameSettings(gameId: string): Promise<GameSettings> {
    const opening = await prisma.gamePacket.findFirst({ where: { gameId }, orderBy: { createdAt: 'asc' }, select: { packet: true } });
    const { start } = (opening?.packet ?? {}) as { start?: GameStart };
    return zGameSettings.catch(DEFAULT_GAME_SETTINGS).parse(start?.settings);
}

const seatOf = (side: FightSide, bot: GameBot | null | undefined): Seat => bot?.side === side ? 'bot' : 'player';

/** Logs the cards that were drawn and played in a packet. `host` is the game after it. */
function logCards(
    gameId: string,
    host: FightHost,
    packet: FightPacket,
    sides: Record<FightSide, string>,
    bot: GameBot | null | undefined,
    opening = false,
) {
    const whose = (side: FightSide) => ({ gameId, userId: sides[side], by: seatOf(side, bot) });
    for (const event of packet.settled) {
        if (event.type === 'play' && event.fromHand) {
            const card = event.card.print;
            logger.event('card.played', `Played ${card}`, { ...whose(event.fromHand[0]), card });
        } else if (event.type === 'draw' && event.starvation) {
            const count = host.fight.players[event.side].starvations ?? 0;
            logger.event('starvation.dealt', `Dealt Starvation ${count}`, { ...whose(event.side), count });
        } else if (event.type === 'draw' && event.source && event.card) {
            const card = event.card.print;
            logger.event('card.drawn', `Drew ${card}`, { ...whose(event.side), card, pile: event.source, opening });
        }
    }
}

/** The number of the game's last packet. */
export const countUpdates = async (gameId: string, host: FightHost) => host.updates ?? await prisma.gamePacket.count({ where: { gameId } });

/**
 * Plays one side's move: saves it, shows it to everyone, and ends the game if it was the last.
 * Returns what that side sees of it, or null if the game is already over. Throws if the move isn't allowed.
 */
export async function playMove(gameId: string, sides: Record<FightSide, string>, side: FightSide, message: PlayerMessage): Promise<NumberedPacket | null> {
    return await withGameLock(gameId, async () => {
        const [host, bot] = await Promise.all([kv.getHost(gameId), kv.getGameBot(gameId)]);
        if (!host) return null;
        const mover = getMover(host);
        const by = seatOf(side, bot);
        let packet: FightPacket;
        try {
            packet = handleMessage(newTick(host, { gameId }), side, message);
        } catch (err) {
            // Anything but a broken rule is a bug in the game
            const isRule = err instanceof FightError && !INTERNAL_ERRORS.includes(err.type);
            const reason = err instanceof Error ? err.message : String(err);
            logger.event('move.rejected', `Move rejected: ${reason}`, { gameId, userId: sides[side], by, reason }, isRule ? 'info' : 'error');
            throw err;
        }
        const n = await countUpdates(gameId, host) + 1;
        const outboundPackets = await handlePacket(gameId, packet, { sideUsers: sides });
        host.updates = n;
        await kv.setHost(gameId, host);
        logger.event('game.move', `Handling game message: ${JSON.stringify(message)}`, { gameId, userId: sides[side], by });
        logCards(gameId, host, packet, sides, bot);
        if (getMover(host) !== mover) await kv.setTurnStart(gameId, Date.now());

        // Wait for these, or the next move's packets could overtake them
        const sent = await Promise.allSettled([
            ...entries(outboundPackets).map(([to, outbound]) => triggerFightPacket(sides[to], gameId, n, outbound)),
            triggerSpectatorPacket(gameId, n, translatePacket(packet, SPECTATOR_SIDE, true, true)),
        ]);
        for (const result of sent) if (result.status === 'rejected') logger.error(`Couldn't send a move: ${result.reason}`, { gameId });

        const aliveSides = FIGHT_SIDES.filter(side => host.fight.players[side].deaths < host.fight.opts.lives);
        const winningSide = aliveSides.length === 1 ? aliveSides[0] : null;
        if (winningSide) {
            const winner = await prisma.user.findFirst({ where: { id: sides[winningSide] } });

            if (winner)
                logger.debug(`User '${winner.name}' won game`, { gameId, userId: winner.id });
            else
                logger.error(`Game ended without a winner: ${JSON.stringify({
                    fightPlayers: host.fight.players,
                    fightOpts: host.fight.opts,
                    aliveSides,
                })}`, { gameId });

            await endGame(gameId, winner?.id ?? null, winner ? `${winner.name} won!` : 'The game ended in a draw due to an internal error!', winner ? 'played' : 'broken');
        }
        return { n, packet: outboundPackets[side] };
    });
}

/** When whoever has to move now got the turn. */
export async function getTurnStart(gameId: string): Promise<number> {
    const saved = await kv.getTurnStart(gameId);
    if (saved) return saved;
    // Games from before this was saved: the last move is close enough
    const last = await prisma.gamePacket.findFirst({ where: { gameId }, orderBy: { createdAt: 'desc' }, select: { createdAt: true } });
    return last ? +last.createdAt : Date.now();
}

export async function endGame(gameId: string, winnerId: string | null, message: string, ending: GameEnding) {
    const [host, bot] = await Promise.all([kv.getHost(gameId), kv.getGameBot(gameId)]);
    await kv.flushGame(gameId);
    const game = await prisma.game.update({
        where: { id: gameId },
        data: { endedAt: new Date(), winnerId },
        include: { players: true, packets: { select: { packet: true } } },
    });

    const settled = game.packets.flatMap(({ packet }) => (packet as unknown as FightPacket).settled);
    const firstId = game.players.find(player => player.side === FIRST_SIDE)?.userId;
    const livesLeft = (side: FightSide) => host ? Math.max(0, host.fight.opts.lives - host.fight.players[side].deaths) : undefined;
    const botId = bot ? game.players.find(player => player.side === bot.side)?.userId : undefined;
    logger.event('game.ended', message, {
        gameId,
        ending,
        against: bot ? 'bot' : 'player',
        ...(bot && { botId, botLevel: getLevelName(bot.settings) }),
        ...(winnerId && { winnerId, wonBy: winnerId === botId ? 'bot' : 'player' }),
        moves: game.packets.length - 1, // the opening is a packet too
        turns: settled.filter(event => event.type === 'phase' && event.phase === 'pre-turn').length,
        minutes: minutesSince(+game.createdAt),
        firstId,
        ...(winnerId && { firstWon: winnerId === firstId }),
        firstLives: livesLeft(FIRST_SIDE),
        secondLives: livesLeft(SECOND_SIDE),
    });

    await Promise.all([
        ...game.players.map(player => triggerGameEnd(player.userId, gameId, message)),
        triggerSpectatorGameEnd(gameId, message),
    ]);
}

/** Ends a game as a loss for one of its players. Returns false if it was already over. */
export async function forfeitGame(gameId: string, user: { id: string, name: string }) {
    return await withGameLock(gameId, async () => {
        const game = await prisma.game.findFirst({ where: { id: gameId }, include: { players: true } });
        if (!game) throw new TRPCError({ code: 'NOT_FOUND', message: 'Game not found' });
        if (game.endedAt) return false;

        logger.debug(`Player '${user.name}' is forfeiting`, { userId: user.id, gameId });

        const winner = game.players.find(player => player.userId !== user.id);
        await endGame(gameId, winner?.userId ?? null, `${user.name} has forfeited the game`, 'forfeit');
        return true;
    });
}
