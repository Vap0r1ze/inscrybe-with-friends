import { zPlayerMessage, zSavedDeckCards } from '@/lib/online/z';
import { describe, expect, it } from 'vitest';

describe('input limits', () => {
    it('accepts a deck of 200 cards', () => {
        const cards = { main: Array(200).fill('squirrel'), side: ['squirrel'] };
        expect(zSavedDeckCards.parse(cards)).toEqual(cards);
    });

    it('refuses bigger decks', () => {
        expect(zSavedDeckCards.safeParse({ main: Array(201).fill('squirrel'), side: [] }).success).toBe(false);
        expect(zSavedDeckCards.safeParse({ main: [], side: Array(201).fill('squirrel') }).success).toBe(false);
    });

    it('refuses an oversized invalid deck without checking each card', () => {
        const result = zSavedDeckCards.safeParse({ main: Array(500_000).fill(1), side: [] });
        expect(result.error?.issues).toHaveLength(1);
    });

    it('refuses cards that are not short strings', () => {
        expect(zSavedDeckCards.safeParse({ main: [1], side: [] }).success).toBe(false);
        expect(zSavedDeckCards.safeParse({ main: ['a'.repeat(101)], side: [] }).success).toBe(false);
    });

    it('limits sacrifices in a play', () => {
        const play = (sacs?: unknown) => zPlayerMessage.safeParse({ type: 'action', action: { type: 'play', card: 0, lane: 0, sacs } });
        expect(play().success).toBe(true);
        expect(play([0, 1, 2, 3]).success).toBe(true);
        const oversized = play(Array(500_000).fill('x'));
        expect(oversized.success).toBe(false);
        expect(JSON.stringify(oversized.error).length).toBeLessThan(5000);
    });
});
