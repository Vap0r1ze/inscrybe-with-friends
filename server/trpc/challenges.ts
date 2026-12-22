import { protectedProcedure, router } from '@/server/trpc';
import { TRPCError } from '@trpc/server';
import { randomBytes } from 'crypto';
import { z } from 'zod';
import { prisma } from '../db';
import { Challenge, kv } from '../kv';
import { logger } from '../logger';
import { createGame } from '../games';
import { triggerChallengeAccepted, triggerRematch } from '../pusher';
import { DeckCards } from '@/lib/engine/Deck';
import { FightSide } from '@/lib/engine/Fight';
import { getDeckProblems } from '@/lib/defs/deckRules';
import { isRulesetId } from '@/lib/defs/prints';
import { zDeckCards } from '@/lib/online/z';

// Open challenges per person (rematches don't count)
const MAX_OPEN = 3;
// No 0/O or 1/I, so codes survive being read out loud
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const CODE_LENGTH = 5;

const zCode = z.string().regex(/^[A-Z0-9]{1,16}$/);
const publicUser = { id: true, name: true, image: true } as const;

async function newCode() {
    for (;;) {
        const code = Array.from(randomBytes(CODE_LENGTH), b => CODE_CHARS[b % CODE_CHARS.length]).join('');
        if (!await kv.getChallenge(code) && !await kv.getChallengeGame(code)) return code;
    }
}

async function findDeck(ownerId: string, deckId: string) {
    const deck = await prisma.deck.findFirst({ where: { id: deckId, ownerId } });
    const cards = zDeckCards.safeParse(deck?.cards);
    if (!deck || !cards.success) return null;
    return { ...deck, cards: cards.data };
}

// Decks can be saved while they break their ruleset's deck rules, but not played
function assertPlayable(deck: { ruleset: string, cards: DeckCards }, whose: 'Your' | 'Their') {
    const [problem] = getDeckProblems(deck.ruleset, deck.cards);
    if (!problem) return;
    throw new TRPCError({
        code: 'BAD_REQUEST',
        message: whose === 'Your' ? `Your deck isn't valid: ${problem.message}` : 'Their deck isn\'t valid anymore',
    });
}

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
        }))
        .mutation(async ({ ctx, input }) => {
            const userId = ctx.session.user.id;
            const open = (await kv.getUserChallenges(userId)).filter(c => !c.rematchOf);
            if (open.length >= MAX_OPEN)
                throw new TRPCError({ code: 'FORBIDDEN', message: `You can only have ${MAX_OPEN} open challenges` });

            const deck = await findDeck(userId, input.deckId);
            if (!deck) throw new TRPCError({ code: 'BAD_REQUEST', message: 'Pick one of your saved decks' });
            assertPlayable(deck, 'Your');

            const challenge: Challenge = {
                code: await newCode(),
                fromId: userId,
                deckId: deck.id,
                createdAt: Date.now(),
            };
            await kv.setChallenge(challenge);
            await kv.setLastDeck(userId, deck.id);
            logger.debug('Challenge created', { userId, challenge: challenge.code });
            logger.flush();

            return { code: challenge.code };
        }),
    get: protectedProcedure
        .input(z.object({
            code: zCode,
        }))
        .query(async ({ ctx, input }) => {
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
                isMine: challenge.fromId === ctx.session.user.id,
                forSomeoneElse: !!challenge.toId && challenge.toId !== ctx.session.user.id,
                ruleset: deck.ruleset,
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
                assertPlayable(myDeck, 'Your');
                assertPlayable(theirDeck, 'Their');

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
                );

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
            return {
                yourDeckId: me?.deckId ?? null,
                offer: challenge && {
                    code: challenge.code,
                    fromId: challenge.fromId,
                },
            };
        }),
    // Offer a rematch: same decks, sides swapped so the other player goes first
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
            if (existing) return { code: existing.code };

            const deck = me.deckId ? await findDeck(userId, me.deckId) : null;
            if (!deck) throw new TRPCError({ code: 'BAD_REQUEST', message: 'Your deck from that game doesn\'t exist anymore' });
            assertPlayable(deck, 'Your');

            const sideOf = (side: string) => game.players.find(p => p.side === side)!.userId;
            const challenge: Challenge = {
                code: await newCode(),
                fromId: userId,
                deckId: deck.id,
                createdAt: Date.now(),
                toId: them.userId,
                sides: { player: sideOf('opposing'), opposing: sideOf('player') },
                rematchOf: game.id,
            };
            await kv.setChallenge(challenge);
            await kv.setGameRematch(game.id, challenge.code);
            await triggerRematch([userId, them.userId], { gameId: game.id, code: challenge.code, fromId: userId });

            return { code: challenge.code };
        }),
});
