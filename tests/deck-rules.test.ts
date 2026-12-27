import { describe, expect, it } from 'vitest';
import { getDeckProblems } from '@/lib/defs/deckRules';
import { getSideDeckPrintIds } from '@/lib/engine/Card';
import { rulesets } from '@/lib/defs/prints';

const { sideDecks } = rulesets.imfComp;
const side = getSideDeckPrintIds(sideDecks.squirrels);
const commons = (n: number) => Array<string>(n).fill('stoat');
const RARES = ['pharoahsPets', 'urayuli', 'mantisGod', 'ouroboros', 'magpie', 'moleMan'];
const types = (main: string[], sideCards = side) => getDeckProblems('imfComp', { main, side: sideCards }).map(p => p.type);

describe('imfComp deck rules', () => {
    it('needs 20 to 35 cards', () => {
        expect(types(commons(19))).toEqual(['cards']);
        expect(types(commons(20))).toEqual([]);
        expect(types(commons(35))).toEqual([]);
        expect(types(commons(36))).toEqual(['cards']);
    });

    it('allows 5 rares, one copy each', () => {
        expect(types([...commons(15), ...RARES.slice(0, 5)])).toEqual([]);
        expect(types([...commons(15), ...RARES])).toEqual(['rares']);
        expect(types([...commons(18), 'urayuli', 'urayuli'])).toEqual(['copies']);
    });

    it('refuses banned and unknown cards', () => {
        expect(types([...commons(20), 'starvation'])).toEqual(['banned']);
        expect(types([...commons(20), 'notACard'])).toEqual(['banned']);
        expect(types([...commons(20), 'constructor'])).toEqual(['banned']);
    });

    it('only takes the ruleset\'s side decks', () => {
        for (const sideDeck of Object.values(sideDecks))
            expect(types(commons(20), getSideDeckPrintIds(sideDeck))).toEqual([]);
        expect(types(commons(20), Array(10).fill('cat'))).toEqual(['side']);
        expect(types(commons(20), [])).toEqual(['side']);
    });

    it('takes any mix of a side deck\'s pool, but not of two side decks', () => {
        const mix = (cards: Record<string, number>) => Object.entries(cards).flatMap(([id, n]) => Array<string>(n).fill(id));
        for (const id of sideDecks.mox.pool) expect(types(commons(20), mix({ [id]: 10 }))).toEqual([]);
        expect(types(commons(20), mix({ moxG: 5, moxO: 1, moxB: 4 }))).toEqual([]);
        expect(types(commons(20), mix({ moxB: 4, moxG: 6 }))).toEqual([]);
        expect(types(commons(20), mix({ moxG: 5, moxO: 4 }))).toEqual(['side']);
        expect(types(commons(20), mix({ moxG: 6, moxO: 5 }))).toEqual(['side']);
        expect(types(commons(20), mix({ moxG: 9, squirrel: 1 }))).toEqual(['side']);
    });

    it('starts a side deck as an even mix of its pool', () => {
        expect(getSideDeckPrintIds(sideDecks.squirrels)).toEqual(Array(10).fill('squirrel'));
        expect(getSideDeckPrintIds(sideDecks.mox)).toEqual(['moxG', 'moxG', 'moxG', 'moxG', 'moxO', 'moxO', 'moxO', 'moxB', 'moxB', 'moxB']);
    });

    it('refuses unknown rulesets', () => {
        expect(getDeckProblems('nope', { main: commons(20), side }).map(p => p.type)).toEqual(['ruleset']);
    });
});
