import { describe, expect, it } from 'vitest';
import { FIGHT_SIDES, FightFeatures, createFight } from '@/lib/engine/Fight';
import { createFightHost, createTick } from '@/lib/engine/Host';
import { getLegalMoves } from '@/lib/engine/moves';
import { shuffleDecks } from '@/lib/engine/random';
import { startGame } from '@/lib/engine/Tick';
import { defaultFightOptions } from '@/lib/online/z';

/** Deals an opening hand. Without a seed the piles stay in order, and are drawn from the end. */
async function deal(main: string[], sideCard: string, { seed, features = [FightFeatures.FairHand] }: { seed?: string; features?: FightFeatures[] } = {}) {
    const cards = { main, side: Array(10).fill(sideCard) };
    const host = createFightHost(createFight({ ...defaultFightOptions(), features }, FIGHT_SIDES, { player: cards, opposing: cards }), seed);
    await startGame(createTick(host, {
        adapter: seed ? shuffleDecks : { initDeck: async (side, type) => cards[type].map((_, i) => i) },
    }));
    const hand = (side: 'player' | 'opposing') => host.fight.hands[side].map(card => card.print);
    return { host, hand };
}

const unplayable = Array(17).fill('urayuli');

describe('fair opening hands', () => {
    it.each([
        ['squirrel', 'stoat'],
        ['skeleton', 'stoat'],
        ['emptyVessel', 'nullConduit'],
        ['moxG', 'rabbit'],
    ])('with %s, swaps the last card for a %s', async (sideCard, playable) => {
        const { host, hand } = await deal([playable, ...unplayable], sideCard);
        for (const side of FIGHT_SIDES) {
            expect(hand(side)).toEqual([sideCard, 'urayuli', 'urayuli', playable]);
            // Swapped, not added or lost
            expect(new Set(host.decks[side].main).size).toBe(unplayable.length + 1 - 3);
        }
    });

    it.each([
        ['emptyVessel', 'stoat'], // can't be sacrificed
        ['moxG', 'stoat'],
        ['squirrel', 'draugr'], // no bones yet
        ['squirrel', 'urayuli'],
    ])('with %s, a %s doesn\'t count, so the hand stays as shuffled', async (sideCard, card) => {
        const { host, hand } = await deal([card, ...unplayable], sideCard);
        expect(hand('player')).toEqual([sideCard, 'urayuli', 'urayuli', 'urayuli']);
        expect(host.decks.player.main[0]).toBe(0);
    });

    it('leaves a hand that is already fair alone', async () => {
        const { hand } = await deal(['rabbit', ...unplayable, 'stoat'], 'squirrel');
        expect(hand('player')).toEqual(['squirrel', 'stoat', 'urayuli', 'urayuli']);
    });

    it('does nothing when the feature is off, and is on by default', async () => {
        const { hand } = await deal(['stoat', ...unplayable], 'squirrel', { features: [] });
        expect(hand('player')).not.toContain('stoat');
        expect(defaultFightOptions().features).toContain(FightFeatures.FairHand);
    });

    it('always deals a card the engine lets you play on turn one', async () => {
        for (let i = 0; i < 100; i++) {
            const { host } = await deal(['stoat', 'stoat', ...unplayable], 'squirrel', { seed: `fair-${i}` });
            const { fight } = host;
            fight.field.player[0] = fight.hands.player.shift()!;
            const plays = getLegalMoves(fight, 'player').filter(move => move.type === 'action' && move.action.type === 'play');
            expect(plays.length).toBeGreaterThan(0);
        }
    });

    it('deals the same hand for the same seed', async () => {
        const again = () => deal(['stoat', ...unplayable], 'squirrel', { seed: 'same' });
        expect((await again()).host).toEqual((await again()).host);
    });
});
