import { protectedProcedure, publicProcedure, router } from '@/server/trpc';
import { TRPCError } from '@trpc/server';
import { z } from 'zod';
import { randomCode } from '../codes';
import { prisma } from '../db';
import { Challenge, kv } from '../kv';
import { logger } from '../logger';
import { assertPlayable, findDeck } from '../decks';
import { startBotGame } from '../bots';
import { createGame, getGameSettings } from '../games';
import { triggerChallengeAccepted, triggerRematch } from '../pusher';
import { FightSide } from '@/lib/engine/Fight';
import { isRulesetId } from '@/lib/defs/prints';
import { DEFAULT_GAME_SETTINGS, zGameSettings } from '@/lib/gameSettings';
import { zFightSide } from '@/lib/online/z';
import { minutesSince } from '@/lib/utils';

// Open challenges per person (rematches don't count)
const MAX_OPEN = 3;
const CODE_LENGTH = 5;

const zCode = z.string().regex(/^[A-Z0-9]{1,16}$/);
const publicUser = { id: true, name: true } as const;

async function newCode() {
    for (;;) {
        const code = randomCode(CODE_LENGTH);
        if (!await kv.getChallenge(code) && !await kv.getChallengeGame(code)) return code;
    }
}

const settingsOf = (challenge: Challenge) => challenge.settings ?? DEFAULT_GAME_SETTINGS;

function expiresAt(challenge: Challenge) {
    return challenge.createdAt + 24 * 60 * 60 * 1000;
}

export const challengesRouter = router({
    // What the Play menu needs: your open challenges and which deck to preselect
    home: protectedProcedure
        .query(async ({ ctx }) => {
            const userId = ctx.session.user.id;
            const challenges = await kv.getUserChallenges(userId);
            const toIds = challenges.map(c => c.toId).filter((id): id is string => !!id);
            const toUsers = toIds.length ? await prisma.user.findMany({ where: { id: { in: toIds } }, select: publicUser }) : [];
            return {
                lastDeckId: await kv.getLastDeck(userId),
                challenges: challenges.map(challenge => ({
                    code: challenge.code,
                    expiresAt: expiresAt(challenge),
                    to: toUsers.find(u => u.id === challenge.toId) ?? null,
                })),
            };
        }),
    create: protectedProcedure
        .input(z.object({
            deckId: z.string(),
            settings: zGameSettings.default(DEFAULT_GAME_SETTINGS),
        }))
        .mutation(async ({ ctx, input }) => {
            const userId = ctx.session.user.id;
            const open = (await kv.getUserChallenges(userId)).filter(c => !c.rematchOf);
            if (open.length >= MAX_OPEN)
                throw new TRPCError({ code: 'FORBIDDEN', message: `You can only have ${MAX_OPEN} open challenges` });

            const deck = await findDeck(userId, input.deckId);
            if (!deck) throw new TRPCError({ code: 'BAD_REQUEST', message: 'Pick one of your saved decks' });
            assertPlayable(deck, 'Your', input.settings);

            const challenge: Challenge = {
                code: await newCode(),
                fromId: userId,
                deckId: deck.id,
                createdAt: Date.now(),
                settings: input.settings,
            };
            await kv.setChallenge(challenge);
            await kv.setLastDeck(userId, deck.id);
            logger.event('challenge.created', 'Challenge created', { userId, challenge: challenge.code });
            logger.flush();

            return { code: challenge.code };
        }),
    // Public, because the link also leads watchers to the game once it starts
    get: publicProcedure
        .input(z.object({
            code: zCode,
        }))
        .query(async ({ ctx, input }) => {
            const userId = ctx.session?.user.id;
            const challenge = await kv.getChallenge(input.code);
            if (!challenge) {
                const gameId = await kv.getChallengeGame(input.code);
                return gameId
                    ? { status: 'started' as const, gameId }
                    : { status: 'missing' as const };
            }

            const [from, deck] = await prisma.$transaction([
                prisma.user.findFirst({ where: { id: challenge.fromId }, select: publicUser }),
                prisma.deck.findFirst({ where: { id: challenge.deckId }, select: { name: true, ruleset: true } }),
            ]);
            if (!from || !deck) return { status: 'missing' as const };

            return {
                status: 'open' as const,
                code: challenge.code,
                from,
                isMine: challenge.fromId === userId,
                forSomeoneElse: !!challenge.toId && challenge.toId !== userId,
                ruleset: deck.ruleset,
                settings: settingsOf(challenge),
                expiresAt: expiresAt(challenge),
            };
        }),
    accept: protectedProcedure
        .input(z.object({
            code: zCode,
            deckId: z.string(),
        }))
        .mutation(async ({ ctx, input }) => {
            const userId = ctx.session.user.id;
            if (!await kv.claimChallenge(input.code))
                throw new TRPCError({ code: 'CONFLICT', message: 'Someone else is accepting this challenge' });

            try {
                const challenge = await kv.getChallenge(input.code);
                if (!challenge) throw new TRPCError({ code: 'NOT_FOUND', message: 'This challenge expired or was cancelled' });
                if (challenge.fromId === userId) throw new TRPCError({ code: 'BAD_REQUEST', message: 'You can\'t accept your own challenge' });
                if (challenge.toId && challenge.toId !== userId) throw new TRPCError({ code: 'FORBIDDEN', message: 'This rematch is for someone else' });

                const [theirDeck, myDeck] = await Promise.all([
                    findDeck(challenge.fromId, challenge.deckId),
                    findDeck(userId, input.deckId),
                ]);
                if (!theirDeck) throw new TRPCError({ code: 'BAD_REQUEST', message: 'Their deck doesn\'t exist anymore' });
                if (!myDeck) throw new TRPCError({ code: 'BAD_REQUEST', message: 'Pick one of your saved decks' });
                if (myDeck.ruleset !== theirDeck.ruleset)
                    throw new TRPCError({ code: 'BAD_REQUEST', message: 'Your deck is for a different ruleset' });
                const settings = settingsOf(challenge);
                assertPlayable(myDeck, 'Your', settings);
                assertPlayable(theirDeck, 'Their', settings);

                // A coin flip picks who goes first ('player' does); rematches already swapped it
                const sides: Record<FightSide, string> = challenge.sides ?? (Math.random() < 0.5
                    ? { player: challenge.fromId, opposing: userId }
                    : { player: userId, opposing: challenge.fromId });
                const deckOf = (id: string) => id === userId ? myDeck : theirDeck;

                const gameId = await createGame(
                    sides,
                    { player: deckOf(sides.player), opposing: deckOf(sides.opposing) },
                    isRulesetId(theirDeck.ruleset) ? theirDeck.ruleset : undefined,
                    { challenge: challenge.code },
                    { settings },
                );
                logger.event('challenge.accepted', 'Challenge accepted', { userId, challenge: challenge.code, gameId });

                await kv.deleteChallenge(challenge);
                await kv.setChallengeGame(challenge.code, gameId);
                await kv.setLastDeck(userId, myDeck.id);

                await triggerChallengeAccepted(challenge.fromId, challenge.code, gameId);
                if (challenge.rematchOf) {
                    await kv.setGameRematch(challenge.rematchOf, null);
                    await triggerRematch([challenge.fromId, userId], {
                        gameId: challenge.rematchOf,
                        code: null,
                        newGameId: gameId,
                    });
                }

                return { gameId };
            } finally {
                await kv.releaseChallenge(input.code);
                logger.flush();
            }
        }),
    cancel: protectedProcedure
        .input(z.object({
            code: zCode,
        }))
        .mutation(async ({ ctx, input }) => {
            const challenge = await kv.getChallenge(input.code);
            if (!challenge) return;
            if (challenge.fromId !== ctx.session.user.id)
                throw new TRPCError({ code: 'FORBIDDEN', message: 'This isn\'t your challenge' });

            await kv.deleteChallenge(challenge);
            logger.event('challenge.cancelled', 'Challenge cancelled', {
                userId: ctx.session.user.id,
                challenge: challenge.code,
                rematch: !!challenge.rematchOf,
                ageMinutes: minutesSince(challenge.createdAt),
            });
            logger.flush();
            if (challenge.rematchOf) {
                await kv.setGameRematch(challenge.rematchOf, null);
                await triggerRematch([challenge.fromId, challenge.toId!].filter(Boolean), {
                    gameId: challenge.rematchOf,
                    code: null,
                });
            }
        }),
    // The open rematch offer for a finished game, if any
    getRematch: protectedProcedure
        .input(z.object({
            gameId: z.string(),
        }))
        .query(async ({ ctx, input }) => {
            const me = await prisma.gamePlayer.findFirst({ where: { gameId: input.gameId, userId: ctx.session.user.id } });
            const code = await kv.getGameRematch(input.gameId);
            const challenge = code ? await kv.getChallenge(code) : null;
            const deck = challenge && await findDeck(challenge.fromId, challenge.deckId);
            return {
                yourDeckId: me?.deckId ?? null,
                offer: challenge && {
                    code: challenge.code,
                    fromId: challenge.fromId,
                    ruleset: deck?.ruleset,
                    settings: settingsOf(challenge),
                },
            };
        }),
    // Offer a rematch: same decks and settings, sides swapped so the other player goes first. Bots accept right away
    rematch: protectedProcedure
        .input(z.object({
            gameId: z.string(),
        }))
        .mutation(async ({ ctx, input }) => {
            const userId = ctx.session.user.id;
            const game = await prisma.game.findFirst({ where: { id: input.gameId }, include: { players: true } });
            if (!game) throw new TRPCError({ code: 'NOT_FOUND', message: 'Game not found' });
            if (!game.endedAt) throw new TRPCError({ code: 'BAD_REQUEST', message: 'This game isn\'t over yet' });

            const me = game.players.find(p => p.userId === userId);
            const them = game.players.find(p => p.userId !== userId);
            if (!me || !them) throw new TRPCError({ code: 'FORBIDDEN', message: 'You are not a player in this game' });

            const existingCode = await kv.getGameRematch(game.id);
            const existing = existingCode ? await kv.getChallenge(existingCode) : null;
            if (existing) return { code: existing.code, newGameId: null };

            const deck = me.deckId ? await findDeck(userId, me.deckId) : null;
            if (!deck) throw new TRPCError({ code: 'BAD_REQUEST', message: 'Your deck from that game doesn\'t exist anymore' });
            const settings = await getGameSettings(game.id);
            assertPlayable(deck, 'Your', settings);

            if (game.vsBot) {
                try {
                    const newGameId = await startBotGame(them.userId, userId, deck, settings, { side: zFightSide.parse(me.side), deckId: them.deckId });
                    // Only watchers need telling: the player gets it from this call
                    await triggerRematch([], { gameId: game.id, code: null, newGameId });
                    return { code: null, newGameId };
                } finally {
                    logger.flush();
                }
            }

            const sideOf = (side: string) => game.players.find(p => p.side === side)!.userId;
            const challenge: Challenge = {
                code: await newCode(),
                fromId: userId,
                deckId: deck.id,
                createdAt: Date.now(),
                settings,
                toId: them.userId,
                sides: { player: sideOf('opposing'), opposing: sideOf('player') },
                rematchOf: game.id,
            };
            await kv.setChallenge(challenge);
            await kv.setGameRematch(game.id, challenge.code);
            logger.event('rematch.offered', 'Rematch offered', { userId, challenge: challenge.code, gameId: game.id });
            logger.flush();
            await triggerRematch([userId, them.userId], { gameId: game.id, code: challenge.code, fromId: userId });

            return { code: challenge.code, newGameId: null };
        }),
});
