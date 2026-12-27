import { protectedProcedure, router } from '@/server/trpc';
import { isUniqueError, prisma } from '../db';
import { shareDeck } from '../decks';
import { logger } from '../logger';
import { TRPCError } from '@trpc/server';
import { z } from 'zod';
import { RULESET_IDS, isRulesetId } from '@/lib/defs/prints';
import { DeckCards, MAX_DECKS, SHARE_CODE_LENGTH } from '@/lib/engine/Deck';
import { zDeckCards, zSavedDeckCards } from '@/lib/online/z';

const zShareCode = z.string().regex(/^[A-Z0-9]+$/).length(SHARE_CODE_LENGTH);

// Deck names are unique per player
function rethrowSaveError(error: unknown): never {
    if (isUniqueError(error)) {
        throw new TRPCError({ code: 'CONFLICT', message: 'You already have a deck with that name' });
    }
    throw error;
}

async function assertCanAddDeck(ownerId: string) {
    const deckCount = await prisma.deck.count({ where: { ownerId } });
    if (deckCount >= MAX_DECKS) {
        throw new TRPCError({ code: 'FORBIDDEN', message: `You can only have up to ${MAX_DECKS} decks` });
    }
}

async function findSharedDeck(shareCode: string) {
    const deck = await prisma.deck.findUnique({
        where: { shareCode },
        select: { name: true, ruleset: true, cards: true, owner: { select: { id: true, name: true } } },
    });
    const cards = zDeckCards.safeParse(deck?.cards);
    if (!deck || !cards.success || !isRulesetId(deck.ruleset)) return null;
    return { ...deck, ruleset: deck.ruleset, cards: cards.data };
}

function logSaved(deck: { id: string, ownerId: string, ruleset: string }, cards: DeckCards, isNew: boolean) {
    logger.event('deck.saved', 'Deck saved', {
        userId: deck.ownerId,
        deckId: deck.id,
        ruleset: deck.ruleset,
        cardCount: cards.main.length + cards.side.length,
        isNew,
    });
    logger.flush();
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
            cards: zSavedDeckCards,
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
                const deck = await prisma.deck.update({ where, data }).catch(rethrowSaveError);
                logSaved(deck, input.cards, false);
                return deck;
            }

            await assertCanAddDeck(ownerId);
            const deck = await prisma.deck.create({ data: { ...data, ownerId } }).catch(rethrowSaveError);
            logSaved(deck, input.cards, true);
            return deck;
        }),
    // Gives the deck its share code, making one the first time
    share: protectedProcedure
        .input(z.object({
            id: z.string(),
        }))
        .mutation(async ({ ctx, input }) => {
            const userId = ctx.session.user.id;
            const shared = await shareDeck({ id: input.id, ownerId: userId });
            logger.event('deck.shared', 'Deck shared', { userId, shareCode: shared.shareCode });
            logger.flush();
            return shared;
        }),
    getShared: protectedProcedure
        .input(z.object({
            code: zShareCode,
        }))
        .query(({ input }) => findSharedDeck(input.code)),
    import: protectedProcedure
        .input(z.object({
            code: zShareCode,
        }))
        .mutation(async ({ ctx, input }) => {
            const ownerId = ctx.session.user.id;
            const shared = await findSharedDeck(input.code);
            if (!shared) throw new TRPCError({ code: 'NOT_FOUND', message: 'No deck has this code' });
            await assertCanAddDeck(ownerId);

            const { ruleset, cards } = shared;
            const ownDecks = await prisma.deck.findMany({ where: { ownerId }, select: { name: true } });
            const taken = new Set(ownDecks.map(deck => deck.name));
            let name = shared.name;
            for (let i = 2; taken.has(name); i++) name = `${shared.name} (${i})`;

            const deck = await prisma.deck.create({ data: { name, ruleset, cards, ownerId } }).catch(rethrowSaveError);
            logger.event('deck.imported', 'Deck imported', { userId: ownerId, shareCode: input.code, deckId: deck.id });
            logger.flush();
            return { id: deck.id, name, ruleset, cards };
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
