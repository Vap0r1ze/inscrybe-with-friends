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
});

describe('fair opening hands without side decks', () => {
    const filler = Array(20).fill('urayuli');

    async function dealVanilla(main: string[], seed: number, { hammersPerTurn = 1, startingHand = 3, features = [FightFeatures.FairHand] }: { hammersPerTurn?: number; startingHand?: number; features?: FightFeatures[] } = {}) {
        const deck = { main, side: [] };
        const opts = { ...defaultFightOptions('vanilla'), features, hammersPerTurn, startingHand };
        const host = createFightHost(createFight(opts, FIGHT_SIDES, { player: deck, opposing: deck }), `vanilla-${seed}`);
        await startGame(createTick(host, { adapter: shuffleDecks }));
        const hands = FIGHT_SIDES.map(side => host.fight.hands[side].map(card => card.print));
        for (const side of FIGHT_SIDES) {
            const left = host.decks[side].main.map(idx => main[idx]);
            expect([...left, ...host.fight.hands[side].map(card => card.print)].sort()).toEqual([...main].sort());
        }
        return hands;
    }

    async function dealMany(main: string[], options?: Parameters<typeof dealVanilla>[2]) {
        const hands: string[][] = [];
        for (let seed = 0; seed < 100; seed++) hands.push(...await dealVanilla(main, seed, options));
        return hands;
    }

    it.each([
        ['a free card and a 1-blood card', ['squirrel', 'stoat']],
        ['a free card and a 1-bone card', ['skeleton', 'gravedigger']],
        ['a gem and a card it pays for', ['moxG', 'greenMage']],
    ])('always deals %s', async (_, pair) => {
        for (const hand of await dealMany([...pair, ...filler])) {
            expect(hand).toHaveLength(4);
            expect(hand).toEqual(expect.arrayContaining(pair));
        }
    });

    it('deals one 1-energy card and three random ones', async () => {
        const hands = await dealMany(['nullConduit', ...filler]);
        for (const hand of hands) expect(hand.filter(id => id === 'nullConduit')).toHaveLength(1);
        const random = await dealMany([...Array(10).fill('nullConduit'), ...Array(10).fill('urayuli')]);
        expect(new Set(random.map(hand => hand.filter(id => id === 'nullConduit').length))).toEqual(new Set([1, 2, 3, 4]));
    });

    it('picks evenly between the options a deck has', async () => {
        const hands = await dealMany(['squirrel', 'stoat', 'nullConduit', ...Array(60).fill('urayuli')]);
        const energy = hands.filter(hand => hand.includes('nullConduit')).length;
        expect(hands.every(hand => hand.includes('nullConduit') || (hand.includes('squirrel') && hand.includes('stoat')))).toBe(true);
        expect(energy).toBeGreaterThan(70);
        expect(energy).toBeLessThan(135);
    });

    it('only counts a gem that pays for the card', async () => {
        const hands = await dealMany(['moxO', 'moxG', 'greenMage', ...filler]);
        for (const hand of hands) expect(hand).toEqual(expect.arrayContaining(['moxG', 'greenMage']));
    });

    it('doesn\'t count a 1-blood card with a free card that can\'t be sacrificed', async () => {
        const hands = await dealMany(['moxG', 'stoat', ...filler]);
        expect(hands.some(hand => !hand.includes('stoat'))).toBe(true);
    });

    it('skips the bone option without hammers', async () => {
        const deck = ['skeleton', 'gravedigger', ...filler];
        expect((await dealMany(deck, { hammersPerTurn: -1 })).every(hand => hand.includes('gravedigger'))).toBe(true);
        expect((await dealMany(deck, { hammersPerTurn: 0 })).every(hand => hand.includes('gravedigger'))).toBe(false);
    });

    it('still deals a free card when no option fits', async () => {
        for (const hand of await dealMany(['squirrel', ...filler])) expect(hand).toContain('squirrel');
    });

    it('only adds random cards to bigger hands, and can be turned off', async () => {
        const deck = ['squirrel', 'stoat', ...filler];
        for (const hand of await dealMany(deck, { startingHand: 5 })) {
            expect(hand).toHaveLength(6);
            expect(hand).toEqual(expect.arrayContaining(['squirrel', 'stoat']));
        }
        expect((await dealMany(deck, { features: [] })).every(hand => hand.includes('stoat'))).toBe(false);
    });

    it('deals the same hand for the same seed', async () => {
        const deck = ['squirrel', 'stoat', 'skeleton', 'gravedigger', 'moxG', 'greenMage', 'nullConduit', ...filler];
        expect(await dealVanilla(deck, 7)).toEqual(await dealVanilla(deck, 7));
    });
});
