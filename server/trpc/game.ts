import { z } from 'zod';
import { protectedProcedure, publicProcedure, router } from '.';
import { TRPCError } from '@trpc/server';
import { prisma } from '../db';
import { Prisma } from '@prisma/client';
import { defaultFightOptions, zDeckCards, zFightSide, zPlayerMessage } from '@/lib/online/z';
import { kv } from '../kv';
import { FIGHT_SIDES, FightSide, getMover, translateFight } from '@/lib/engine/Fight';
import { GameStart, sizesFromDeck } from '@/lib/engine/replay';
import { Event } from '@/lib/engine/Events';
import { isRulesetId } from '@/lib/defs/prints';
import { FightPacket, translatePacket } from '@/lib/engine/Tick';
import { entries, fromEntries } from '@/lib/utils';
import { CLAIM_AFTER } from '@/lib/constants';
import { logger } from '../logger';
import { SPECTATOR_SIDE, countUpdates, endGame, getTurnStart, playMove, withGameLock } from '../games';
import { startBotTurn } from '../bots';

const publicUser = { select: { id: true, name: true } } as const;

const HISTORY_PAGE = 20;

const gameInclude = { game: { include: { players: { include: { user: publicUser } } } } } as const;
type GamePlayerWithGame = Prisma.GamePlayerGetPayload<{ include: typeof gameInclude }>;

function toGameEntry(gamePlayer: GamePlayerWithGame, userId: string) {
    return {
        id: gamePlayer.gameId,
        opponent: gamePlayer.game.players.find(p => p.userId !== userId)?.user ?? null,
        createdAt: gamePlayer.game.createdAt,
        endedAt: gamePlayer.game.endedAt,
        winnerId: gamePlayer.game.winnerId,
    };
}

/** Games from before replays didn't save how they started, so work it out from the decks played. */
async function guessStart(players: { side: string; deckId: string | null }[], packets: Event[][]): Promise<GameStart> {
    const deckIds = players.map(p => p.deckId).filter(id => id != null);
    const decks = await prisma.deck.findMany({ where: { id: { in: deckIds } } });
    const deckOf = (side: FightSide) => decks.find(deck => deck.id === players.find(p => p.side === side)?.deckId);
    const ruleset = deckOf('player')?.ruleset;
    return {
        opts: defaultFightOptions(ruleset && isRulesetId(ruleset) ? ruleset : undefined),
        deckSizes: fromEntries(FIGHT_SIDES.map(side => {
            const cards = zDeckCards.safeParse(deckOf(side)?.cards);
            return [side, cards.success ? sizesFromDeck(packets, side, cards.data) : null];
        })),
    };
}

export const gameRouter = router({
    // Anyone can watch a live game, signed in or not. Only its players get to see a hand
    get: publicProcedure
        .input(z.object({
            gameId: z.string(),
            includeInitPacket: z.boolean().optional(),
        }))
        .query(async ({ ctx, input }) => {
            const game = await prisma.game.findFirst({
                where: { id: input.gameId },
                include: { players: { include: { user: publicUser } } },
            });
            if (!game) throw new TRPCError({ code: 'NOT_FOUND', message: 'Game not found' });

            const me = game.players.find(p => p.userId === ctx.session?.user.id);
            const side = me ? zFightSide.parse(me.side) : null;
            const deck = me?.deckId
                ? await prisma.deck.findFirst({ where: { id: me.deckId }, select: { name: true } })
                : null;

            const base = {
                id: game.id,
                side,
                players: game.players.map(p => ({ ...p.user, side: zFightSide.parse(p.side) })),
                deckName: deck?.name ?? null,
                endedAt: game.endedAt,
                winnerId: game.winnerId,
                vsBot: game.vsBot,
            };
            if (game.endedAt) return { ...base, fight: null, updates: null, initPacket: null, turnStart: null };

            const host = await kv.getHost(input.gameId);
            if (!host) throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'Game host not found' });

            const viewSide = side ?? SPECTATOR_SIDE;
            const outboundFight = translateFight(host.fight, viewSide, host.decks, !side);

            let initPacket: FightPacket | null = null;
            if (input.includeInitPacket) {
                const [firstPacket, secondPacket] = await prisma.gamePacket.findMany({
                    where: { gameId: input.gameId },
                    orderBy: { createdAt: 'asc' },
                    take: 2,
                });
                if (firstPacket && !secondPacket) initPacket = firstPacket.packet as FightPacket;
                else if (!firstPacket) throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'Game has not started' });
            }

            return {
                ...base,
                fight: outboundFight,
                // The number of the last packet in that fight
                updates: await countUpdates(input.gameId, host),
                // Null if nobody can claim a win here
                turnStart: side && !game.vsBot ? await getTurnStart(input.gameId) : null,
                initPacket: initPacket && translatePacket(initPacket, viewSide, true, !side),
            };
        }),
    // The packets after number `after`, as this player or watcher would have got them, for a page that missed some
    missed: publicProcedure
        .input(z.object({
            gameId: z.string(),
            after: z.number().int().min(0),
        }))
        .query(async ({ ctx, input }) => {
            const game = await prisma.game.findFirst({
                where: { id: input.gameId },
                include: { players: { include: { user: publicUser } } },
            });
            if (!game) throw new TRPCError({ code: 'NOT_FOUND', message: 'Game not found' });

            const rows = await prisma.gamePacket.findMany({
                where: { gameId: input.gameId },
                orderBy: { createdAt: 'asc' },
                skip: input.after,
                select: { packet: true },
            });
            const me = game.players.find(p => p.userId === ctx.session?.user.id);
            const viewSide = me ? zFightSide.parse(me.side) : SPECTATOR_SIDE;
            const winner = game.players.find(p => p.userId === game.winnerId)?.user.name;
            return {
                packets: rows.map(({ packet }, i) => ({
                    n: input.after + i + 1,
                    packet: translatePacket(packet as unknown as FightPacket, viewSide, true, !me),
                })),
                // The end is sent on its own, so it can be missed too
                endMessage: game.endedAt ? (winner ? `${winner} won!` : 'The game is over') : null,
            };
        }),
    // Everything that happened in a finished game, both hands included. Never for a live one: it would give the hands away.
    // Like watching, it needs no account
    replay: publicProcedure
        .input(z.object({ gameId: z.string() }))
        .query(async ({ ctx, input }) => {
            const game = await prisma.game.findFirst({
                where: { id: input.gameId },
                include: {
                    players: { include: { user: publicUser } },
                    packets: { orderBy: { createdAt: 'asc' }, select: { packet: true } },
                },
            });
            if (!game) throw new TRPCError({ code: 'NOT_FOUND', message: 'Game not found' });
            if (!game.endedAt) throw new TRPCError({ code: 'BAD_REQUEST', message: 'You can watch this once the game is over' });

            const packets = game.packets.map(({ packet }) => packet as unknown as FightPacket & { start?: GameStart });
            if (!packets.length) throw new TRPCError({ code: 'NOT_FOUND', message: 'This game has no replay' });

            const settled = packets.map(packet => packet.settled);
            const me = game.players.find(p => p.userId === ctx.session?.user.id);
            return {
                players: game.players.map(p => ({ ...p.user, side: zFightSide.parse(p.side) })),
                side: me ? zFightSide.parse(me.side) : null,
                winnerId: game.winnerId,
                start: packets[0].start ?? await guessStart(game.players, settled),
                packets: settled,
            };
        }),
    // Live games you're in, finished ones with a rematch offer for you, your last few finished ones, and your record
    listOwn: protectedProcedure
        .query(async ({ ctx }) => {
            const userId = ctx.session.user.id;
            const ended = { endedAt: { not: null } } as const;
            // Bot games are in the history, but not in the record
            const counted = { ...ended, vsBot: false } as const;
            const offers = await kv.getRematchOffers(userId);
            const offeredIds = offers.map(offer => offer.rematchOf).filter(id => id != null);
            const [live, offered, recent, finished, won, lost] = await prisma.$transaction([
                prisma.gamePlayer.findMany({
                    where: { userId, game: { endedAt: null } },
                    include: gameInclude,
                    orderBy: { game: { createdAt: 'desc' } },
                }),
                prisma.gamePlayer.findMany({
                    where: { userId, gameId: { in: offeredIds } },
                    include: gameInclude,
                    orderBy: { game: { endedAt: 'desc' } },
                }),
                prisma.gamePlayer.findMany({
                    where: { userId, game: ended },
                    include: gameInclude,
                    orderBy: { game: { endedAt: 'desc' } },
                    take: 3,
                }),
                prisma.gamePlayer.count({ where: { userId, game: ended } }),
                prisma.gamePlayer.count({ where: { userId, game: { ...counted, winnerId: userId } } }),
                prisma.gamePlayer.count({
                    where: { userId, game: { ...counted, AND: [{ winnerId: { not: null } }, { winnerId: { not: userId } }] } },
                }),
            ]);

            const liveGames = [];
            for (const gamePlayer of live) {
                // Games whose host is gone can't be resumed
                const host = await kv.getHost(gamePlayer.gameId);
                if (!host) continue;
                liveGames.push({
                    ...toGameEntry(gamePlayer, userId),
                    yourTurn: getMover(host) === gamePlayer.side,
                    // Null if nobody can claim a win here
                    claimAt: gamePlayer.game.vsBot ? null : await getTurnStart(gamePlayer.gameId) + CLAIM_AFTER,
                });
            }

            return {
                live: liveGames,
                rematchOffers: offered.map(gamePlayer => toGameEntry(gamePlayer, userId)),
                ended: recent.map(gamePlayer => toGameEntry(gamePlayer, userId)),
                finished,
                won,
                lost,
            };
        }),
    // Your finished games, newest first, a page at a time
    history: protectedProcedure
        .input(z.object({
            cursor: z.number().int().min(0).nullish(),
        }))
        .query(async ({ ctx, input }) => {
            const userId = ctx.session.user.id;
            const skip = input.cursor ?? 0;
            const page = await prisma.gamePlayer.findMany({
                where: { userId, game: { endedAt: { not: null } } },
                include: gameInclude,
                orderBy: [{ game: { endedAt: 'desc' } }, { gameId: 'asc' }],
                skip,
                take: HISTORY_PAGE + 1,
            });
            return {
                games: page.slice(0, HISTORY_PAGE).map(gamePlayer => toGameEntry(gamePlayer, userId)),
                nextCursor: page.length > HISTORY_PAGE ? skip + HISTORY_PAGE : null,
            };
        }),
    actionMessage: protectedProcedure
        .input(z.object({
            gameId: z.string(),
            data: zPlayerMessage,
        }))
        .mutation(async ({ ctx, input }) => {
            const sides = await kv.getGameSides(input.gameId);
            if (!sides) throw new TRPCError({ code: 'NOT_FOUND', message: 'Game not found' });
            const userSide = entries(sides).find(([, userId]) => userId === ctx.session.user.id)?.[0];
            if (!userSide) throw new TRPCError({ code: 'FORBIDDEN', message: 'You are not a player in this game' });

            const played = await playMove(input.gameId, sides, userSide, input.data).finally(() => logger.flush());
            if (!played) throw new TRPCError({ code: 'NOT_FOUND', message: 'Game not found' });
            startBotTurn(input.gameId);
            // Also sent live, but that can get lost
            return played;
        }),
    // Win a game your opponent has left on their turn for too long
    claimWin: protectedProcedure
        .input(z.object({
            gameId: z.string(),
        }))
        .mutation(async ({ ctx, input }) => {
            const { user } = ctx.session;
            const me = await prisma.gamePlayer.findFirst({ where: { gameId: input.gameId, userId: user.id } });
            if (!me) throw new TRPCError({ code: 'FORBIDDEN', message: 'You are not a player in this game' });

            await withGameLock(input.gameId, async () => {
                const game = await prisma.game.findFirst({ where: { id: input.gameId }, include: { players: { include: { user: publicUser } } } });
                const host = await kv.getHost(input.gameId);
                if (!game || !host || game.endedAt) throw new TRPCError({ code: 'BAD_REQUEST', message: 'This game is already over' });
                if (game.vsBot) throw new TRPCError({ code: 'BAD_REQUEST', message: 'You can\'t claim a win against a bot' });
                if (getMover(host) === me.side) throw new TRPCError({ code: 'BAD_REQUEST', message: 'It\'s your turn' });
                if (Date.now() < await getTurnStart(game.id) + CLAIM_AFTER)
                    throw new TRPCError({ code: 'BAD_REQUEST', message: 'Your opponent still has time to move' });

                logger.debug(`Player '${user.name}' is claiming the win`, { userId: user.id, gameId: game.id });

                const loser = game.players.find(player => player.userId !== user.id);
                await endGame(game.id, user.id, `${loser?.user.name ?? 'Their opponent'} ran out of time, ${user.name} won!`, 'claimed');
            }).finally(() => logger.flush());
        }),
    forfeit: protectedProcedure
        .input(z.object({
            gameId: z.string(),
        }))
        .mutation(async ({ ctx, input }) => {
            const { user } = ctx.session;
            const me = await prisma.gamePlayer.findFirst({ where: { gameId: input.gameId, userId: user.id } });
            if (!me) throw new TRPCError({ code: 'FORBIDDEN', message: 'You are not a player in this game' });

            await withGameLock(input.gameId, async () => {
                const game = await prisma.game.findFirst({ where: { id: input.gameId }, include: { players: true } });
                if (!game) throw new TRPCError({ code: 'NOT_FOUND', message: 'Game not found' });
                if (game.endedAt) throw new TRPCError({ code: 'BAD_REQUEST', message: 'This game is already over' });

                logger.debug(`Player '${user.name}' is forfeiting`, { userId: user.id, gameId: game.id });

                const winner = game.players.find(player => player.userId !== user.id);
                await endGame(game.id, winner?.userId ?? null, `${user.name} has forfeited the game`, 'forfeit');
            }).finally(() => logger.flush());
        }),
});
