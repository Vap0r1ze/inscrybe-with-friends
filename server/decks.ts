import { TRPCError } from '@trpc/server';
import { prisma } from './db';
import { DeckCards } from '@/lib/engine/Deck';
import { getDeckProblems } from '@/lib/defs/deckRules';
import { zDeckCards } from '@/lib/online/z';

export async function findDeck(ownerId: string, deckId: string) {
    const deck = await prisma.deck.findFirst({ where: { id: deckId, ownerId } });
    const cards = zDeckCards.safeParse(deck?.cards);
    if (!deck || !cards.success) return null;
    return { ...deck, cards: cards.data };
}

// Decks can be saved while they break their ruleset's deck rules, but not played
export function assertPlayable(deck: { ruleset: string, cards: DeckCards }, whose: 'Your' | 'Their') {
    const [problem] = getDeckProblems(deck.ruleset, deck.cards);
    if (!problem) return;
    throw new TRPCError({
        code: 'BAD_REQUEST',
        message: whose === 'Your' ? `Your deck isn't valid: ${problem.message}` : 'Their deck isn\'t valid anymore',
    });
}
