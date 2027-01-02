import { TRPCError } from '@trpc/server';
import { createHmac, randomUUID } from 'crypto';
import { prisma } from './db';
import { logCards, logGameEnded, logGameStarted, logMove, logRejectedMove } from './gameLog';
import { withGameLock } from './gameLock';
import { countUpdates, savePacket, sendPacket } from './gamePackets';
import { GameBot, kv } from './kv';
import { GameEnding, LogContext, logger } from './logger';
import { notifyGameOver, notifyTurn } from './push';
import { NumberedPacket, triggerGameEnd, triggerSpectatorGameEnd } from './pusher';
import { FightHost, createFightHost, createTick } from '@/lib/engine/Host';
import { FIGHT_SIDES, FightSide, createFight, getMover } from '@/lib/engine/Fight';
import { FightPacket, handleMessage, startGame, translatePacket } from '@/lib/engine/Tick';
import { shuffleDecks } from '@/lib/engine/random';
import type { PlayerMessage } from '@/lib/engine/Actions';
import { GameStart } from '@/lib/engine/replay';
import { RulesetId } from '@/lib/defs/prints';
import { DEFAULT_GAME_SETTINGS, GameSettings, describeChanges, getDefaultSettings, toFightOptions, zGameSettings } from '@/lib/gameSettings';
import { zDeckCards } from '@/lib/online/z';
import { fromEntries } from '@/lib/utils';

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
    const names = Object.fromEntries(players.map(({ side, user }) => [side, user.name]));

    await kv.setHost(gameId, host);
    await kv.setTurnStart(gameId, Date.now());
    await kv.setGameSides(gameId, sides);
    if (bot) await kv.setGameBot(gameId, bot);
    await savePacket(gameId, initPacket, start);

    logGameStarted({
        gameId, ctx, sides, names, decks, cards, bot,
        ruleset: fight.opts.ruleset,
        settings: describeChanges(settings, ruleset),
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

/**
 * Plays one side's move: saves it, shows it to everyone, and ends the game if it was the last.
 * Returns what that side sees of it, or null if the game is already over. Throws if the move isn't allowed.
 */
export async function playMove(gameId: string, sides: Record<FightSide, string>, side: FightSide, message: PlayerMessage): Promise<NumberedPacket | null> {
    return await withGameLock(gameId, async () => {
        const [host, bot] = await Promise.all([kv.getHost(gameId), kv.getGameBot(gameId)]);
        if (!host) return null;
        const mover = getMover(host);
        let packet: FightPacket;
        try {
            packet = handleMessage(newTick(host, { gameId }), side, message);
        } catch (err) {
            logRejectedMove(gameId, sides[side], side, bot, err);
            throw err;
        }
        const n = await countUpdates(gameId, host) + 1;
        await savePacket(gameId, packet);
        host.updates = n;
        await kv.setHost(gameId, host);
        logMove(gameId, sides[side], side, bot, message);
        logCards(gameId, host, packet, sides, bot);
        const nextMover = getMover(host);
        if (nextMover !== mover) await kv.setTurnStart(gameId, Date.now());

        await sendPacket(gameId, n, packet, sides, nextMover);
        const ended = await endIfWon(gameId, host, sides);
        if (!ended && !bot && nextMover !== mover) notifyTurn(gameId, sides[nextMover], sides[mover]);
        return { n, packet: translatePacket(packet, side) };
    });
}

async function endIfWon(gameId: string, { fight }: FightHost, sides: Record<FightSide, string>) {
    const aliveSides = FIGHT_SIDES.filter(side => fight.players[side].deaths < fight.opts.lives);
    if (aliveSides.length !== 1) return false;

    const winner = await prisma.user.findFirst({ where: { id: sides[aliveSides[0]] } });
    if (winner) {
        logger.debug(`User '${winner.name}' won game`, { gameId, userId: winner.id });
        await endGame(gameId, winner.id, `${winner.name} won!`, 'played');
        return true;
    }
    logger.error(`Game ended without a winner: ${JSON.stringify({
        fightPlayers: fight.players,
        fightOpts: fight.opts,
        aliveSides,
    })}`, { gameId });
    await endGame(gameId, null, 'The game ended in a draw due to an internal error!', 'broken');
    return true;
}

/** When whoever has to move now got the turn. */
export async function getTurnStart(gameId: string): Promise<number> {
    const saved = await kv.getTurnStart(gameId);
    if (saved) return saved;
    // Games from before this was saved: the last move is close enough
    const last = await prisma.gamePacket.findFirst({ where: { gameId }, orderBy: { createdAt: 'desc' }, select: { createdAt: true } });
    return last ? +last.createdAt : Date.now();
}

export async function endGame(gameId: string, winnerId: string | null, message: string, ending: GameEnding, forfeitedBy?: string) {
    const [host, bot] = await Promise.all([kv.getHost(gameId), kv.getGameBot(gameId)]);
    await kv.flushGame(gameId);
    const game = await prisma.game.update({
        where: { id: gameId },
        data: { endedAt: new Date(), winnerId },
        include: { players: true, packets: { select: { packet: true } } },
    });

    const packets = game.packets.map(({ packet }) => packet as unknown as FightPacket);
    logGameEnded({ game, packets, host, bot, ending, message });

    await Promise.all([
        ...game.players.map(player => triggerGameEnd(player.userId, gameId, message, forfeitedBy)),
        triggerSpectatorGameEnd(gameId, message, forfeitedBy),
    ]);
    if (!game.vsBot) notifyGameOver(gameId, game.players.map(({ userId }) => userId), { winnerId, ending, forfeitedBy });
}

/** Ends a game as a loss for one of its players. Returns false if it was already over. */
export async function forfeitGame(gameId: string, user: { id: string, name: string }) {
    return await withGameLock(gameId, async () => {
        const game = await prisma.game.findFirst({ where: { id: gameId }, include: { players: true } });
        if (!game) throw new TRPCError({ code: 'NOT_FOUND', message: 'Game not found' });
        if (game.endedAt) return false;

        logger.debug(`Player '${user.name}' is forfeiting`, { userId: user.id, gameId });

        const winner = game.players.find(player => player.userId !== user.id);
        await endGame(gameId, winner?.userId ?? null, `${user.name} has forfeited the game`, 'forfeit', user.id);
        return true;
    });
}
