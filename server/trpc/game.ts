import { z } from 'zod';
import { downConcurrency, protectedProcedure, router, upConcurrency } from '.';
import { TRPCError } from '@trpc/server';
import { prisma } from '../db';
import { Prisma } from '@prisma/client';
import { defaultFightOptions, zDeckCards, zFightSide, zPlayerMessage } from '@/lib/online/z';
import { kv } from '../kv';
import { FIGHT_SIDES, FightSide, translateFight } from '@/lib/engine/Fight';
import { GameStart, sizesFromDeck } from '@/lib/engine/replay';
import { Event } from '@/lib/engine/Events';
import { isRulesetId } from '@/lib/defs/prints';
import { FightPacket, handleAction, handleResponse, translatePacket } from '@/lib/engine/Tick';
import { entries, fromEntries } from '@/lib/utils';
import { triggerFightPacket, triggerSpectatorPacket } from '../pusher';
import { logger } from '../logger';
import { endGame, handlePacket, newTick } from '../games';

const publicUser = { select: { id: true, name: true, image: true } } as const;

// Watchers see the board from the 'player' side, with both hands hidden
const SPECTATOR_SIDE: FightSide = 'player';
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
    get: protectedProcedure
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

            const me = game.players.find(p => p.userId === ctx.session.user.id);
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
            };
            if (game.endedAt) return { ...base, fight: null, initPacket: null };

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
                initPacket: initPacket && translatePacket(initPacket, viewSide, true, !side),
            };
        }),
    // Everything that happened in a finished game, both hands included. Never for a live one: it would give the hands away
    replay: protectedProcedure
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
            const me = game.players.find(p => p.userId === ctx.session.user.id);
            return {
                players: game.players.map(p => ({ ...p.user, side: zFightSide.parse(p.side) })),
                side: me ? zFightSide.parse(me.side) : null,
                winnerId: game.winnerId,
                start: packets[0].start ?? await guessStart(game.players, settled),
                packets: settled,
            };
        }),
    // Live games you're in, your last few finished ones, and your record
    listOwn: protectedProcedure
        .query(async ({ ctx }) => {
            const userId = ctx.session.user.id;
            const ended = { endedAt: { not: null } } as const;
            const [live, recent, finished, won, lost] = await prisma.$transaction([
                prisma.gamePlayer.findMany({
                    where: { userId, game: { endedAt: null } },
                    include: gameInclude,
                    orderBy: { game: { createdAt: 'desc' } },
                }),
                prisma.gamePlayer.findMany({
                    where: { userId, game: ended },
                    include: gameInclude,
                    orderBy: { game: { endedAt: 'desc' } },
                    take: 3,
                }),
                prisma.gamePlayer.count({ where: { userId, game: ended } }),
                prisma.gamePlayer.count({ where: { userId, game: { ...ended, winnerId: userId } } }),
                prisma.gamePlayer.count({
                    where: { userId, game: { ...ended, AND: [{ winnerId: { not: null } }, { winnerId: { not: userId } }] } },
                }),
            ]);

            const liveGames = [];
            for (const gamePlayer of live) {
                // Games whose host is gone can't be resumed
                const host = await kv.getHost(gamePlayer.gameId);
                if (!host) continue;
                liveGames.push({ ...toGameEntry(gamePlayer, userId), yourTurn: host.fight.turn.side === gamePlayer.side });
            }

            return {
                live: liveGames,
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
            const host = await kv.getHost(input.gameId);
            if (!host) throw new TRPCError({ code: 'NOT_FOUND', message: 'Game not found' });

            await upConcurrency(`game-action:${input.gameId}`, 1, () => { throw new TRPCError({
                code: 'BAD_REQUEST',
                message: 'Game is already processing an action',
            }); });

            // TODO: replace try / finally with 'using' statements
            try {
                const sides = await kv.getGameSides(input.gameId);
                if (!sides) throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'Game is missing players' });
                const userSide = entries(sides).find(([, userId]) => userId === ctx.session.user.id)?.[0];
                if (!userSide) throw new TRPCError({ code: 'FORBIDDEN', message: 'You are not a player in this game' });

                logger.debug(`Handling game message: ${JSON.stringify(input.data)}`, { gameId: input.gameId });

                const tick = newTick(host, { gameId: input.gameId });
                const serverPacket = input.data.type === 'action'
                    ? await handleAction(tick, userSide, input.data.action) : input.data.type === 'response'
                        ? await handleResponse(tick, userSide, input.data.res) : null;

                if (!serverPacket) throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'Invalid message' });

                const outboundPackets = await handlePacket(input.gameId, serverPacket);

                await kv.setHost(input.gameId, host);

                for (const [side, packet] of entries(outboundPackets)) {
                    triggerFightPacket(sides[side], input.gameId, packet);
                }
                triggerSpectatorPacket(input.gameId, translatePacket(serverPacket, SPECTATOR_SIDE, true, true));

                const aliveSides = FIGHT_SIDES.filter(side => (
                    host.fight.players[side].deaths < host.fight.opts.lives
                ));
                const winningSide = aliveSides.length === 1 ? aliveSides[0] : null;

                if (winningSide) {
                    const winner = await prisma.user.findFirst({ where: { id: sides[winningSide] } });

                    if (winner)
                        logger.debug(`User '${winner.name}' won game`, { gameId: input.gameId, userId: winner.id });
                    else
                        logger.error(`Game ended without a winner: ${JSON.stringify({
                            fightPlayers: host.fight.players,
                            fightOpts: host.fight.opts,
                            aliveSides,
                        })}`, { gameId: input.gameId });

                    await endGame(
                        input.gameId,
                        winner?.id ?? null,
                        winner ? `${winner.name} won!` : 'The game ended in a draw due to an internal error!',
                    );
                }
            } finally {
                await downConcurrency(`game-action:${input.gameId}`);
                logger.flush();
            }
        }),
    forfeit: protectedProcedure
        .input(z.object({
            gameId: z.string(),
        }))
        .mutation(async ({ ctx, input }) => {
            const game = await prisma.game.findFirst({ where: { id: input.gameId }, include: { players: true } });
            if (!game) throw new TRPCError({ code: 'NOT_FOUND', message: 'Game not found' });
            if (game.endedAt) throw new TRPCError({ code: 'BAD_REQUEST', message: 'This game is already over' });
            if (!game.players.some(player => player.userId === ctx.session.user.id))
                throw new TRPCError({ code: 'FORBIDDEN', message: 'You are not a player in this game' });

            logger.debug(`Player '${ctx.session.user.name}' is forfeiting`, { userId: ctx.session.user.id, gameId: game.id });

            try {
                const winner = game.players.find(player => player.userId !== ctx.session.user.id);
                await endGame(game.id, winner?.userId ?? null, `${ctx.session.user.name} has forfeited the game`);
            } finally {
                logger.flush();
            }
        }),
});
