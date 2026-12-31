import { describe, expect, it } from 'vitest';
import { FIGHT_SIDES, FightFeatures, createFight } from '@/lib/engine/Fight';
import { createFightHost, createTick } from '@/lib/engine/Host';
import { getLegalMoves } from '@/lib/engine/moves';
import { shuffleDecks } from '@/lib/engine/random';
import { handleAction, startGame } from '@/lib/engine/Tick';
import { defaultFightOptions } from '@/lib/online/z';

/** Deals an opening hand. Without a seed the piles stay in order, and are drawn from the end. */
async function deal(main: string[], sideCard: string, { seed, features = [FightFeatures.FairHand], hammersPerTurn = 1 }: { seed?: string; features?: FightFeatures[]; hammersPerTurn?: number } = {}) {
    const cards = { main, side: Array(10).fill(sideCard) };
    const host = createFightHost(createFight({ ...defaultFightOptions(), features, hammersPerTurn }, FIGHT_SIDES, { player: cards, opposing: cards }), seed);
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
        ['squirrel', 'gravedigger'],
        ['skeleton', 'gravedigger'],
        ['emptyVessel', 'gravedigger'],
        ['moxG', 'gravedigger'],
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
        ['squirrel', 'opossum'],
        ['squirrel', 'urayuli'],
    ])('with %s, a %s doesn\'t count, so the hand stays as shuffled', async (sideCard, card) => {
        const { host, hand } = await deal([card, ...unplayable], sideCard);
        expect(hand('player')).toEqual([sideCard, 'urayuli', 'urayuli', 'urayuli']);
        expect(host.decks.player.main[0]).toBe(0);
    });

    it('counts a 1-bone card with unlimited hammers, but not with none', async () => {
        const unlimited = await deal(['gravedigger', ...unplayable], 'squirrel', { hammersPerTurn: -1 });
        expect(unlimited.hand('player')).toContain('gravedigger');
        const none = await deal(['gravedigger', ...unplayable], 'squirrel', { hammersPerTurn: 0 });
        expect(none.hand('player')).not.toContain('gravedigger');
    });

    it('deals a 1-bone card the engine lets you play after hammering', async () => {
        const { host } = await deal(['gravedigger', ...unplayable], 'squirrel');
        const tick = createTick(host, { adapter: { initDeck: async () => [] } });
        handleAction(tick, 'player', { type: 'play', card: 0, lane: 0 });
        handleAction(tick, 'player', { type: 'hammer', lane: 0 });
        const card = host.fight.hands.player.findIndex(({ print }) => print === 'gravedigger');
        handleAction(tick, 'player', { type: 'play', card, lane: 0 });
        expect(host.fight.field.player[0]?.print).toBe('gravedigger');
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

    describe('with abundant cards', () => {
        const dealRescrypted = async (dealt: string[], pile: string[]) => {
            const cards = { main: [...pile, ...dealt.toReversed()], side: [] };
            const host = createFightHost(createFight({ ...defaultFightOptions(), ruleset: 'rescrypted', features: [FightFeatures.FairHand] }, FIGHT_SIDES, { player: cards, opposing: cards }));
            await startGame(createTick(host, { adapter: { initDeck: async (side, type) => cards[type].map((_, i) => i) } }));
            return host.fight.hands.player.map(card => card.print);
        };

        it('never swaps one in', async () => {
            expect(await dealRescrypted(['grizzly', 'grizzly', 'grizzly', 'grizzly'], ['rabbit', 'squirrel', 'moxG', 'skeleton', 'leapingBot']))
                .toEqual(['grizzly', 'grizzly', 'grizzly', 'rabbit']);
            expect(await dealRescrypted(['grizzly', 'grizzly', 'grizzly', 'grizzly'], ['squirrel', 'moxG']))
                .toEqual(['grizzly', 'grizzly', 'grizzly', 'grizzly']);
        });

        it('swaps one out of a hand of nothing else', async () => {
            expect(await dealRescrypted(['squirrel', 'squirrel', 'squirrel', 'squirrel'], ['stoat', 'grizzly', 'squirrel']))
                .toEqual(['squirrel', 'squirrel', 'squirrel', 'grizzly']);
        });

        it('lets the ones dealt pay, and keeps them', async () => {
            expect(await dealRescrypted(['grizzly', 'grizzly', 'grizzly', 'squirrel'], ['stoat', 'adder']))
                .toEqual(['grizzly', 'grizzly', 'stoat', 'squirrel']);
            expect(await dealRescrypted(['squirrel', 'stoat', 'grizzly', 'grizzly'], ['rabbit']))
                .toEqual(['squirrel', 'stoat', 'grizzly', 'grizzly']);
        });
    });
});
