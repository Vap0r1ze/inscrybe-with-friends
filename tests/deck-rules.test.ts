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

    it('refuses unknown rulesets', () => {
        expect(getDeckProblems('nope', { main: commons(20), side }).map(p => p.type)).toEqual(['ruleset']);
    });
});
