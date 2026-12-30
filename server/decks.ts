import { TRPCError } from '@trpc/server';
import { Prisma } from '@prisma/client';
import { randomCode } from './codes';
import { isUniqueError, prisma } from './db';
import { DeckCards, SHARE_CODE_LENGTH } from '@/lib/engine/Deck';
import { getDeckProblems } from '@/lib/defs/deckRules';
import { isRulesetId } from '@/lib/defs/prints';
import { DEFAULT_GAME_SETTINGS, GameSettings, getDefaultSettings } from '@/lib/gameSettings';
import { zDeckCards } from '@/lib/online/z';

export async function findDeck(ownerId: string, deckId: string) {
    const deck = await prisma.deck.findFirst({ where: { id: deckId, ownerId } });
    const cards = zDeckCards.safeParse(deck?.cards);
    if (!deck || !cards.success) return null;
    return { ...deck, cards: cards.data };
}

/** Gives the deck its share code, making one the first time. */
export async function shareDeck(where: Prisma.DeckWhereUniqueInput) {
    for (;;) {
        const deck = await prisma.deck.findUnique({ where, select: { shareCode: true } });
        if (!deck) throw new TRPCError({ code: 'NOT_FOUND', message: 'This deck no longer exists' });
        if (deck.shareCode) return { shareCode: deck.shareCode };

        // Only fills an empty code, so sharing from two tabs at once ends up with one
        await prisma.deck.updateMany({
            where: { ...where, shareCode: null },
            data: { shareCode: randomCode(SHARE_CODE_LENGTH) },
        }).catch((error) => {
            // Another deck has that code: go around again for a new one
            if (!isUniqueError(error)) throw error;
        });
    }
}

export const getDeckSettings = ({ ruleset }: { ruleset: string }) => isRulesetId(ruleset) ? getDefaultSettings(ruleset) : DEFAULT_GAME_SETTINGS;

// Decks can be saved while they break their ruleset's deck rules, but only played with deck restrictions off
export function assertPlayable(deck: { ruleset: string, cards: DeckCards }, whose: 'Your' | 'Their', { deckRestrictions }: GameSettings) {
    const [problem] = getDeckProblems(deck.ruleset, deck.cards, deckRestrictions);
    if (!problem) return;
    throw new TRPCError({
        code: 'BAD_REQUEST',
        message: whose === 'Your' ? `Your deck isn't valid: ${problem.message}` : 'Their deck isn\'t valid anymore',
    });
}

export async function findPlayableDeck(ownerId: string, deckId: string, picked?: GameSettings) {
    const deck = await findDeck(ownerId, deckId);
    if (!deck) throw new TRPCError({ code: 'BAD_REQUEST', message: 'Pick one of your saved decks' });
    const settings = picked ?? getDeckSettings(deck);
    assertPlayable(deck, 'Your', settings);
    return { deck, settings };
}
