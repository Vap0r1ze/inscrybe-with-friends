import { protectedProcedure, router } from '@/server/trpc';
import { prisma } from '../db';
import { TRPCError } from '@trpc/server';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { RULESET_IDS } from '@/lib/defs/prints';
import { MAX_DECKS } from '@/lib/engine/Deck';
import { zDeckCards } from '@/lib/online/z';

// Deck names are unique per player
function rethrowSaveError(error: unknown): never {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new TRPCError({ code: 'CONFLICT', message: 'You already have a deck with that name' });
    }
    throw error;
}

export const deckRouter = router({
    getOwn: protectedProcedure
        .query(async ({ ctx }) => {
            const dbDecks = await prisma.deck.findMany({
                where: { ownerId: ctx.session.user.id },
                orderBy: { name: 'asc' },
            });

            const validDecks = dbDecks.map(deck => {
                const cards = zDeckCards.safeParse(deck.cards);
                if (cards.success) return { ...deck, cards: cards.data };
                return null;
            }).filter((maybeDeck): maybeDeck is typeof maybeDeck & {} => !!maybeDeck);

            return validDecks;
        }),
    save: protectedProcedure
        .input(z.object({
            id: z.string().optional(),
            name: z.string(),
            ruleset: z.enum(RULESET_IDS),
            cards: zDeckCards,
        }))
        .mutation(async ({ ctx, input }) => {
            const ownerId = ctx.session.user.id;
            const data = {
                name: input.name,
                ruleset: input.ruleset,
                cards: input.cards,
            };

            if (input.id) {
                const where = { id: input.id, ownerId };
                if (!await prisma.deck.findUnique({ where })) {
                    throw new TRPCError({ code: 'NOT_FOUND', message: 'This deck no longer exists' });
                }
                return await prisma.deck.update({ where, data }).catch(rethrowSaveError);
            }

            const deckCount = await prisma.deck.count({ where: { ownerId } });
            if (deckCount >= MAX_DECKS) {
                throw new TRPCError({ code: 'FORBIDDEN', message: `You can only have up to ${MAX_DECKS} decks` });
            }
            return await prisma.deck.create({ data: { ...data, ownerId } }).catch(rethrowSaveError);
        }),
    delete: protectedProcedure
        .input(z.object({
            id: z.string(),
        }))
        .mutation(async ({ ctx, input }) => {
            await prisma.deck.delete({
                where: {
                    id: input.id,
                    ownerId: ctx.session.user.id,
                },
            });
        }),
});
